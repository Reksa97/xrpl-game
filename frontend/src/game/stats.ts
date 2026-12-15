export interface PetStats {
  strength: number;
  speed: number;
  intelligence: number;
  endurance: number;
}

// Matches backend/internal/game/pet.go hexToStat.
export function statFromDnaSegment(segment: string): number {
  if (segment.length === 0) {
    return 1;
  }

  let sum = 0;
  for (let i = 0; i < segment.length; i++) {
    const value = Number.parseInt(segment[i], 16);
    sum += Number.isNaN(value) ? 0 : value;
  }

  const stat = Math.floor((sum * 100) / (15 * segment.length));
  return Math.max(1, Math.min(100, stat));
}

export function petStatsFromDna(dna: string): PetStats {
  const padded = dna.length >= 32 ? dna : dna.padEnd(32, "0");
  return {
    strength: statFromDnaSegment(padded.slice(0, 8)),
    speed: statFromDnaSegment(padded.slice(8, 16)),
    intelligence: statFromDnaSegment(padded.slice(16, 24)),
    endurance: statFromDnaSegment(padded.slice(24, 32)),
  };
}
