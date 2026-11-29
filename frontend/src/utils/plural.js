// Polska odmiana rzeczowników po liczebnikach:
export function plural(count, one, few, many) {
  const n = Math.abs(count);

  if (n === 1) return one;

  const lastDigit = n % 10;
  const lastTwoDigits = n % 100;

  if (lastDigit >= 2 && lastDigit <= 4 && (lastTwoDigits < 12 || lastTwoDigits > 14)) {
    return few;
  }

  return many;
}
