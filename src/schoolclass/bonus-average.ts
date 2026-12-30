type Score = { earned: number; possible: number; bonus: boolean };

// Start with the ordinary scores. Trying the highest ratios first makes
// the result independent of input order, even with different weights.
export function bonusAverage(scores: Score[]): number | null {
  let earned = 0;
  let possible = 0;
  const bonuses: Score[] = [];
  for (const score of scores) {
    if (
      !Number.isFinite(score.earned) ||
      !Number.isFinite(score.possible) ||
      score.possible <= 0
    )
      continue;
    if (score.bonus) bonuses.push(score);
    else {
      earned += score.earned;
      possible += score.possible;
    }
  }
  if (!possible) return null;
  bonuses.sort((a, b) => b.earned / b.possible - a.earned / a.possible);
  for (const score of bonuses) {
    if (score.earned * possible <= earned * score.possible) break;
    earned += score.earned;
    possible += score.possible;
  }
  return earned / possible;
}

type Assessment = {
  mark: number | string | { toString(): string } | null;
  isAbsent: boolean;
  isUnmarked: boolean;
  test: {
    isBonus: boolean;
    coefficient: number | string | { toString(): string };
    scale: number;
  };
};

export function averageOnTwenty(rows: Assessment[]): number | null {
  const ratio = bonusAverage(
    rows.flatMap(({ test, mark, isAbsent, isUnmarked }) => {
      if (isAbsent || isUnmarked || mark == null) return [];
      const weight = Number(test.coefficient);
      return [
        {
          earned: Number(mark) * weight,
          possible: test.scale * weight,
          bonus: test.isBonus,
        },
      ];
    }),
  );
  return ratio === null ? null : ratio * 20;
}
