export type OutstandingEntry = { collectionEntryId: string; outstandingPaise: number };
export type PaymentAllocation = { collectionEntryId: string; amountPaise: number };
export type PaymentState = 'unpaid' | 'partially_paid' | 'fully_paid';

export function paymentState(earningsPaise: number, paidPaise: number): PaymentState {
  if (earningsPaise <= 0 || paidPaise <= 0) return 'unpaid';
  return paidPaise >= earningsPaise ? 'fully_paid' : 'partially_paid';
}

export function outstandingBalance(earningsPaise: number, paidPaise: number) {
  return Math.max(0, earningsPaise - paidPaise);
}

export function allocateOldestFirst(amountPaise: number, entries: readonly OutstandingEntry[]): PaymentAllocation[] {
  if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) throw new Error('Payment amount must be a positive integer number of paise');
  const outstanding = entries.reduce((sum, entry) => sum + entry.outstandingPaise, 0);
  if (amountPaise > outstanding) throw new Error('Payment exceeds the outstanding balance');
  let remaining = amountPaise;
  const allocations: PaymentAllocation[] = [];
  for (const entry of entries) {
    if (!Number.isSafeInteger(entry.outstandingPaise) || entry.outstandingPaise < 0) throw new Error('Entry balance is invalid');
    if (remaining === 0) break;
    const amount = Math.min(remaining, entry.outstandingPaise);
    if (amount > 0) allocations.push({ collectionEntryId: entry.collectionEntryId, amountPaise: amount });
    remaining -= amount;
  }
  if (remaining !== 0) throw new Error('Payment could not be fully allocated');
  return allocations;
}
