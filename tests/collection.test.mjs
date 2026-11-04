import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateEarningsPaise, findSeasonForDate, kilogramsToGrams, resolveRatePerKgPaise, rupeesToPaise } from '../src/domain/collection.ts';

test('converts decimal kilogram values to exact integer grams', () => {
  assert.equal(kilogramsToGrams('25.75'), 25750);
  assert.equal(kilogramsToGrams('0.001'), 1);
  assert.equal(kilogramsToGrams('0', true), 0);
  assert.throws(() => kilogramsToGrams('0.0001'), /three decimal places/);
  assert.throws(() => kilogramsToGrams('-1'), /non-negative/);
});

test('converts rupees to paise without floating point rounding', () => {
  assert.equal(rupeesToPaise('12.35'), 1235);
  assert.equal(rupeesToPaise('10'), 1000);
  assert.throws(() => rupeesToPaise('1.005'), /two decimal places/);
});

test('calculates earnings from each saved weight and rate snapshot', () => {
  assert.equal(calculateEarningsPaise(25000, 1000), 25000); // 25 kg × ₹10/kg = ₹250
  assert.equal(calculateEarningsPaise(25750, 1200), 30900); // 25.75 kg × ₹12/kg = ₹309
  assert.equal(calculateEarningsPaise(1, 1000), 1);
});

test('applies worker override before date rate and farm default', () => {
  assert.equal(resolveRatePerKgPaise(1500, 1200, 1000), 1500);
  assert.equal(resolveRatePerKgPaise(null, 1200, 1000), 1200);
  assert.equal(resolveRatePerKgPaise(null, null, 1000), 1000);
});

test('matches collection dates to a season and rejects ambiguous ranges', () => {
  const seasons = [
    { id: 'a', start_date: '2026-10-01', end_date: '2027-03-31' },
    { id: 'b', start_date: '2027-10-01', end_date: '2028-03-31' },
  ];
  assert.equal(findSeasonForDate('2026-11-04', seasons)?.id, 'a');
  assert.equal(findSeasonForDate('2027-06-01', seasons), null);
  assert.throws(() => findSeasonForDate('2026-11-04', [seasons[0], { id: 'c', start_date: '2026-11-01', end_date: '2027-01-01' }]), /More than one season/);
});
