import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { isIsoDate, isValidDateRange } from '../src/domain/dates.ts';
import { backfillHistoricalYesnis } from '../src/db/yesniMigration.ts';

const schemaSource = readFileSync(new URL('../src/db/schema.ts', import.meta.url), 'utf8');
const schema = schemaSource.match(/export const INITIAL_SCHEMA = `([\s\S]*?)`;/)?.[1];
assert.ok(schema, 'SQLite schema string is present');
const syncMigration = schemaSource.match(/\n\s*2: `([\s\S]*?)`/i)?.[1];
assert.ok(syncMigration,'sync timestamp migration is present');
const paymentMigration = schemaSource.match(/\n\s*3: `([\s\S]*?)`/i)?.[1];
assert.ok(paymentMigration,'payment allocation guard migration is present');
const yesniMigration = schemaSource.match(/\n\s*4: `([\s\S]*?)`/i)?.[1];
assert.ok(yesniMigration,'Yesni migration is present');
const yesniGuardMigration = schemaSource.match(/\n\s*5: `([\s\S]*?)`/i)?.[1];
assert.ok(yesniGuardMigration,'Yesni farm isolation migration is present');
const workspaceMigration = readFileSync(new URL('../supabase/migrations/0003_shared_workspace.sql', import.meta.url), 'utf8');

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

test('fresh install starts at the schema version already present and does not rerun ALTER migrations',()=>{
  const db=new DatabaseSync(':memory:');db.exec(schema);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version,5);
  assert.doesNotThrow(()=>db.exec('SELECT updated_at FROM seasons LIMIT 0; SELECT updated_at FROM farm_labourers LIMIT 0;'));
  assert.equal(db.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE type='table' AND name='yesnis'").get().n,1);
  db.close();
});

test('Yesni upgrade tolerates an older database that already has yesni_id',()=>{
  const db=databaseWithFarmRecords();
  assert.throws(()=>db.exec('ALTER TABLE collection_days ADD COLUMN yesni_id TEXT'),/duplicate column name: yesni_id/);
  assert.doesNotThrow(()=>db.exec(yesniMigration));
  assert.ok(db.prepare('PRAGMA table_info(collection_days)').all().some(column=>column.name==='yesni_id'));
  db.close();
});

test('v3 to v4 upgrade creates Yesni schema before backfilling legacy collection days',async()=>{
  const db=databaseWithFarmRecords();addEntry(db);
  db.prepare('UPDATE collection_days SET unassigned_weight_grams=1500 WHERE id=?').run('day-a');
  const before=db.prepare(`SELECT e.weight_grams,e.rate_per_kg_paise,e.earnings_paise,d.collection_date,d.unassigned_weight_grams
    FROM collection_entries e JOIN collection_days d ON d.id=e.collection_day_id WHERE e.id=?`).get('entry-a');
  // Recreate a real pre-Yesni v3 database while retaining its historical rows.
  db.exec(`DROP TRIGGER collection_day_yesni_farm_insert; DROP TRIGGER collection_day_yesni_farm_update;
    DROP INDEX idx_yesnis_farm_dates; DROP TABLE yesnis; ALTER TABLE collection_days DROP COLUMN yesni_id;
    PRAGMA user_version=3;`);
  const oldColumns=db.prepare('PRAGMA table_info(collection_days)').all();
  assert.equal(oldColumns.some(column=>column.name==='yesni_id'),false);

  db.exec('ALTER TABLE collection_days ADD COLUMN yesni_id TEXT;');
  db.exec(yesniMigration);
  const adapter={
    async getAllAsync(sql,...params){return db.prepare(sql).all(...params);},
    async getFirstAsync(sql,...params){return db.prepare(sql).get(...params);},
    async runAsync(sql,...params){return db.prepare(sql).run(...params);},
  };
  await backfillHistoricalYesnis(adapter);
  const after=db.prepare(`SELECT e.weight_grams,e.rate_per_kg_paise,e.earnings_paise,d.collection_date,d.unassigned_weight_grams,d.yesni_id
    FROM collection_entries e JOIN collection_days d ON d.id=e.collection_day_id WHERE e.id=?`).get('entry-a');
  assert.ok(after.yesni_id);
  assert.equal(db.prepare('SELECT name FROM yesnis WHERE id=?').get(after.yesni_id).name,'Historical collections');
  for(const field of ['weight_grams','rate_per_kg_paise','earnings_paise','collection_date','unassigned_weight_grams'])assert.equal(after[field],before[field]);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version,4);
  db.close();
});

function addEntry(db, { id = 'entry-a', farmId = 'farm-a', dayId = 'day-a', seasonId = 'season-a', labourerId = 'worker-a' } = {}) {
  db.prepare(`INSERT INTO collection_entries (id, farm_id, collection_day_id, season_id, labourer_id,
    weight_grams, rate_per_kg_paise, earnings_paise) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, farmId, dayId, seasonId, labourerId, 25000, 1000, 25000);
}

test('Yesni historical backfill leaves saved quantities and earnings unchanged',()=>{
  const db=databaseWithFarmRecords();addEntry(db);
  db.prepare('INSERT INTO yesnis(id,farm_id,season_id,yesni_number,name,start_date,end_date) VALUES(?,?,?,?,?,?,?)').run('legacy-a','farm-a','season-a',1,'Historical collections','2026-11-04','2026-11-04');
  db.prepare('UPDATE collection_days SET yesni_id=? WHERE farm_id=? AND id=?').run('legacy-a','farm-a','day-a');
  const old=db.prepare('SELECT weight_grams,rate_per_kg_paise,earnings_paise FROM collection_entries WHERE id=?').get('entry-a');
  assert.equal(old.weight_grams,25000);assert.equal(old.rate_per_kg_paise,1000);assert.equal(old.earnings_paise,25000);
  const linked=db.prepare('SELECT d.yesni_id,y.name FROM collection_days d JOIN yesnis y ON y.id=d.yesni_id WHERE d.id=?').get('day-a');
  assert.equal(linked.name,'Historical collections');assert.ok(linked.yesni_id);
  db.close();
});

test('Yesni totals and labourer earnings stay scoped to their farm and round',()=>{
  const db=databaseWithFarmRecords();addEntry(db);
  db.prepare('INSERT INTO yesnis(id,farm_id,season_id,yesni_number,name,start_date,end_date) VALUES(?,?,?,?,?,?,?)').run('y-a','farm-a','season-a',1,'First Yesni','2026-11-04','2026-11-08');
  db.prepare('INSERT INTO yesnis(id,farm_id,season_id,yesni_number,name,start_date,end_date) VALUES(?,?,?,?,?,?,?)').run('y-b','farm-b','season-b',1,'First Yesni','2026-11-04','2026-11-08');
  db.prepare('UPDATE collection_days SET yesni_id=? WHERE id=?').run('y-a','day-a');db.prepare('UPDATE collection_days SET yesni_id=? WHERE id=?').run('y-b','day-b');
  const report=db.prepare(`SELECT SUM(e.weight_grams) weight,SUM(e.earnings_paise) earnings FROM collection_entries e JOIN collection_days d ON d.farm_id=e.farm_id AND d.id=e.collection_day_id WHERE d.farm_id=? AND d.yesni_id=?`).get('farm-a','y-a');
  assert.equal(report.weight,25000);assert.equal(report.earnings,25000);
  assert.equal(db.prepare(`SELECT count(*) n FROM collection_days WHERE farm_id=? AND yesni_id=?`).get('farm-b','y-a').n,0);db.close();
});

test('Yesni numbering is independent per farm and date totals preserve assigned and unassigned cotton',()=>{
  const db=databaseWithFarmRecords();
  const insert=db.prepare('INSERT INTO yesnis(id,farm_id,season_id,yesni_number,name,start_date,end_date) VALUES(?,?,?,?,?,?,?)');
  insert.run('round-a1','farm-a','season-a',1,'First Yesni','2026-11-04','2026-11-08');
  insert.run('round-b1','farm-b','season-b',1,'First Yesni','2026-11-04','2026-11-08');
  insert.run('round-a2','farm-a','season-a',2,'Second Yesni','2026-11-15','2026-11-20');
  db.prepare('UPDATE collection_days SET yesni_id=?,unassigned_weight_grams=5000 WHERE id=?').run('round-a1','day-a');
  addEntry(db,{id:'entry-round-a'});
  const rounds=db.prepare('SELECT yesni_number FROM yesnis WHERE farm_id=? ORDER BY yesni_number').all('farm-a');
  assert.deepEqual(rounds.map(row=>row.yesni_number),[1,2]);
  const date=db.prepare(`SELECT d.collection_date,d.unassigned_weight_grams+COALESCE(SUM(e.weight_grams),0) total,SUM(e.earnings_paise) earnings
    FROM collection_days d LEFT JOIN collection_entries e ON e.farm_id=d.farm_id AND e.collection_day_id=d.id
    WHERE d.farm_id=? AND d.yesni_id=? GROUP BY d.id`).get('farm-a','round-a1');
  assert.equal(date.total,30000);assert.equal(date.earnings,25000);
  assert.throws(()=>db.prepare('UPDATE collection_days SET yesni_id=? WHERE farm_id=? AND id=?').run('round-b1','farm-a','day-a'));
  db.close();
});

test('workspace migration preserves farm ownership and secures membership with hashed join codes',()=>{
  assert.match(workspaceMigration,/alter table public\.farms add column if not exists workspace_id/);
  assert.match(workspaceMigration,/update public\.farms f set workspace_id=/);
  assert.match(workspaceMigration,/join_code_hash text not null unique/);
  assert.match(workspaceMigration,/encode\(digest\(upper\(trim\(joining_code\)\),'sha256'\),'hex'\)/);
  assert.match(workspaceMigration,/create or replace function public\.join_workspace[\s\S]*?auth\.uid\(\) is null[\s\S]*?workspace_members/);
  assert.match(workspaceMigration,/create policy farms_workspace_access[\s\S]*?is_workspace_member\(workspace_id\)/);
  assert.match(workspaceMigration,/create policy yesnis_member_access[\s\S]*?is_farm_member\(farm_id\)/);
});

test('workspace migration publishes remote Yesni and farm records for Realtime',()=>{
  assert.match(workspaceMigration,/foreach table_name in array array\[[\s\S]*?'yesnis'[\s\S]*?'collection_days'[\s\S]*?'payments'[\s\S]*?supabase_realtime/);
  assert.match(workspaceMigration,/exception when duplicate_object then null/);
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
