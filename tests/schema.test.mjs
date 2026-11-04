import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { isIsoDate, isValidDateRange } from '../src/domain/dates.ts';

const schemaSource = readFileSync(new URL('../src/db/schema.ts', import.meta.url), 'utf8');
const schema = schemaSource.match(/export const INITIAL_SCHEMA = `([\s\S]*?)`;/)?.[1];
assert.ok(schema, 'SQLite schema string is present');
const syncMigration = schemaSource.match(/\n\s*2: `([\s\S]*?)`/i)?.[1];
assert.ok(syncMigration,'sync timestamp migration is present');
const paymentMigration = schemaSource.match(/\n\s*3: `([\s\S]*?)`/i)?.[1];
assert.ok(paymentMigration,'payment allocation guard migration is present');

function databaseWithFarmRecords() {
  const db = new DatabaseSync(':memory:');
  db.exec(schema);
  db.prepare('INSERT INTO users (id) VALUES (?)').run('user-1');
  db.prepare('INSERT INTO farms (id, user_id, name) VALUES (?, ?, ?)').run('farm-a', 'user-1', 'Main Farm');
  db.prepare('INSERT INTO farms (id, user_id, name) VALUES (?, ?, ?)').run('farm-b', 'user-1', 'Back Farm');
  db.prepare('INSERT INTO farm_memberships (id, farm_id, user_id, role) VALUES (?, ?, ?, ?)').run('member-a', 'farm-a', 'user-1', 'owner');
  db.prepare('INSERT INTO farm_memberships (id, farm_id, user_id, role) VALUES (?, ?, ?, ?)').run('member-b', 'farm-b', 'user-1', 'owner');
  db.prepare('INSERT INTO labourers (id, user_id, full_name, joining_date) VALUES (?, ?, ?, ?)').run('worker-a', 'user-1', 'Ramesh', '2026-01-01');
  db.prepare('INSERT INTO farm_labourers (id, farm_id, labourer_id) VALUES (?, ?, ?)').run('assign-a', 'farm-a', 'worker-a');
  db.prepare('INSERT INTO seasons (id, farm_id, name, start_date, end_date) VALUES (?, ?, ?, ?, ?)').run('season-a', 'farm-a', 'Season A', '2026-10-01', '2027-03-31');
  db.prepare('INSERT INTO seasons (id, farm_id, name, start_date, end_date) VALUES (?, ?, ?, ?, ?)').run('season-b', 'farm-b', 'Season B', '2026-10-01', '2027-03-31');
  db.prepare('INSERT INTO collection_days (id, farm_id, season_id, collection_date) VALUES (?, ?, ?, ?)').run('day-a', 'farm-a', 'season-a', '2026-11-04');
  db.prepare('INSERT INTO collection_days (id, farm_id, season_id, collection_date) VALUES (?, ?, ?, ?)').run('day-b', 'farm-b', 'season-b', '2026-11-04');
  return db;
}

function addEntry(db, { id = 'entry-a', farmId = 'farm-a', dayId = 'day-a', seasonId = 'season-a', labourerId = 'worker-a' } = {}) {
  db.prepare(`INSERT INTO collection_entries (id, farm_id, collection_day_id, season_id, labourer_id,
    weight_grams, rate_per_kg_paise, earnings_paise) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, farmId, dayId, seasonId, labourerId, 25000, 1000, 25000);
}

test('upgrades existing SQLite v1 databases without dropping records',()=>{
  const db=databaseWithFarmRecords();addEntry(db);db.exec(syncMigration);db.exec(paymentMigration);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version,3);
  assert.equal(db.prepare('SELECT id FROM collection_entries WHERE id=?').get('entry-a').id,'entry-a');
  assert.ok(db.prepare('PRAGMA table_info(seasons)').all().some(column=>column.name==='updated_at'));
  assert.ok(db.prepare('PRAGMA table_info(farm_labourers)').all().some(column=>column.name==='updated_at'));
  db.close();
});

test('allows separate farms to keep records on the same date', () => {
  const db = databaseWithFarmRecords();
  addEntry(db);
  assert.equal(db.prepare('SELECT count(*) AS n FROM collection_entries WHERE farm_id = ?').get('farm-a').n, 1);
  assert.equal(db.prepare('SELECT count(*) AS n FROM collection_entries WHERE farm_id = ?').get('farm-b').n, 0);
  db.close();
});

test('keeps date-specific cotton rates farm-scoped and prevents duplicate worker entries', () => {
  const db = databaseWithFarmRecords();
  db.prepare('INSERT INTO farm_daily_rates (id, farm_id, rate_date, rate_per_kg_paise) VALUES (?, ?, ?, ?)').run('rate-a', 'farm-a', '2026-11-04', 1000);
  db.prepare('INSERT INTO farm_daily_rates (id, farm_id, rate_date, rate_per_kg_paise) VALUES (?, ?, ?, ?)').run('rate-b', 'farm-b', '2026-11-04', 1200);
  addEntry(db);
  assert.equal(db.prepare('SELECT rate_per_kg_paise AS rate FROM farm_daily_rates WHERE farm_id = ?').get('farm-a').rate, 1000);
  assert.equal(db.prepare('SELECT rate_per_kg_paise AS rate FROM farm_daily_rates WHERE farm_id = ?').get('farm-b').rate, 1200);
  assert.throws(() => addEntry(db, { id: 'entry-duplicate' }), /UNIQUE constraint failed/);
  db.close();
});

test('rejects a collection entry that points to another farm day, season, or labourer assignment', () => {
  for (const value of [
    { farmId: 'farm-b', dayId: 'day-a', seasonId: 'season-b', labourerId: 'worker-a' },
    { farmId: 'farm-a', dayId: 'day-a', seasonId: 'season-b', labourerId: 'worker-a' },
    { farmId: 'farm-b', dayId: 'day-b', seasonId: 'season-b', labourerId: 'worker-a' },
  ]) {
    const db = databaseWithFarmRecords();
    assert.throws(() => addEntry(db, value), /FOREIGN KEY constraint failed/);
    db.close();
  }
});

test('rejects a payment for a worker not assigned to that farm', () => {
  const db = databaseWithFarmRecords();
  assert.throws(() => db.prepare(`INSERT INTO payments (id, farm_id, labourer_id, payment_date, amount_paise, method)
    VALUES (?, ?, ?, ?, ?, ?)`).run('payment-b', 'farm-b', 'worker-a', '2026-11-04', 10000, 'cash'), /outstanding earnings|FOREIGN KEY constraint failed/);
  db.close();
});

test('rejects payment allocations crossing farm boundaries', () => {
  const db = databaseWithFarmRecords();
  addEntry(db);
  db.prepare(`INSERT INTO payments (id, farm_id, labourer_id, payment_date, amount_paise, method)
    VALUES (?, ?, ?, ?, ?, ?)`).run('payment-a', 'farm-a', 'worker-a', '2026-11-04', 10000, 'cash');
  assert.throws(() => db.prepare(`INSERT INTO payment_allocations (id, farm_id, payment_id, collection_entry_id, labourer_id, amount_paise)
    VALUES (?, ?, ?, ?, ?, ?)`).run('allocation-x', 'farm-b', 'payment-a', 'entry-a', 'worker-a', 10000), /cannot exceed|FOREIGN KEY constraint failed/);
  db.close();
});

test('preserves collection and payment history when a farm is archived', () => {
  const db = databaseWithFarmRecords();
  addEntry(db);
  db.prepare(`INSERT INTO payments (id, farm_id, labourer_id, payment_date, amount_paise, method)
    VALUES (?, ?, ?, ?, ?, ?)`).run('payment-a', 'farm-a', 'worker-a', '2026-11-04', 10000, 'cash');
  db.prepare('UPDATE farms SET is_archived = 1 WHERE id = ?').run('farm-a');
  assert.equal(db.prepare('SELECT count(*) AS n FROM collection_entries WHERE farm_id = ?').get('farm-a').n, 1);
  assert.equal(db.prepare('SELECT count(*) AS n FROM payments WHERE farm_id = ?').get('farm-a').n, 1);
  db.close();
});

test('prevents editing or deleting posted payments and allocations', () => {
  const db = databaseWithFarmRecords();
  addEntry(db);
  db.prepare(`INSERT INTO payments (id, farm_id, labourer_id, payment_date, amount_paise, method)
    VALUES (?, ?, ?, ?, ?, ?)`).run('payment-a', 'farm-a', 'worker-a', '2026-11-04', 10000, 'cash');
  db.prepare(`INSERT INTO payment_allocations (id, farm_id, payment_id, collection_entry_id, labourer_id, amount_paise)
    VALUES (?, ?, ?, ?, ?, ?)`).run('allocation-a', 'farm-a', 'payment-a', 'entry-a', 'worker-a', 10000);
  assert.throws(() => db.prepare('UPDATE payments SET amount_paise = 1 WHERE id = ?').run('payment-a'), /immutable/);
  assert.throws(() => db.prepare('DELETE FROM payments WHERE id = ?').run('payment-a'), /immutable/);
  assert.throws(() => db.prepare('DELETE FROM payment_allocations WHERE id = ?').run('allocation-a'), /immutable/);
  db.close();
});

test('prevents payment amounts above earnings and allocations above the payment', () => {
  const db = databaseWithFarmRecords();
  addEntry(db);
  assert.throws(() => db.prepare(`INSERT INTO payments (id, farm_id, labourer_id, payment_date, amount_paise, method)
    VALUES (?, ?, ?, ?, ?, ?)`).run('payment-too-large', 'farm-a', 'worker-a', '2026-11-04', 25001, 'cash'), /outstanding earnings/);
  db.prepare(`INSERT INTO payments (id, farm_id, labourer_id, payment_date, amount_paise, method)
    VALUES (?, ?, ?, ?, ?, ?)`).run('payment-partial', 'farm-a', 'worker-a', '2026-11-04', 10000, 'cash');
  db.prepare(`INSERT INTO payment_allocations (id, farm_id, payment_id, collection_entry_id, labourer_id, amount_paise)
    VALUES (?, ?, ?, ?, ?, ?)`).run('allocation-partial', 'farm-a', 'payment-partial', 'entry-a', 'worker-a', 10000);
  assert.throws(() => db.prepare(`INSERT INTO payment_allocations (id, farm_id, payment_id, collection_entry_id, labourer_id, amount_paise)
    VALUES (?, ?, ?, ?, ?, ?)`).run('allocation-over', 'farm-a', 'payment-partial', 'entry-a', 'worker-a', 1), /cannot exceed/);
  db.close();
});

test('prevents editing collection earnings below already allocated payments',()=>{
  const db=databaseWithFarmRecords();addEntry(db);
  db.prepare(`INSERT INTO payments (id,farm_id,labourer_id,payment_date,amount_paise,method) VALUES (?,?,?,?,?,?)`).run('payment-a','farm-a','worker-a','2026-11-04',10000,'cash');
  db.prepare(`INSERT INTO payment_allocations (id,farm_id,payment_id,collection_entry_id,labourer_id,amount_paise) VALUES (?,?,?,?,?,?)`).run('allocation-a','farm-a','payment-a','entry-a','worker-a',10000);
  assert.throws(()=>db.prepare('UPDATE collection_entries SET earnings_paise=9999 WHERE id=?').run('entry-a'),/below posted payments/);
  db.prepare('UPDATE collection_entries SET earnings_paise=10000 WHERE id=?').run('entry-a');
  db.close();
});

test('caps payment allocations at each individual collection entry balance',()=>{
  const db=databaseWithFarmRecords();addEntry(db);
  db.prepare('UPDATE collection_entries SET earnings_paise=10000 WHERE id=?').run('entry-a');
  db.prepare('INSERT INTO collection_days(id,farm_id,season_id,collection_date) VALUES(?,?,?,?)').run('day-a2','farm-a','season-a','2026-11-05');
  db.prepare(`INSERT INTO collection_entries(id,farm_id,collection_day_id,season_id,labourer_id,weight_grams,rate_per_kg_paise,earnings_paise) VALUES(?,?,?,?,?,?,?,?)`).run('entry-a2','farm-a','day-a2','season-a','worker-a',15000,1000,15000);
  db.prepare('INSERT INTO payments(id,farm_id,labourer_id,payment_date,amount_paise,method) VALUES(?,?,?,?,?,?)').run('payment-a','farm-a','worker-a','2026-11-05',15000,'cash');
  assert.throws(()=>db.prepare('INSERT INTO payment_allocations(id,farm_id,payment_id,collection_entry_id,labourer_id,amount_paise) VALUES(?,?,?,?,?,?)').run('allocation-a','farm-a','payment-a','entry-a','worker-a',10001),/exceeds collection earnings/);
  db.close();
});

test('supports immutable payment reversals that restore the outstanding balance', () => {
  const db = databaseWithFarmRecords();
  addEntry(db);
  db.prepare(`INSERT INTO payments (id, farm_id, labourer_id, payment_date, amount_paise, method)
    VALUES (?, ?, ?, ?, ?, ?)`).run('payment-original', 'farm-a', 'worker-a', '2026-11-04', 10000, 'cash');
  db.prepare(`INSERT INTO payment_allocations (id, farm_id, payment_id, collection_entry_id, labourer_id, amount_paise)
    VALUES (?, ?, ?, ?, ?, ?)`).run('allocation-original', 'farm-a', 'payment-original', 'entry-a', 'worker-a', 10000);
  db.prepare(`INSERT INTO payments (id, farm_id, labourer_id, payment_date, amount_paise, method, reverses_payment_id)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).run('payment-reversal', 'farm-a', 'worker-a', '2026-11-05', 10000, 'other', 'payment-original');
  db.prepare(`INSERT INTO payment_allocations (id, farm_id, payment_id, collection_entry_id, labourer_id, amount_paise)
    VALUES (?, ?, ?, ?, ?, ?)`).run('allocation-reversal', 'farm-a', 'payment-reversal', 'entry-a', 'worker-a', 10000);
  const balance = db.prepare(`SELECT
    (SELECT SUM(earnings_paise) FROM collection_entries WHERE farm_id = ? AND labourer_id = ?) -
    (SELECT SUM(CASE WHEN p.reverses_payment_id IS NULL THEN a.amount_paise ELSE -a.amount_paise END)
      FROM payment_allocations a JOIN payments p ON p.farm_id = a.farm_id AND p.id = a.payment_id WHERE a.farm_id = ? AND a.labourer_id = ?) AS pending`).get('farm-a', 'worker-a', 'farm-a', 'worker-a');
  assert.equal(balance.pending, 25000);
  assert.throws(() => db.prepare(`INSERT INTO payments (id, farm_id, labourer_id, payment_date, amount_paise, method, reverses_payment_id)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).run('duplicate-reversal', 'farm-a', 'worker-a', '2026-11-06', 10000, 'other', 'payment-original'), /reversal|UNIQUE/);
  db.close();
});

test('accepts real calendar dates and rejects malformed season ranges', () => {
  assert.equal(isIsoDate('2026-11-04'), true);
  assert.equal(isIsoDate('2026-02-29'), false);
  assert.equal(isValidDateRange('2026-10-01', '2027-03-31'), true);
  assert.equal(isValidDateRange('2027-03-31', '2026-10-01'), false);
});
