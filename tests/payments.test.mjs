import assert from 'node:assert/strict';
import test from 'node:test';
import { allocateOldestFirst, outstandingBalance, paymentState } from '../src/domain/payments.ts';

test('allocates partial payments against oldest outstanding entries first', () => {
  assert.deepEqual(allocateOldestFirst(12500, [
    { collectionEntryId: 'old', outstandingPaise: 10000 },
    { collectionEntryId: 'new', outstandingPaise: 20000 },
  ]), [
    { collectionEntryId: 'old', amountPaise: 10000 },
    { collectionEntryId: 'new', amountPaise: 2500 },
  ]);
});

test('rejects zero, negative, fractional-paise, and over-balance payments', () => {
  const entries = [{ collectionEntryId: 'one', outstandingPaise: 1000 }];
  for (const amount of [0, -1, 1.2, 1001]) assert.throws(() => allocateOldestFirst(amount, entries));
});

test('derives unpaid, partial, and fully paid balances from ledger values', () => {
  assert.equal(paymentState(5000, 0), 'unpaid');
  assert.equal(paymentState(5000, 2000), 'partially_paid');
  assert.equal(paymentState(5000, 5000), 'fully_paid');
  assert.equal(outstandingBalance(5000, 3000), 2000);
});
