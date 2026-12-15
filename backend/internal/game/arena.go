package game

import "math/rand"

// BattleResult represents the outcome of a battle
type BattleResult struct {
	Winner  *Pet
	Loser   *Pet
	Victory bool // From challenger's perspective
	Reward  int  // Spark tokens reward
	Rounds  int  // How many rounds the battle lasted
}

// Battle simulates a battle between two pets.
func Battle(challenger, opponent *Pet) BattleResult {
	return battle(challenger, opponent, rand.Intn)
}

func battle(challenger, opponent *Pet, intn func(n int) int) BattleResult {
	if challenger == nil || opponent == nil || intn == nil {
		return BattleResult{}
	}

	challengerHP := 100 + challenger.Stats.Endurance
	opponentHP := 100 + opponent.Stats.Endurance

	rounds := 0
	for challengerHP > 0 && opponentHP > 0 && rounds < 20 {
		rounds++

		attackPower := challenger.Stats.Strength + intn(20)
		defense := opponent.Stats.Speed/2 + intn(10)
		damage := max(1, attackPower-defense)
		opponentHP -= damage

		if opponentHP <= 0 {
			break
		}

		attackPower = opponent.Stats.Strength + intn(20)
		defense = challenger.Stats.Speed/2 + intn(10)
		damage = max(1, attackPower-defense)
		challengerHP -= damage
	}

	victory := challengerHP > opponentHP
	reward := 10
	if victory {
		reward += (20 - rounds) + (challenger.Stats.Intelligence / 10)
	}

	winner, loser := opponent, challenger
	if victory {
		winner, loser = challenger, opponent
	}

	return BattleResult{
		Winner:  winner,
		Loser:   loser,
		Victory: victory,
		Reward:  reward,
		Rounds:  rounds,
	}
}

func max(a, b int) int {
	if a > b {
		return a
	}
	return b
}
