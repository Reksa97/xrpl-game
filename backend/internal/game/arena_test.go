package game

import "testing"

func zeroIntn(n int) int {
	if n <= 0 {
		panic("intn domain")
	}
	return 0
}

func pet(id string, strength, speed, intelligence, endurance int) *Pet {
	return &Pet{
		ID: id,
		Stats: Stats{
			Strength:     strength,
			Speed:        speed,
			Intelligence: intelligence,
			Endurance:    endurance,
		},
	}
}

func TestBattleKnockoutCountsTheRound(t *testing.T) {
	result := battle(pet("a", 100, 0, 25, 0), pet("b", 1, 0, 0, 0), zeroIntn)
	if !result.Victory || result.Winner.ID != "a" || result.Loser.ID != "b" {
		t.Fatalf("winner = %+v", result)
	}
	if result.Rounds != 1 {
		t.Fatalf("rounds = %d, want 1", result.Rounds)
	}
	if result.Reward != 31 {
		t.Fatalf("reward = %d, want 31", result.Reward)
	}
}

func TestBattleLossKeepsBaseReward(t *testing.T) {
	result := battle(pet("a", 1, 0, 0, 0), pet("b", 100, 0, 0, 0), zeroIntn)
	if result.Victory || result.Winner.ID != "b" {
		t.Fatalf("winner = %+v", result)
	}
	if result.Rounds != 1 {
		t.Fatalf("rounds = %d, want 1", result.Rounds)
	}
	if result.Reward != 10 {
		t.Fatalf("reward = %d, want 10", result.Reward)
	}
}

func TestBattleStopsAfterTwentyRounds(t *testing.T) {
	result := battle(pet("a", 1, 0, 0, 100), pet("b", 1, 0, 0, 100), zeroIntn)
	if result.Victory {
		t.Fatal("equal remaining hit points should not count as a challenger victory")
	}
	if result.Rounds != 20 {
		t.Fatalf("rounds = %d, want 20", result.Rounds)
	}
	if result.Winner.ID != "b" || result.Reward != 10 {
		t.Fatalf("result = %+v", result)
	}
}

func TestBattleRejectsNilPets(t *testing.T) {
	result := battle(nil, pet("b", 1, 0, 0, 0), zeroIntn)
	if result.Winner != nil || result.Loser != nil || result.Victory || result.Rounds != 0 {
		t.Fatalf("nil battle = %+v", result)
	}
	result = Battle(pet("a", 1, 0, 0, 0), nil)
	if result.Winner != nil || result.Rounds != 0 {
		t.Fatalf("nil opponent = %+v", result)
	}
}
