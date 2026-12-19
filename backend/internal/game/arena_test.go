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

func TestBattleWinAtTheRoundCapKeepsTheIntelligenceBonus(t *testing.T) {
	// One damage per swing. The challenger starts with more hit points, so
	// neither pet is knocked out and the challenger still wins on the cap.
	result := battle(pet("a", 1, 0, 25, 100), pet("b", 1, 0, 0, 0), zeroIntn)
	if !result.Victory || result.Rounds != 20 || result.Winner.ID != "a" || result.Loser.ID != "b" {
		t.Fatalf("result = %+v", result)
	}
	if result.Reward != 12 {
		t.Fatalf("reward = %d, want 12", result.Reward)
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

func TestBattleDamageFloorKnocksOutASingleHitPoint(t *testing.T) {
	// Defense exceeds strength, so the raw hit is below 1. The floor still
	// removes the last hit point instead of healing the defender.
	result := battle(pet("a", 1, 80, 0, -99), pet("b", 1, 80, 0, -99), zeroIntn)
	if !result.Victory || result.Rounds != 1 || result.Winner.ID != "a" {
		t.Fatalf("result = %+v", result)
	}
	if result.Reward != 29 {
		t.Fatalf("reward = %d, want 29", result.Reward)
	}
}

func TestBattleSpeedUsesIntegerDefense(t *testing.T) {
	// Strength 10 against speed 8 or 9 is 6 damage. Speed 10 drops that to 5.
	// 100 hit points therefore last 17 rounds, then exactly 20.
	fast := battle(pet("a", 10, 0, 0, 100), pet("b", 1, 8, 0, 0), zeroIntn)
	sameFloor := battle(pet("a", 10, 0, 0, 100), pet("b", 1, 9, 0, 0), zeroIntn)
	slower := battle(pet("a", 10, 0, 0, 100), pet("b", 1, 10, 0, 0), zeroIntn)
	if !fast.Victory || fast.Rounds != 17 || fast.Reward != 13 || fast.Winner.ID != "a" {
		t.Fatalf("speed 8 = %+v", fast)
	}
	if sameFloor.Rounds != fast.Rounds || sameFloor.Reward != fast.Reward {
		t.Fatalf("speed 9 = %+v, want the same result as speed 8", sameFloor)
	}
	if !slower.Victory || slower.Rounds != 20 || slower.Reward != 10 {
		t.Fatalf("speed 10 = %+v", slower)
	}
}

func TestBattleIntelligenceUsesIntegerDivision(t *testing.T) {
	// One damage per swing and one extra hit point, so the cap decides it.
	nine := battle(pet("a", 1, 0, 9, 101), pet("b", 1, 0, 0, 100), zeroIntn)
	nineteen := battle(pet("a", 1, 0, 19, 101), pet("b", 1, 0, 0, 100), zeroIntn)
	if !nine.Victory || nine.Rounds != 20 || nine.Reward != 10 {
		t.Fatalf("intelligence 9 = %+v", nine)
	}
	if !nineteen.Victory || nineteen.Rounds != 20 || nineteen.Reward != 11 {
		t.Fatalf("intelligence 19 = %+v", nineteen)
	}
}

func TestBattleRejectsNilRoll(t *testing.T) {
	result := battle(pet("a", 1, 0, 0, 0), pet("b", 1, 0, 0, 0), nil)
	if result.Winner != nil || result.Loser != nil || result.Victory || result.Rounds != 0 || result.Reward != 0 {
		t.Fatalf("nil roll = %+v", result)
	}
}

func TestBattlePublicResultIsWellFormed(t *testing.T) {
	result := Battle(pet("a", 40, 10, 10, 10), pet("b", 30, 10, 10, 10))
	if result.Rounds < 1 || result.Rounds > 20 {
		t.Fatalf("rounds = %d", result.Rounds)
	}
	if result.Winner == nil || result.Loser == nil || result.Winner == result.Loser {
		t.Fatalf("pets = %+v", result)
	}
	if result.Victory && result.Winner.ID != "a" {
		t.Fatalf("victory winner = %s", result.Winner.ID)
	}
	if !result.Victory && result.Winner.ID != "b" {
		t.Fatalf("loss winner = %s", result.Winner.ID)
	}
	if result.Reward < 10 {
		t.Fatalf("reward = %d", result.Reward)
	}
}

func TestBattleChallengerCanLoseOnTheRoundCap(t *testing.T) {
	result := battle(pet("a", 1, 0, 40, 0), pet("b", 1, 0, 0, 100), zeroIntn)
	if result.Victory || result.Rounds != 20 || result.Winner.ID != "b" || result.Loser.ID != "a" {
		t.Fatalf("result = %+v", result)
	}
	if result.Reward != 10 {
		t.Fatalf("reward = %d, want 10", result.Reward)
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
	result = Battle(nil, nil)
	if result.Winner != nil || result.Loser != nil || result.Rounds != 0 || result.Reward != 0 {
		t.Fatalf("nil public battle = %+v", result)
	}
}
