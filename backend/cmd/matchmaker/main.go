package main

import (
	"log"
	"math/rand"
	"net/http"

	"github.com/gin-gonic/gin"
)

type MatchRequest struct {
	Address string `json:"address"`
	PetID   string `json:"pet_id"`
}

type MatchResult struct {
	Victory bool `json:"victory"`
	Reward  int  `json:"spark"`
}

func handleMatch(c *gin.Context) {
	var req MatchRequest
	if err := c.BindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"err": err.Error()})
		return
	}
	win := rand.Intn(2) == 0
	c.JSON(http.StatusOK, MatchResult{Victory: win, Reward: 10})
}

func newEngine() *gin.Engine {
	r := gin.Default()
	r.POST("/match", handleMatch)
	return r
}

func main() {
	log.Fatal(newEngine().Run(":8080"))
}
