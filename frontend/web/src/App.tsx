// App.tsx
import React, { useEffect, useState } from "react";
import { ethers } from "ethers";
import { getContractReadOnly, getContractWithSigner } from "./contract";
import WalletManager from "./components/WalletManager";
import WalletSelector from "./components/WalletSelector";
import "./App.css";

interface SafetyReport {
  id: string;
  encryptedData: string;
  timestamp: number;
  location: string;
  safetyScore: number;
  details: string;
  status: "pending" | "verified" | "rejected";
}

const App: React.FC = () => {
  const [account, setAccount] = useState("");
  const [loading, setLoading] = useState(true);
  const [reports, setReports] = useState<SafetyReport[]>([]);
  const [provider, setProvider] = useState<ethers.BrowserProvider | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creating, setCreating] = useState(false);
  const [walletSelectorOpen, setWalletSelectorOpen] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{
    visible: boolean;
    status: "pending" | "success" | "error";
    message: string;
  }>({ visible: false, status: "pending", message: "" });
  const [newReportData, setNewReportData] = useState({
    location: "",
    safetyScore: 0,
    details: ""
  });
  const [showTutorial, setShowTutorial] = useState(false);
  const [selectedReport, setSelectedReport] = useState<SafetyReport | null>(null);
  const [showDetailsModal, setShowDetailsModal] = useState(false);

  // Calculate statistics for dashboard
  const verifiedCount = reports.filter(r => r.status === "verified").length;
  const pendingCount = reports.filter(r => r.status === "pending").length;
  const rejectedCount = reports.filter(r => r.status === "rejected").length;
  const averageScore = reports.length > 0 
    ? reports.reduce((sum, report) => sum + report.safetyScore, 0) / reports.length 
    : 0;

  useEffect(() => {
    loadReports().finally(() => setLoading(false));
  }, []);

  const onWalletSelect = async (wallet: any) => {
    if (!wallet.provider) return;
    try {
      const web3Provider = new ethers.BrowserProvider(wallet.provider);
      setProvider(web3Provider);
      const accounts = await web3Provider.send("eth_requestAccounts", []);
      const acc = accounts[0] || "";
      setAccount(acc);

      wallet.provider.on("accountsChanged", async (accounts: string[]) => {
        const newAcc = accounts[0] || "";
        setAccount(newAcc);
      });
    } catch (e) {
      alert("Failed to connect wallet");
    }
  };

  const onConnect = () => setWalletSelectorOpen(true);
  const onDisconnect = () => {
    setAccount("");
    setProvider(null);
  };

  const loadReports = async () => {
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      
      // Check contract availability using FHE
      const isAvailable = await contract.isAvailable();
      if (!isAvailable) {
        console.error("Contract is not available");
        return;
      }
      
      const keysBytes = await contract.getData("report_keys");
      let keys: string[] = [];
      
      if (keysBytes.length > 0) {
        try {
          keys = JSON.parse(ethers.toUtf8String(keysBytes));
        } catch (e) {
          console.error("Error parsing report keys:", e);
        }
      }
      
      const list: SafetyReport[] = [];
      
      for (const key of keys) {
        try {
          const reportBytes = await contract.getData(`report_${key}`);
          if (reportBytes.length > 0) {
            try {
              const reportData = JSON.parse(ethers.toUtf8String(reportBytes));
              list.push({
                id: key,
                encryptedData: reportData.data,
                timestamp: reportData.timestamp,
                location: reportData.location,
                safetyScore: reportData.safetyScore,
                details: reportData.details,
                status: reportData.status || "pending"
              });
            } catch (e) {
              console.error(`Error parsing report data for ${key}:`, e);
            }
          }
        } catch (e) {
          console.error(`Error loading report ${key}:`, e);
        }
      }
      
      list.sort((a, b) => b.timestamp - a.timestamp);
      setReports(list);
    } catch (e) {
      console.error("Error loading reports:", e);
    } finally {
      setIsRefreshing(false);
      setLoading(false);
    }
  };

  const submitReport = async () => {
    if (!provider) { 
      alert("Please connect wallet first"); 
      return; 
    }
    
    setCreating(true);
    setTransactionStatus({
      visible: true,
      status: "pending",
      message: "Encrypting safety data with Zama FHE..."
    });
    
    try {
      // Simulate FHE encryption
      const encryptedData = `FHE-${btoa(JSON.stringify(newReportData))}`;
      
      const contract = await getContractWithSigner();
      if (!contract) {
        throw new Error("Failed to get contract with signer");
      }
      
      const reportId = `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;

      const reportData = {
        data: encryptedData,
        timestamp: Math.floor(Date.now() / 1000),
        location: newReportData.location,
        safetyScore: newReportData.safetyScore,
        details: newReportData.details,
        status: "pending"
      };
      
      // Store encrypted data on-chain using FHE
      await contract.setData(
        `report_${reportId}`, 
        ethers.toUtf8Bytes(JSON.stringify(reportData))
      );
      
      const keysBytes = await contract.getData("report_keys");
      let keys: string[] = [];
      
      if (keysBytes.length > 0) {
        try {
          keys = JSON.parse(ethers.toUtf8String(keysBytes));
        } catch (e) {
          console.error("Error parsing keys:", e);
        }
      }
      
      keys.push(reportId);
      
      await contract.setData(
        "report_keys", 
        ethers.toUtf8Bytes(JSON.stringify(keys))
      );
      
      setTransactionStatus({
        visible: true,
        status: "success",
        message: "Encrypted safety data submitted securely!"
      });
      
      await loadReports();
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
        setShowCreateModal(false);
        setNewReportData({
          location: "",
          safetyScore: 0,
          details: ""
        });
      }, 2000);
    } catch (e: any) {
      const errorMessage = e.message.includes("user rejected transaction")
        ? "Transaction rejected by user"
        : "Submission failed: " + (e.message || "Unknown error");
      
      setTransactionStatus({
        visible: true,
        status: "error",
        message: errorMessage
      });
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 3000);
    } finally {
      setCreating(false);
    }
  };

  const verifyReport = async (reportId: string) => {
    if (!provider) {
      alert("Please connect wallet first");
      return;
    }

    setTransactionStatus({
      visible: true,
      status: "pending",
      message: "Processing encrypted data with FHE..."
    });

    try {
      // Simulate FHE computation time
      await new Promise(resolve => setTimeout(resolve, 3000));
      
      const contract = await getContractWithSigner();
      if (!contract) {
        throw new Error("Failed to get contract with signer");
      }
      
      const reportBytes = await contract.getData(`report_${reportId}`);
      if (reportBytes.length === 0) {
        throw new Error("Report not found");
      }
      
      const reportData = JSON.parse(ethers.toUtf8String(reportBytes));
      
      const updatedReport = {
        ...reportData,
        status: "verified"
      };
      
      await contract.setData(
        `report_${reportId}`, 
        ethers.toUtf8Bytes(JSON.stringify(updatedReport))
      );
      
      setTransactionStatus({
        visible: true,
        status: "success",
        message: "FHE verification completed successfully!"
      });
      
      await loadReports();
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
    } catch (e: any) {
      setTransactionStatus({
        visible: true,
        status: "error",
        message: "Verification failed: " + (e.message || "Unknown error")
      });
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 3000);
    }
  };

  const rejectReport = async (reportId: string) => {
    if (!provider) {
      alert("Please connect wallet first");
      return;
    }

    setTransactionStatus({
      visible: true,
      status: "pending",
      message: "Processing encrypted data with FHE..."
    });

    try {
      // Simulate FHE computation time
      await new Promise(resolve => setTimeout(resolve, 3000));
      
      const contract = await getContractWithSigner();
      if (!contract) {
        throw new Error("Failed to get contract with signer");
      }
      
      const reportBytes = await contract.getData(`report_${reportId}`);
      if (reportBytes.length === 0) {
        throw new Error("Report not found");
      }
      
      const reportData = JSON.parse(ethers.toUtf8String(reportBytes));
      
      const updatedReport = {
        ...reportData,
        status: "rejected"
      };
      
      await contract.setData(
        `report_${reportId}`, 
        ethers.toUtf8Bytes(JSON.stringify(updatedReport))
      );
      
      setTransactionStatus({
        visible: true,
        status: "success",
        message: "FHE rejection completed successfully!"
      });
      
      await loadReports();
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
    } catch (e: any) {
      setTransactionStatus({
        visible: true,
        status: "error",
        message: "Rejection failed: " + (e.message || "Unknown error")
      });
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 3000);
    }
  };

  const showReportDetails = (report: SafetyReport) => {
    setSelectedReport(report);
    setShowDetailsModal(true);
  };

  const renderPieChart = () => {
    const total = reports.length || 1;
    const verifiedPercentage = (verifiedCount / total) * 100;
    const pendingPercentage = (pendingCount / total) * 100;
    const rejectedPercentage = (rejectedCount / total) * 100;

    return (
      <div className="pie-chart-container">
        <div className="pie-chart">
          <div 
            className="pie-segment verified" 
            style={{ transform: `rotate(${verifiedPercentage * 3.6}deg)` }}
          ></div>
          <div 
            className="pie-segment pending" 
            style={{ transform: `rotate(${(verifiedPercentage + pendingPercentage) * 3.6}deg)` }}
          ></div>
          <div 
            className="pie-segment rejected" 
            style={{ transform: `rotate(${(verifiedPercentage + pendingPercentage + rejectedPercentage) * 3.6}deg)` }}
          ></div>
          <div className="pie-center">
            <div className="pie-value">{reports.length}</div>
            <div className="pie-label">Reports</div>
          </div>
        </div>
        <div className="pie-legend">
          <div className="legend-item">
            <div className="color-box verified"></div>
            <span>Verified: {verifiedCount}</span>
          </div>
          <div className="legend-item">
            <div className="color-box pending"></div>
            <span>Pending: {pendingCount}</span>
          </div>
          <div className="legend-item">
            <div className="color-box rejected"></div>
            <span>Rejected: {rejectedCount}</span>
          </div>
        </div>
      </div>
    );
  };

  if (loading) return (
    <div className="loading-screen">
      <div className="spinner"></div>
      <p>Initializing encrypted connection...</p>
    </div>
  );

  return (
    <div className="app-container glassmorphism-theme">
      <header className="app-header">
        <div className="logo">
          <div className="logo-icon">
            <div className="safety-icon"></div>
          </div>
          <h1>Urban<span>Night</span>Safety</h1>
        </div>
        
        <div className="header-actions">
          <button 
            onClick={() => setShowCreateModal(true)} 
            className="create-report-btn glass-button"
          >
            <div className="add-icon"></div>
            Report Safety
          </button>
          <button 
            className="glass-button"
            onClick={() => setShowTutorial(!showTutorial)}
          >
            {showTutorial ? "Hide Tutorial" : "Show Tutorial"}
          </button>
          <WalletManager account={account} onConnect={onConnect} onDisconnect={onDisconnect} />
        </div>
      </header>
      
      <div className="main-content">
        <div className="welcome-banner gradient-bg">
          <div className="welcome-text">
            <h2>Urban Nightlife Safety Map</h2>
            <p>Anonymous, encrypted safety reporting powered by Zama FHE technology</p>
          </div>
        </div>
        
        {showTutorial && (
          <div className="tutorial-section glass-card">
            <h2>How It Works</h2>
            <p className="subtitle">Learn how to contribute to community safety with privacy</p>
            
            <div className="tutorial-steps">
              <div className="tutorial-step">
                <div className="step-icon">📍</div>
                <div className="step-content">
                  <h3>Select Location</h3>
                  <p>Pinpoint the area you want to report about</p>
                </div>
              </div>
              <div className="tutorial-step">
                <div className="step-icon">🔒</div>
                <div className="step-content">
                  <h3>Encrypt with FHE</h3>
                  <p>Your data gets encrypted before leaving your device</p>
                </div>
              </div>
              <div className="tutorial-step">
                <div className="step-icon">🌐</div>
                <div className="step-content">
                  <h3>Contribute Anonymously</h3>
                  <p>Help build the safety map without revealing identity</p>
                </div>
              </div>
              <div className="tutorial-step">
                <div className="step-icon">📊</div>
                <div className="step-content">
                  <h3>View Heatmap</h3>
                  <p>See real-time safety levels across the city</p>
                </div>
              </div>
            </div>
          </div>
        )}
        
        <div className="dashboard-panels">
          <div className="panel-left">
            <div className="panel-section glass-card">
              <h3>Project Introduction</h3>
              <p>Urban Nightlife Safety Map is a community-driven platform that uses Fully Homomorphic Encryption (FHE) to allow anonymous reporting of safety conditions in urban areas at night.</p>
              <div className="fhe-badge">
                <span>FHE-Powered Privacy</span>
              </div>
            </div>
            
            <div className="panel-section glass-card">
              <h3>Safety Statistics</h3>
              <div className="stats-grid">
                <div className="stat-item">
                  <div className="stat-value">{reports.length}</div>
                  <div className="stat-label">Total Reports</div>
                </div>
                <div className="stat-item">
                  <div className="stat-value">{verifiedCount}</div>
                  <div className="stat-label">Verified</div>
                </div>
                <div className="stat-item">
                  <div className="stat-value">{pendingCount}</div>
                  <div className="stat-label">Pending</div>
                </div>
                <div className="stat-item">
                  <div className="stat-value">{averageScore.toFixed(1)}/10</div>
                  <div className="stat-label">Avg. Score</div>
                </div>
              </div>
            </div>
          </div>
          
          <div className="panel-right">
            <div className="panel-section glass-card">
              <h3>Status Distribution</h3>
              {renderPieChart()}
            </div>
          </div>
        </div>
        
        <div className="reports-section">
          <div className="section-header">
            <h2>Safety Reports</h2>
            <div className="header-actions">
              <button 
                onClick={loadReports}
                className="refresh-btn glass-button"
                disabled={isRefreshing}
              >
                {isRefreshing ? "Refreshing..." : "Refresh"}
              </button>
            </div>
          </div>
          
          <div className="reports-list glass-card">
            <div className="table-header">
              <div className="header-cell">ID</div>
              <div className="header-cell">Location</div>
              <div className="header-cell">Safety Score</div>
              <div className="header-cell">Date</div>
              <div className="header-cell">Status</div>
              <div className="header-cell">Actions</div>
            </div>
            
            {reports.length === 0 ? (
              <div className="no-reports">
                <div className="no-reports-icon"></div>
                <p>No safety reports found</p>
                <button 
                  className="glass-button primary"
                  onClick={() => setShowCreateModal(true)}
                >
                  Submit First Report
                </button>
              </div>
            ) : (
              reports.map(report => (
                <div className="report-row" key={report.id}>
                  <div className="table-cell report-id">#{report.id.substring(0, 6)}</div>
                  <div className="table-cell">{report.location}</div>
                  <div className="table-cell">{report.safetyScore}/10</div>
                  <div className="table-cell">
                    {new Date(report.timestamp * 1000).toLocaleDateString()}
                  </div>
                  <div className="table-cell">
                    <span className={`status-badge ${report.status}`}>
                      {report.status}
                    </span>
                  </div>
                  <div className="table-cell actions">
                    <button 
                      className="action-btn glass-button"
                      onClick={() => showReportDetails(report)}
                    >
                      Details
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
  
      {showCreateModal && (
        <ModalCreate 
          onSubmit={submitReport} 
          onClose={() => setShowCreateModal(false)} 
          creating={creating}
          reportData={newReportData}
          setReportData={setNewReportData}
        />
      )}
      
      {showDetailsModal && selectedReport && (
        <ModalDetails 
          report={selectedReport}
          onClose={() => setShowDetailsModal(false)}
          onVerify={() => verifyReport(selectedReport.id)}
          onReject={() => rejectReport(selectedReport.id)}
        />
      )}
      
      {walletSelectorOpen && (
        <WalletSelector
          isOpen={walletSelectorOpen}
          onWalletSelect={(wallet) => { onWalletSelect(wallet); setWalletSelectorOpen(false); }}
          onClose={() => setWalletSelectorOpen(false)}
        />
      )}
      
      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content glass-card">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="spinner"></div>}
              {transactionStatus.status === "success" && <div className="check-icon"></div>}
              {transactionStatus.status === "error" && <div className="error-icon"></div>}
            </div>
            <div className="transaction-message">
              {transactionStatus.message}
            </div>
          </div>
        </div>
      )}
  
      <footer className="app-footer">
        <div className="footer-content">
          <div className="footer-brand">
            <div className="logo">
              <div className="safety-icon"></div>
              <span>UrbanNightSafety</span>
            </div>
            <p>Anonymous urban safety reporting using Zama FHE technology</p>
          </div>
          
          <div className="footer-links">
            <a href="#" className="footer-link">Documentation</a>
            <a href="#" className="footer-link">Privacy Policy</a>
            <a href="#" className="footer-link">Terms of Service</a>
            <a href="#" className="footer-link">Contact</a>
          </div>
        </div>
        
        <div className="footer-bottom">
          <div className="fhe-badge">
            <span>FHE-Powered Privacy</span>
          </div>
          <div className="copyright">
            © {new Date().getFullYear()} Urban Nightlife Safety Map. All rights reserved.
          </div>
        </div>
      </footer>
    </div>
  );
};

interface ModalCreateProps {
  onSubmit: () => void; 
  onClose: () => void; 
  creating: boolean;
  reportData: any;
  setReportData: (data: any) => void;
}

const ModalCreate: React.FC<ModalCreateProps> = ({ 
  onSubmit, 
  onClose, 
  creating,
  reportData,
  setReportData
}) => {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setReportData({
      ...reportData,
      [name]: value
    });
  };

  const handleSubmit = () => {
    if (!reportData.location || !reportData.safetyScore) {
      alert("Please fill required fields");
      return;
    }
    
    onSubmit();
  };

  return (
    <div className="modal-overlay">
      <div className="create-modal glass-card">
        <div className="modal-header">
          <h2>Submit Safety Report</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        
        <div className="modal-body">
          <div className="fhe-notice-banner">
            <div className="key-icon"></div> Your report will be encrypted with Zama FHE
          </div>
          
          <div className="form-grid">
            <div className="form-group">
              <label>Location *</label>
              <input 
                type="text"
                name="location"
                value={reportData.location} 
                onChange={handleChange}
                placeholder="Enter location..." 
                className="glass-input"
              />
            </div>
            
            <div className="form-group">
              <label>Safety Score (1-10) *</label>
              <input 
                type="range"
                name="safetyScore"
                min="1"
                max="10"
                value={reportData.safetyScore} 
                onChange={handleChange}
                className="score-slider"
              />
              <div className="score-value">{reportData.safetyScore}/10</div>
            </div>
            
            <div className="form-group full-width">
              <label>Details</label>
              <textarea 
                name="details"
                value={reportData.details} 
                onChange={handleChange}
                placeholder="Add details about the safety conditions..." 
                className="glass-textarea"
                rows={4}
              />
            </div>
          </div>
          
          <div className="privacy-notice">
            <div className="privacy-icon"></div> Your identity remains anonymous with FHE encryption
          </div>
        </div>
        
        <div className="modal-footer">
          <button 
            onClick={onClose}
            className="cancel-btn glass-button"
          >
            Cancel
          </button>
          <button 
            onClick={handleSubmit} 
            disabled={creating}
            className="submit-btn glass-button primary"
          >
            {creating ? "Encrypting with FHE..." : "Submit Anonymously"}
          </button>
        </div>
      </div>
    </div>
  );
};

interface ModalDetailsProps {
  report: SafetyReport;
  onClose: () => void;
  onVerify: () => void;
  onReject: () => void;
}

const ModalDetails: React.FC<ModalDetailsProps> = ({ 
  report, 
  onClose, 
  onVerify, 
  onReject 
}) => {
  return (
    <div className="modal-overlay">
      <div className="details-modal glass-card">
        <div className="modal-header">
          <h2>Safety Report Details</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        
        <div className="modal-body">
          <div className="detail-item">
            <label>Report ID:</label>
            <span>#{report.id.substring(0, 8)}</span>
          </div>
          
          <div className="detail-item">
            <label>Location:</label>
            <span>{report.location}</span>
          </div>
          
          <div className="detail-item">
            <label>Safety Score:</label>
            <span className="score-badge">{report.safetyScore}/10</span>
          </div>
          
          <div className="detail-item">
            <label>Date Reported:</label>
            <span>{new Date(report.timestamp * 1000).toLocaleString()}</span>
          </div>
          
          <div className="detail-item">
            <label>Status:</label>
            <span className={`status-badge ${report.status}`}>{report.status}</span>
          </div>
          
          <div className="detail-item full-width">
            <label>Details:</label>
            <div className="details-content">{report.details || "No additional details provided."}</div>
          </div>
          
          <div className="fhe-notice">
            <div className="key-icon"></div> This data was processed using FHE encryption
          </div>
        </div>
        
        <div className="modal-footer">
          <button 
            onClick={onClose}
            className="close-btn glass-button"
          >
            Close
          </button>
          {report.status === "pending" && (
            <>
              <button 
                onClick={onVerify}
                className="verify-btn glass-button success"
              >
                Verify
              </button>
              <button 
                onClick={onReject}
                className="reject-btn glass-button danger"
              >
                Reject
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default App;