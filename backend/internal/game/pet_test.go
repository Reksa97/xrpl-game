package game

import "testing"

func TestHexToStat(t *testing.T) {
	cases := []struct {
		hex  string
		want int
	}{
		{hex: "", want: 1},
		{hex: "00000000", want: 1},
		{hex: "ffffffff", want: 100},
		{hex: "FFFFFFFF", want: 100},
		{hex: "ff000000", want: 25},
		{hex: "g0000000", want: 1},
	}
	for _, tc := range cases {
		if got := hexToStat(tc.hex); got != tc.want {
			t.Errorf("hexToStat(%q) = %d, want %d", tc.hex, got, tc.want)
		}
	}
}

func TestHexToStatRoundsASingleNibble(t *testing.T) {
	if got := hexToStat("a"); got != 66 {
		t.Fatalf("hexToStat(a) = %d, want 66", got)
	}
	if got := hexToStat("A"); got != 66 {
		t.Fatalf("hexToStat(A) = %d, want 66", got)
	}
}

func TestNewPetFromDNAPadsEmptyDNA(t *testing.T) {
	pet := NewPetFromDNA("pet-0", "", "owner", "nft-0")
	if len(pet.DNA) != 32 || pet.DNA != "00000000000000000000000000000000" {
		t.Fatalf("dna = %q", pet.DNA)
	}
	if pet.Stats != (Stats{Strength: 1, Speed: 1, Intelligence: 1, Endurance: 1}) {
		t.Fatalf("stats = %+v", pet.Stats)
	}
}

func TestNewPetFromDNAPadsShortDNA(t *testing.T) {
	pet := NewPetFromDNA("pet-1", "ff", "owner", "nft-1")
	if pet.Owner != "owner" || pet.NFTID != "nft-1" || pet.ID != "pet-1" {
		t.Fatalf("identity fields = %+v", pet)
	}
	if len(pet.DNA) != 32 {
		t.Fatalf("padded dna length = %d", len(pet.DNA))
	}
	if pet.Stats.Strength != 25 {
		t.Fatalf("strength = %d, want 25", pet.Stats.Strength)
	}
	if pet.Stats.Speed != 1 || pet.Stats.Intelligence != 1 || pet.Stats.Endurance != 1 {
		t.Fatalf("padded stats = %+v", pet.Stats)
	}
}

func TestNewPetFromDNAKeepsExactLengthDNA(t *testing.T) {
	dna := "ff000000ffffffff00000000ffffffff"
	pet := NewPetFromDNA("pet-exact", dna, "owner", "nft-exact")
	if pet.DNA != dna {
		t.Fatalf("dna = %q", pet.DNA)
	}
	if pet.Stats != (Stats{Strength: 25, Speed: 100, Intelligence: 1, Endurance: 100}) {
		t.Fatalf("stats = %+v", pet.Stats)
	}
}

func TestNewPetFromDNAUsesFirst32Chars(t *testing.T) {
	dna := "ffffffffffffffffffffffffffffffff" + "0000"
	pet := NewPetFromDNA("pet-2", dna, "owner", "nft-2")
	if pet.DNA != dna {
		t.Fatalf("dna was rewritten: %q", pet.DNA)
	}
	if pet.Stats.Strength != 100 || pet.Stats.Endurance != 100 {
		t.Fatalf("stats = %+v", pet.Stats)
	}
}

func TestGenerateRandomDNA(t *testing.T) {
	for i := 0; i < 20; i++ {
		dna := GenerateRandomDNA()
		if len(dna) != 32 {
			t.Fatalf("length %d", len(dna))
		}
		for _, r := range dna {
			if !((r >= '0' && r <= '9') || (r >= 'a' && r <= 'f')) {
				t.Fatalf("non-hex %q in %q", r, dna)
			}
		}
	}
}

func TestNewPetFromDNATreatsInvalidNibblesAsZero(t *testing.T) {
	pet := NewPetFromDNA("pet-x", "gg000000zzzzzzzz!!!!!!!!ffffffff", "owner", "nft-x")
	if pet.Stats.Strength != 1 {
		t.Fatalf("strength = %d, want 1", pet.Stats.Strength)
	}
	if pet.Stats.Speed != 1 || pet.Stats.Intelligence != 1 {
		t.Fatalf("stats = %+v", pet.Stats)
	}
	if pet.Stats.Endurance != 100 {
		t.Fatalf("endurance = %d, want 100", pet.Stats.Endurance)
	}
}

func TestHexToStatAveragesMixedNibbles(t *testing.T) {
	if got := hexToStat("0f0f0f0f"); got != 50 {
		t.Fatalf("hexToStat mixed = %d, want 50", got)
	}
}
