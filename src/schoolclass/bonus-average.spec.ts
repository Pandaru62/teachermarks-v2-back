import { averageOnTwenty } from './bonus-average';

const result = (
  mark: number,
  isBonus = false,
  scale = 20,
  coefficient = 1,
) => ({
  mark,
  isAbsent: false,
  isUnmarked: false,
  test: { isBonus, scale, coefficient },
});

test('exclut les bonus inférieurs ou égaux et conserve un vrai zéro', () => {
  expect(
    averageOnTwenty([result(12), result(6, true, 10), result(5, true)]),
  ).toBe(12);
  expect(averageOnTwenty([result(0)])).toBe(0);
  expect(averageOnTwenty([result(20, true)])).toBeNull();
});
test('compare sur le même barème et garde le poids du coefficient', () => {
  expect(
    averageOnTwenty([result(10), result(9, true, 10, 2), result(12, true, 30)]),
  ).toBe(14);
});
test('les bonus ne peuvent pas se pénaliser entre eux', () => {
  const rows = [result(10), result(11, true), result(20, true)];
  expect(averageOnTwenty(rows)).toBe(15);
  expect(averageOnTwenty(rows.reverse())).toBe(15);
});
test('ignore les absences et notes non attribuées', () => {
  expect(
    averageOnTwenty([
      result(8),
      { ...result(20, true), isAbsent: true },
      { ...result(20), isUnmarked: true },
    ]),
  ).toBe(8);
});
