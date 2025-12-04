// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import { FHE, euint32, ebool } from "@fhevm/solidity/lib/FHE.sol";
import { SepoliaConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract NightlifeSafety_FHE is SepoliaConfig {
    struct EncryptedReport {
        euint32 locationX;          // Encrypted X coordinate
        euint32 locationY;          // Encrypted Y coordinate
        euint32 safetyScore;        // Encrypted safety rating (1-5)
        euint32 timestamp;         // Encrypted report time
    }
    
    struct HeatmapData {
        uint32[][] safetyGrid;
        string[] dangerZones;
        bool isRevealed;
    }

    uint256 public reportCount;
    uint256 public gridResolution = 10; // 10x10 grid for city area
    mapping(uint256 => EncryptedReport) public safetyReports;
    mapping(uint256 => HeatmapData) public heatmaps;
    
    event ReportSubmitted(uint256 indexed reportId);
    event HeatmapRequested(uint256 indexed requestId);
    event HeatmapGenerated(uint256 indexed requestId);
    
    function submitSafetyReport(
        euint32 locationX,
        euint32 locationY,
        euint32 safetyScore,
        euint32 timestamp
    ) public {
        reportCount += 1;
        uint256 newId = reportCount;
        
        safetyReports[newId] = EncryptedReport({
            locationX: locationX,
            locationY: locationY,
            safetyScore: safetyScore,
            timestamp: timestamp
        });
        
        emit ReportSubmitted(newId);
    }
    
    function generateHeatmap() public {
        bytes32[] memory ciphertexts = new bytes32[](reportCount * 4);
        
        for (uint i = 1; i <= reportCount; i++) {
            ciphertexts[(i-1)*4] = FHE.toBytes32(safetyReports[i].locationX);
            ciphertexts[(i-1)*4+1] = FHE.toBytes32(safetyReports[i].locationY);
            ciphertexts[(i-1)*4+2] = FHE.toBytes32(safetyReports[i].safetyScore);
            ciphertexts[(i-1)*4+3] = FHE.toBytes32(safetyReports[i].timestamp);
        }
        
        uint256 reqId = FHE.requestDecryption(ciphertexts, this.processHeatmap.selector);
        
        emit HeatmapRequested(reqId);
    }
    
    function processHeatmap(
        uint256 requestId,
        bytes memory cleartexts,
        bytes memory proof
    ) public {
        FHE.checkSignatures(requestId, cleartexts, proof);
        
        (uint32[][] memory grid, string[] memory zones) = 
            abi.decode(cleartexts, (uint32[][], string[]));
        
        heatmaps[requestId] = HeatmapData({
            safetyGrid: grid,
            dangerZones: zones,
            isRevealed: true
        });
        
        emit HeatmapGenerated(requestId);
    }
    
    function getHeatmap(uint256 requestId) public view returns (
        uint32[][] memory safetyGrid,
        string[] memory dangerZones,
        bool isRevealed
    ) {
        HeatmapData storage data = heatmaps[requestId];
        return (
            data.safetyGrid,
            data.dangerZones,
            data.isRevealed
        );
    }
    
    function calculateGridSafety(
        euint32[] memory scores,
        euint32[] memory timestamps
    ) public pure returns (euint32) {
        euint32 weightedSum = FHE.asEuint32(0);
        euint32 weightSum = FHE.asEuint32(0);
        
        for (uint i = 0; i < scores.length; i++) {
            euint32 timeWeight = FHE.sub(
                FHE.asEuint32(block.timestamp),
                timestamps[i]
            );
            weightedSum = FHE.add(
                weightedSum,
                FHE.mul(scores[i], timeWeight)
            );
            weightSum = FHE.add(weightSum, timeWeight);
        }
        
        return FHE.div(weightedSum, weightSum);
    }
    
    function identifyDangerZones(
        euint32[] memory scores,
        euint32 threshold
    ) public pure returns (ebool[] memory) {
        ebool[] memory isDanger = new ebool[](scores.length);
        
        for (uint i = 0; i < scores.length; i++) {
            isDanger[i] = FHE.lt(scores[i], threshold);
        }
        
        return isDanger;
    }
    
    function verifyReportConsistency(
        euint32 score,
        euint32 timestamp
    ) public pure returns (ebool) {
        return FHE.and(
            FHE.gte(score, FHE.asEuint32(1)),
            FHE.and(
                FHE.lte(score, FHE.asEuint32(5)),
                FHE.lte(timestamp, FHE.asEuint32(block.timestamp))
            )
        );
    }
    
    function detectAnomalies(
        euint32[] memory scores,
        euint32 meanScore
    ) public pure returns (ebool[] memory) {
        euint32 threshold = FHE.asEuint32(2);
        ebool[] memory isAnomaly = new ebool[](scores.length);
        
        for (uint i = 0; i < scores.length; i++) {
            euint32 diff = FHE.sub(scores[i], meanScore);
            isAnomaly[i] = FHE.gt(FHE.abs(diff), threshold);
        }
        
        return isAnomaly;
    }
    
    function calculateAreaRisk(
        euint32[] memory scores,
        euint32 areaSize
    ) public pure returns (euint32) {
        euint32 sum = FHE.asEuint32(0);
        
        for (uint i = 0; i < scores.length; i++) {
            sum = FHE.add(sum, scores[i]);
        }
        
        return FHE.div(sum, areaSize);
    }
}