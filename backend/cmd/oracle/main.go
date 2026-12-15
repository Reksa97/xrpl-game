package main

import (
	"crypto/rand"
	"encoding/hex"
	"log"
	"net/http"

	"github.com/gin-gonic/gin"
)

type MintRequest struct {
	Address   string `json:"address"`
	PaymentTx string `json:"payment_tx"`
}

type HatchRequest struct {
	Address string `json:"address"`
	NFTID   string `json:"nft_id"`
}

type HatchResponse struct {
	DNA    string `json:"dna"`
	TxHash string `json:"tx_hash,omitempty"`
}

func randomDNA() (string, error) {
	dnaBytes := make([]byte, 16)
	if _, err := rand.Read(dnaBytes); err != nil {
		return "", err
	}
	return hex.EncodeToString(dnaBytes), nil
}

func handleMint(c *gin.Context) {
	var req MintRequest
	if err := c.BindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	// Payment verification is not implemented. The handler only accepts the payload.
	c.JSON(http.StatusOK, gin.H{"success": true})
}

func handleHatch(c *gin.Context) {
	var req HatchRequest
	if err := c.BindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	dna, err := randomDNA()
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to generate DNA"})
		return
	}

	c.JSON(http.StatusOK, HatchResponse{
		DNA:    dna,
		TxHash: "simulated_tx_hash",
	})
}

func newEngine() *gin.Engine {
	r := gin.Default()
	r.POST("/mint", handleMint)
	r.POST("/hatch", handleHatch)
	return r
}

func main() {
	log.Fatal(newEngine().Run(":8081"))
}
