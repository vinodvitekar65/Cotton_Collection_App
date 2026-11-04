import * as Crypto from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';
import { getDatabase } from '@/src/db/database';
import { isIsoDate } from '@/src/domain/dates';
import { allocateOldestFirst } from '@/src/domain/payments';
import type { PaymentMethod, PaymentOverview, PaymentReceiptData, PaymentRecord, PaymentWorkerBalance, RecordPaymentInput } from './types';

async function enqueue(db: SQLiteDatabase, entityType: string, entityId: string, farmId: string, operation: 'upsert' | 'delete', payload: unknown) {
  await db.runAsync(`INSERT INTO sync_metadata (id, entity_type, entity_id, farm_id, operation, payload_json)
    VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(entity_type, entity_id, operation) DO UPDATE SET
    farm_id = excluded.farm_id, payload_json = excluded.payload_json, status = 'pending', updated_at = datetime('now')`,
    Crypto.randomUUID(), entityType, entityId, farmId, operation, JSON.stringify(payload));
}

async function balanceWith(db: SQLiteDatabase, farmId: string, labourerId: string) {
  const result = await db.getFirstAsync<{ total_earnings_paise: number; total_paid_paise: number }>(`SELECT
    (SELECT COALESCE(SUM(earnings_paise), 0) FROM collection_entries WHERE farm_id = ? AND labourer_id = ?) AS total_earnings_paise,
    (SELECT COALESCE(SUM(CASE WHEN p.reverses_payment_id IS NULL THEN a.amount_paise ELSE -a.amount_paise END), 0)
      FROM payment_allocations a JOIN payments p ON p.farm_id = a.farm_id AND p.id = a.payment_id
      WHERE a.farm_id = ? AND a.labourer_id = ?) AS total_paid_paise`, farmId, labourerId, farmId, labourerId);
  const totalEarnings = result?.total_earnings_paise ?? 0;
  const totalPaid = result?.total_paid_paise ?? 0;
  return { totalEarningsPaise: totalEarnings, totalPaidPaise: totalPaid, pendingPaise: Math.max(0, totalEarnings - totalPaid) };
}

export async function getWorkerPaymentBalance(farmId: string, labourerId: string) {
  const db = await getDatabase();
  return balanceWith(db, farmId, labourerId);
}

export async function listPaymentWorkers(farmId: string) {
  const db = await getDatabase();
  return db.getAllAsync<PaymentWorkerBalance>(`SELECT l.id, l.full_name, l.mobile_number,
    (SELECT COALESCE(SUM(e.earnings_paise), 0) FROM collection_entries e WHERE e.farm_id = fl.farm_id AND e.labourer_id = l.id) AS total_earnings_paise,
    (SELECT COALESCE(SUM(CASE WHEN p.reverses_payment_id IS NULL THEN a.amount_paise ELSE -a.amount_paise END), 0)
      FROM payment_allocations a JOIN payments p ON p.farm_id = a.farm_id AND p.id = a.payment_id
      WHERE a.farm_id = fl.farm_id AND a.labourer_id = l.id) AS total_paid_paise,
    max(0, (SELECT COALESCE(SUM(e.earnings_paise), 0) FROM collection_entries e WHERE e.farm_id = fl.farm_id AND e.labourer_id = l.id) -
      (SELECT COALESCE(SUM(CASE WHEN p.reverses_payment_id IS NULL THEN a.amount_paise ELSE -a.amount_paise END), 0)
       FROM payment_allocations a JOIN payments p ON p.farm_id = a.farm_id AND p.id = a.payment_id
       WHERE a.farm_id = fl.farm_id AND a.labourer_id = l.id)) AS pending_paise
    FROM farm_labourers fl JOIN labourers l ON l.id = fl.labourer_id
    WHERE fl.farm_id = ? ORDER BY l.full_name COLLATE NOCASE`, farmId);
}

export async function getPaymentOverview(farmId: string): Promise<PaymentOverview> {
  const workers = await listPaymentWorkers(farmId);
  return workers.reduce<PaymentOverview>((summary, worker) => {
    const earnings = worker.total_earnings_paise;
    const paid = worker.total_paid_paise;
    const pending = worker.pending_paise;
    summary.totalEarningsPaise += earnings;
    summary.totalPaidPaise += paid;
    summary.totalPendingPaise += pending;
    if (earnings > 0 && pending === 0) summary.fullyPaidLabourers += 1;
    else if (paid > 0 && pending > 0) summary.partiallyPaidLabourers += 1;
    else if (earnings > 0 && paid === 0) summary.unpaidLabourers += 1;
    return summary;
  }, { totalEarningsPaise: 0, totalPaidPaise: 0, totalPendingPaise: 0, fullyPaidLabourers: 0, partiallyPaidLabourers: 0, unpaidLabourers: 0 });
}

export async function listPaymentHistory(farmId: string) {
  const db = await getDatabase();
  return db.getAllAsync<PaymentRecord>(`SELECT p.id, p.labourer_id, l.full_name AS labourer_name, p.payment_date, p.amount_paise, p.method,
    p.transaction_reference, p.notes, p.reverses_payment_id,
    EXISTS (SELECT 1 FROM payments reversal WHERE reversal.farm_id = p.farm_id AND reversal.reverses_payment_id = p.id) AS has_reversal
    FROM payments p JOIN labourers l ON l.id = p.labourer_id
    WHERE p.farm_id = ? ORDER BY p.payment_date DESC, p.created_at DESC`, farmId);
}

export async function recordPayment(input: RecordPaymentInput) {
  if (!isIsoDate(input.paymentDate)) throw new Error('Enter a valid payment date');
  if (!Number.isSafeInteger(input.amountPaise) || input.amountPaise <= 0) throw new Error('Payment amount must be a positive value');
  if (!['cash', 'upi', 'other'].includes(input.method)) throw new Error('Select a valid payment method');
  const db = await getDatabase();
  const paymentId = Crypto.randomUUID();
  await db.withExclusiveTransactionAsync(async (txn) => {
    const assigned = await txn.getFirstAsync<{ id: string }>('SELECT id FROM farm_labourers WHERE farm_id = ? AND labourer_id = ?', input.farmId, input.labourerId);
    if (!assigned) throw new Error('Labourer is not assigned to this farm');
    const totals = await balanceWith(txn, input.farmId, input.labourerId);
    if (input.amountPaise > totals.pendingPaise) throw new Error('Payment exceeds the outstanding balance');
    const outstandingEntries = await txn.getAllAsync<{ collectionEntryId: string; outstandingPaise: number }>(`SELECT e.id AS collectionEntryId,
      e.earnings_paise - COALESCE((SELECT SUM(CASE WHEN p.reverses_payment_id IS NULL THEN a.amount_paise ELSE -a.amount_paise END)
        FROM payment_allocations a JOIN payments p ON p.farm_id = a.farm_id AND p.id = a.payment_id
        WHERE a.farm_id = e.farm_id AND a.collection_entry_id = e.id), 0) AS outstandingPaise
      FROM collection_entries e JOIN collection_days d ON d.farm_id = e.farm_id AND d.id = e.collection_day_id
      WHERE e.farm_id = ? AND e.labourer_id = ? ORDER BY d.collection_date, e.created_at, e.id`, input.farmId, input.labourerId);
    const allocations = allocateOldestFirst(input.amountPaise, outstandingEntries);
    await txn.runAsync(`INSERT INTO payments (id, farm_id, labourer_id, payment_date, amount_paise, method, transaction_reference, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, paymentId, input.farmId, input.labourerId, input.paymentDate, input.amountPaise, input.method, input.transactionReference?.trim() || null, input.notes?.trim() || null);
    for (const allocation of allocations) {
      const allocationId = Crypto.randomUUID();
      await txn.runAsync(`INSERT INTO payment_allocations (id, farm_id, payment_id, collection_entry_id, labourer_id, amount_paise)
        VALUES (?, ?, ?, ?, ?, ?)`, allocationId, input.farmId, paymentId, allocation.collectionEntryId, input.labourerId, allocation.amountPaise);
      await enqueue(txn, 'payment_allocations', allocationId, input.farmId, 'upsert', { id: allocationId, farm_id: input.farmId, payment_id: paymentId, collection_entry_id: allocation.collectionEntryId, labourer_id: input.labourerId, amount_paise: allocation.amountPaise });
    }
    await enqueue(txn, 'payments', paymentId, input.farmId, 'upsert', { id: paymentId, farm_id: input.farmId, labourer_id: input.labourerId, payment_date: input.paymentDate, amount_paise: input.amountPaise, method: input.method, transaction_reference: input.transactionReference?.trim() || null, notes: input.notes?.trim() || null, reverses_payment_id: null });
  });
  return paymentId;
}

export async function reversePayment(farmId: string, paymentId: string, reversalDate: string, reason?: string) {
  if (!isIsoDate(reversalDate)) throw new Error('Enter a valid reversal date');
  const db = await getDatabase();
  const reversalId = Crypto.randomUUID();
  await db.withExclusiveTransactionAsync(async (txn) => {
    const original = await txn.getFirstAsync<{ id: string; labourer_id: string; amount_paise: number; reverses_payment_id: string | null }>(
      'SELECT id, labourer_id, amount_paise, reverses_payment_id FROM payments WHERE farm_id = ? AND id = ?', farmId, paymentId);
    if (!original || original.reverses_payment_id) throw new Error('This payment cannot be reversed');
    const alreadyReversed = await txn.getFirstAsync<{ id: string }>('SELECT id FROM payments WHERE farm_id = ? AND reverses_payment_id = ?', farmId, paymentId);
    if (alreadyReversed) throw new Error('This payment has already been reversed');
    const allocations = await txn.getAllAsync<{ collection_entry_id: string; amount_paise: number }>(
      'SELECT collection_entry_id, amount_paise FROM payment_allocations WHERE farm_id = ? AND payment_id = ?', farmId, paymentId);
    const allocatedTotal = allocations.reduce((sum, item) => sum + item.amount_paise, 0);
    if (allocatedTotal !== original.amount_paise) throw new Error('Payment allocation history is incomplete');
    await txn.runAsync(`INSERT INTO payments (id, farm_id, labourer_id, payment_date, amount_paise, method, transaction_reference, notes, reverses_payment_id)
      VALUES (?, ?, ?, ?, ?, 'other', ?, ?, ?)`, reversalId, farmId, original.labourer_id, reversalDate, original.amount_paise, `REVERSAL-${paymentId}`, reason?.trim() || null, paymentId);
    for (const allocation of allocations) {
      const id = Crypto.randomUUID();
      await txn.runAsync(`INSERT INTO payment_allocations (id, farm_id, payment_id, collection_entry_id, labourer_id, amount_paise)
        VALUES (?, ?, ?, ?, ?, ?)`, id, farmId, reversalId, allocation.collection_entry_id, original.labourer_id, allocation.amount_paise);
      await enqueue(txn, 'payment_allocations', id, farmId, 'upsert', { id, farm_id: farmId, payment_id: reversalId, collection_entry_id: allocation.collection_entry_id, labourer_id: original.labourer_id, amount_paise: allocation.amount_paise });
    }
    await enqueue(txn, 'payments', reversalId, farmId, 'upsert', { id: reversalId, farm_id: farmId, labourer_id: original.labourer_id, payment_date: reversalDate, amount_paise: original.amount_paise, method: 'other', transaction_reference: `REVERSAL-${paymentId}`, notes: reason?.trim() || null, reverses_payment_id: paymentId });
  });
  return reversalId;
}

export async function getPaymentReceiptData(farmId: string, paymentId: string): Promise<PaymentReceiptData | null> {
  const db = await getDatabase();
  const payment = await db.getFirstAsync<Omit<PaymentReceiptData, 'allocations'>>(`SELECT p.id, f.name AS farm_name, l.full_name AS labourer_name, p.payment_date,
    p.amount_paise, p.method, p.transaction_reference, p.notes, p.reverses_payment_id
    FROM payments p JOIN farms f ON f.id = p.farm_id JOIN labourers l ON l.id = p.labourer_id WHERE p.farm_id = ? AND p.id = ?`, farmId, paymentId);
  if (!payment) return null;
  const allocations = await db.getAllAsync<PaymentReceiptData['allocations'][number]>(`SELECT d.collection_date, e.weight_grams, e.rate_per_kg_paise, a.amount_paise
    FROM payment_allocations a JOIN collection_entries e ON e.farm_id = a.farm_id AND e.id = a.collection_entry_id
    JOIN collection_days d ON d.farm_id = e.farm_id AND d.id = e.collection_day_id
    WHERE a.farm_id = ? AND a.payment_id = ? ORDER BY d.collection_date, e.id`, farmId, paymentId);
  return { ...payment, allocations };
}
