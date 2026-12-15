package game

import (
	"math/rand"
	"strings"
)

// Pet represents a creature in the game
type Pet struct {
	ID    string
	DNA   string
	Stats Stats
	Owner string
	NFTID string
}

// Stats represents the attributes of a pet
type Stats struct {
	Strength     int
	Speed        int
	Intelligence int
	Endurance    int
}

// NewPetFromDNA creates a new pet with stats derived from DNA
func NewPetFromDNA(id, dna, owner, nftID string) *Pet {
	if len(dna) < 32 {
		// Pad DNA if necessary
		dna = dna + strings.Repeat("0", 32-len(dna))
	}

	// Extract stats from DNA
	stats := Stats{
		Strength:     hexToStat(dna[0:8]),
		Speed:        hexToStat(dna[8:16]),
		Intelligence: hexToStat(dna[16:24]),
		Endurance:    hexToStat(dna[24:32]),
	}

	return &Pet{
		ID:    id,
		DNA:   dna,
		Stats: stats,
		Owner: owner,
		NFTID: nftID,
	}
}

// hexToStat converts a hex string to a stat value (1-100).
// The formula matches frontend/src/game/stats.ts.
func hexToStat(hex string) int {
	n := 0
	sum := 0
	for _, r := range hex {
		sum += hexValue(r)
		n++
	}
	if n == 0 {
		return 1
	}
	stat := sum * 100 / (15 * n)
	if stat < 1 {
		return 1
	}
	if stat > 100 {
		return 100
	}
	return stat
}

func hexValue(r rune) int {
	switch {
	case r >= '0' && r <= '9':
		return int(r - '0')
	case r >= 'a' && r <= 'f':
		return int(r-'a') + 10
	case r >= 'A' && r <= 'F':
		return int(r-'A') + 10
	default:
		return 0
	}
}

// GenerateRandomDNA creates a random DNA string
func GenerateRandomDNA() string {
	const charset = "0123456789abcdef"
	dna := make([]byte, 32)
	for i := range dna {
		dna[i] = charset[rand.Intn(len(charset))]
	}
	return string(dna)
}
