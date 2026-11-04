export function kilogramsToGrams(value: string | number, allowZero = false) {
  const text = String(value).trim();
  if (!/^\d+(?:\.\d{1,3})?$/.test(text)) throw new Error('Weight must be a non-negative number with up to three decimal places');
  const grams = Number(text) * 1000;
  if (!Number.isSafeInteger(grams) || (!allowZero && grams <= 0)) throw new Error(allowZero ? 'Weight is outside the supported range' : 'Weight must be greater than zero');
  return grams;
}

export function rupeesToPaise(value: string | number) {
  const text = String(value).trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) throw new Error('Rate must be a non-negative amount with up to two decimal places');
  const [rupees, fraction = ''] = text.split('.');
  const paise = Number(rupees) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(paise)) throw new Error('Rate is outside the supported range');
  return paise;
}

export function calculateEarningsPaise(weightGrams: number, ratePerKgPaise: number) {
  if (!Number.isSafeInteger(weightGrams) || weightGrams < 0) throw new Error('Weight must be a non-negative integer number of grams');
  if (!Number.isSafeInteger(ratePerKgPaise) || ratePerKgPaise < 0) throw new Error('Rate must be a non-negative integer number of paise');
  const earnings = Math.round((weightGrams * ratePerKgPaise) / 1000);
  if (!Number.isSafeInteger(earnings)) throw new Error('Earnings are outside the supported range');
  return earnings;
}

export function resolveRatePerKgPaise(workerOverride: number | null, dailyOverride: number | null, farmDefault: number) {
  return workerOverride ?? dailyOverride ?? farmDefault;
}

export function findSeasonForDate<T extends { start_date: string; end_date: string }>(date: string, seasons: readonly T[]) {
  const matches = seasons.filter((season) => season.start_date <= date && date <= season.end_date);
  if (matches.length > 1) throw new Error('More than one season covers this date');
  return matches[0] ?? null;
}
