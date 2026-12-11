import * as Crypto from 'expo-crypto';
import { getDatabase } from '@/src/db/database';
import { isIsoDate, isValidDateRange } from '@/src/domain/dates';
import { rupeesToPaise } from '@/src/domain/collection';
import type { Farm, FarmInput, Season, SeasonInput, Labourer, LabourerInput } from './types';

export async function getLocalUserId() {
  const db = await getDatabase();
  const existing = await db.getFirstAsync<{ value: string }>("SELECT value FROM app_settings WHERE key = 'local_user_id'");
  if (existing) return existing.value;
  const userId = Crypto.randomUUID();
  await db.withTransactionAsync(async () => {
    await db.runAsync('INSERT OR IGNORE INTO users (id, display_name) VALUES (?, ?)', userId, 'Local user');
    await db.runAsync("INSERT OR IGNORE INTO app_settings (key, value) VALUES ('local_user_id', ?)", userId);
  });
  const actual = await db.getFirstAsync<{ value: string }>("SELECT value FROM app_settings WHERE key = 'local_user_id'");
  if (!actual) throw new Error('Could not initialize local profile');
  return actual.value;
}

async function queueSync(entityType: string, entityId: string, farmId: string | null, payload: unknown) {
  const db = await getDatabase();
  await db.runAsync(`INSERT INTO sync_metadata (id, entity_type, entity_id, farm_id, operation, payload_json)
    VALUES (?, ?, ?, ?, 'upsert', ?) ON CONFLICT(entity_type, entity_id, operation) DO UPDATE SET
    farm_id = excluded.farm_id, payload_json = excluded.payload_json, status = 'pending', updated_at = datetime('now')`,
    Crypto.randomUUID(), entityType, entityId, farmId, JSON.stringify(payload));
}

async function assignmentIdFor(farmId: string, labourerId: string) {
  const db = await getDatabase();
  const assignment = await db.getFirstAsync<{ id: string }>('SELECT id FROM farm_labourers WHERE farm_id = ? AND labourer_id = ?', farmId, labourerId);
  return assignment?.id ?? null;
}

export async function listFarms() {
  const db = await getDatabase();
  const userId = await getLocalUserId();
  return db.getAllAsync<Farm>('SELECT id, user_id, name, location, description, default_rate_per_kg_paise / 100.0 AS default_rate_per_kg, is_active, created_at FROM farms WHERE user_id = ? AND is_archived = 0 ORDER BY created_at', userId);
}

export async function createFarm(input: FarmInput) {
  const name = input.name.trim();
  if (!name) throw new Error('Farm name is required');
  const defaultRatePerKg = input.defaultRatePerKg ?? 0;
  const ratePaise = rupeesToPaise(defaultRatePerKg);
  const db = await getDatabase();
  const userId = await getLocalUserId();
  const id = Crypto.randomUUID();
  const farm = { id, user_id: userId, name, location: input.location?.trim() || null, description: input.description?.trim() || null, is_active: 1 };
  await db.withTransactionAsync(async () => {
    await db.runAsync(`INSERT INTO farms (id, user_id, name, location, description, default_rate_per_kg_paise)
      VALUES (?, ?, ?, ?, ?, ?)`, id, userId, name, farm.location, farm.description, ratePaise);
    await db.runAsync("INSERT INTO farm_memberships (id, farm_id, user_id, role) VALUES (?, ?, ?, 'owner')", Crypto.randomUUID(), id, userId);
    await queueSync('farms', id, id, { ...farm, default_rate_per_kg_paise: ratePaise });
  });
  return id;
}

export async function updateFarm(id: string, input: FarmInput) {
  const name = input.name.trim();
  if (!name) throw new Error('Farm name is required');
  const ratePaise = rupeesToPaise(input.defaultRatePerKg ?? 0);
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    await db.runAsync(`UPDATE farms SET name = ?, location = ?, description = ?, default_rate_per_kg_paise = ?, updated_at = datetime('now') WHERE id = ? AND is_archived = 0`,
      name, input.location?.trim() || null, input.description?.trim() || null, ratePaise, id);
    await queueSync('farms', id, id, { id, name, location: input.location?.trim() || null, description: input.description?.trim() || null, default_rate_per_kg_paise: ratePaise });
  });
}

export async function archiveFarm(id: string) {
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    await db.runAsync("UPDATE farms SET is_archived = 1, is_active = 0, updated_at = datetime('now') WHERE id = ?", id);
    await queueSync('farms', id, id, { id, archived_at: new Date().toISOString() });
    const setting = await db.getFirstAsync<{ value: string }>("SELECT value FROM app_settings WHERE key = 'active_farm_id'");
    if (setting?.value === id) await db.runAsync("DELETE FROM app_settings WHERE key = 'active_farm_id'");
  });
}

export async function setFarmActive(id: string, active: boolean) {
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    await db.runAsync('UPDATE farms SET is_active = ?, updated_at = datetime(\'now\') WHERE id = ? AND is_archived = 0', active ? 1 : 0, id);
    await queueSync('farms', id, id, { id, is_active: active });
    if (!active) {
      const selected = await db.getFirstAsync<{ value: string }>("SELECT value FROM app_settings WHERE key = 'active_farm_id'");
      if (selected?.value === id) await db.runAsync("DELETE FROM app_settings WHERE key = 'active_farm_id'");
    }
  });
}

export async function getActiveFarmId() {
  const db = await getDatabase();
  const setting = await db.getFirstAsync<{ value: string }>("SELECT value FROM app_settings WHERE key = 'active_farm_id'");
  const farms = await listFarms();
  if (setting && farms.some((farm) => farm.id === setting.value && farm.is_active === 1)) return setting.value;
  const firstActiveFarm = farms.find((farm) => farm.is_active === 1);
  if (!firstActiveFarm) return null;
  await setActiveFarmId(firstActiveFarm.id);
  return firstActiveFarm.id;
}

export async function setActiveFarmId(id: string) {
  const db = await getDatabase();
  const farm = await db.getFirstAsync<{ id: string }>('SELECT id FROM farms WHERE id = ? AND is_archived = 0 AND is_active = 1', id);
  if (!farm) throw new Error('Farm is unavailable');
  await db.runAsync(`INSERT INTO app_settings (key, value) VALUES ('active_farm_id', ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`, id);
}

export async function listSeasons(farmId: string) {
  const db = await getDatabase();
  return db.getAllAsync<Season>('SELECT id, farm_id, name, start_date, end_date, is_active FROM seasons WHERE farm_id = ? ORDER BY start_date DESC', farmId);
}

export async function createSeason(farmId: string, input: SeasonInput) {
  const name = input.name.trim();
  if (!name) throw new Error('Season name is required');
  if (!isValidDateRange(input.startDate, input.endDate)) throw new Error('Enter a valid season date range');
  const db = await getDatabase();
  const id = Crypto.randomUUID();
  await db.withTransactionAsync(async () => {
    const overlap = await db.getFirstAsync<{ id: string }>('SELECT id FROM seasons WHERE farm_id = ? AND start_date <= ? AND end_date >= ? LIMIT 1', farmId, input.endDate, input.startDate);
    if (overlap) throw new Error('Season dates overlap an existing season');
    await db.runAsync("INSERT INTO seasons (id, farm_id, name, start_date, end_date, updated_at) VALUES (?, ?, ?, ?, ?, datetime('now'))", id, farmId, name, input.startDate, input.endDate);
    await queueSync('seasons', id, farmId, { id, farm_id: farmId, name, start_date: input.startDate, end_date: input.endDate });
  });
  return id;
}

export async function setActiveSeason(farmId: string, id: string) {
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    const season = await db.getFirstAsync<Season>('SELECT id, farm_id, name, start_date, end_date, is_active FROM seasons WHERE farm_id = ? AND id = ?', farmId, id);
    if (!season) throw new Error('Season is unavailable');
    const activeSeasons = await db.getAllAsync<Season>('SELECT id, farm_id, name, start_date, end_date, is_active FROM seasons WHERE farm_id = ? AND is_active = 1', farmId);
    await db.runAsync("UPDATE seasons SET is_active = 0, updated_at = datetime('now') WHERE farm_id = ?", farmId);
    await db.runAsync("UPDATE seasons SET is_active = 1, updated_at = datetime('now') WHERE farm_id = ? AND id = ?", farmId, id);
    for (const oldSeason of activeSeasons) {
      if (oldSeason.id !== id) await queueSync('seasons', oldSeason.id, farmId, { id: oldSeason.id, farm_id: farmId, is_active: 0 });
    }
    await queueSync('seasons', id, farmId, { id, farm_id: farmId, is_active: 1 });
  });
}

export async function listLabourers(farmId: string) {
  const db = await getDatabase();
  return db.getAllAsync<Labourer>(`SELECT l.id, l.full_name, l.mobile_number, l.joining_date, l.photo_uri, l.notes, l.is_active,
    fl.is_active AS farm_active, fl.rate_override_paise
    FROM labourers l JOIN farm_labourers fl ON fl.labourer_id = l.id
    WHERE fl.farm_id = ? ORDER BY l.full_name COLLATE NOCASE`, farmId);
}

export async function getLabourerFarmLedger(farmId: string, labourerId: string) {
  const db = await getDatabase();
  const labourer = await db.getFirstAsync<{id:string;full_name:string;mobile_number:string|null;joining_date:string;notes:string|null}>(
    'SELECT id,full_name,mobile_number,joining_date,notes FROM labourers WHERE id=?', labourerId,
  );
  if (!labourer) return null;
  const days = await db.getAllAsync<{collection_date:string;weight_grams:number;rate_per_kg_paise:number;earnings_paise:number;paid_paise:number;pending_paise:number;payment_status:'unpaid'|'partial'|'paid'}>(
    `SELECT d.collection_date,e.weight_grams,e.rate_per_kg_paise,e.earnings_paise,
      COALESCE(a.paid_paise,0) paid_paise,MAX(0,e.earnings_paise-COALESCE(a.paid_paise,0)) pending_paise,
      CASE WHEN COALESCE(a.paid_paise,0)<=0 THEN 'unpaid' WHEN a.paid_paise>=e.earnings_paise THEN 'paid' ELSE 'partial' END payment_status
     FROM collection_entries e JOIN collection_days d ON d.farm_id=e.farm_id AND d.id=e.collection_day_id
     LEFT JOIN (SELECT a.farm_id,a.collection_entry_id,SUM(CASE WHEN p.reverses_payment_id IS NULL THEN a.amount_paise ELSE -a.amount_paise END) paid_paise
       FROM payment_allocations a JOIN payments p ON p.farm_id=a.farm_id AND p.id=a.payment_id
       GROUP BY a.farm_id,a.collection_entry_id) a ON a.farm_id=e.farm_id AND a.collection_entry_id=e.id
     WHERE e.farm_id=? AND e.labourer_id=? ORDER BY d.collection_date DESC`, farmId, labourerId,
  );
  const payments = await db.getAllAsync<{payment_date:string;amount_paise:number;method:string;transaction_reference:string|null;reverses_payment_id:string|null}>(
    'SELECT payment_date,amount_paise,method,transaction_reference,reverses_payment_id FROM payments WHERE farm_id=? AND labourer_id=? ORDER BY payment_date DESC,created_at DESC', farmId, labourerId,
  );
  const totals=days.reduce((sum,day)=>({weight_grams:sum.weight_grams+day.weight_grams,earnings_paise:sum.earnings_paise+day.earnings_paise,paid_paise:sum.paid_paise+day.paid_paise,pending_paise:sum.pending_paise+day.pending_paise}),{weight_grams:0,earnings_paise:0,paid_paise:0,pending_paise:0});
  return {labourer,days,payments,totals,workingDays:days.length,averageGramsPerDay:days.length?totals.weight_grams/days.length:0};
}

export async function listUnassignedLabourers(farmId: string) {
  const db = await getDatabase();
  return db.getAllAsync<Pick<Labourer, 'id' | 'full_name' | 'mobile_number'>>(`SELECT l.id, l.full_name, l.mobile_number FROM labourers l
    WHERE l.is_active = 1 AND NOT EXISTS (SELECT 1 FROM farm_labourers fl WHERE fl.farm_id = ? AND fl.labourer_id = l.id)
    ORDER BY l.full_name COLLATE NOCASE`, farmId);
}

export async function createLabourer(farmId: string, input: LabourerInput) {
  const fullName = input.fullName.trim();
  if (!fullName) throw new Error('Labourer name is required');
  if (!isIsoDate(input.joiningDate)) throw new Error('Enter a valid joining date');
  const db = await getDatabase();
  const userId = await getLocalUserId();
  const id = Crypto.randomUUID();
  const assignmentId = Crypto.randomUUID();
  const rateOverride = input.rateOverride == null ? null : rupeesToPaise(input.rateOverride);
  await db.withTransactionAsync(async () => {
    await db.runAsync(`INSERT INTO labourers (id, user_id, full_name, mobile_number, joining_date, photo_uri, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?)`, id, userId, fullName, input.mobileNumber?.trim() || null, input.joiningDate, input.photoUri || null, input.notes?.trim() || null);
    await db.runAsync(`INSERT INTO farm_labourers (id, farm_id, labourer_id, rate_override_paise, updated_at)
      VALUES (?, ?, ?, ?, datetime('now'))`, assignmentId, farmId, id, rateOverride);
    await queueSync('labourers', id, farmId, { id, user_id: userId, full_name: fullName, mobile_number: input.mobileNumber?.trim() || null, joining_date: input.joiningDate, notes: input.notes?.trim() || null });
    await queueSync('farm_labourers', assignmentId, farmId, { id: assignmentId, farm_id: farmId, labourer_id: id, rate_override_paise: rateOverride });
  });
  return id;
}

export async function assignLabourer(farmId: string, labourerId: string) {
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    const existingAssignmentId = await assignmentIdFor(farmId, labourerId);
    await db.runAsync(`INSERT INTO farm_labourers (id, farm_id, labourer_id, updated_at) VALUES (?, ?, ?, datetime('now')) ON CONFLICT(farm_id, labourer_id) DO UPDATE SET is_active = 1, updated_at = datetime('now')`, existingAssignmentId ?? Crypto.randomUUID(), farmId, labourerId);
    const savedAssignmentId = await assignmentIdFor(farmId, labourerId);
    if (!savedAssignmentId) throw new Error('Could not assign labourer to farm');
    await queueSync('farm_labourers', savedAssignmentId, farmId, { id: savedAssignmentId, farm_id: farmId, labourer_id: labourerId, is_active: 1 });
  });
}

export async function setLabourerFarmActive(farmId: string, labourerId: string, active: boolean) {
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    const assignmentId = await assignmentIdFor(farmId, labourerId);
    await db.runAsync("UPDATE farm_labourers SET is_active = ?, updated_at = datetime('now') WHERE farm_id = ? AND labourer_id = ?", active ? 1 : 0, farmId, labourerId);
    if (assignmentId) await queueSync('farm_labourers', assignmentId, farmId, { id: assignmentId, farm_id: farmId, labourer_id: labourerId, is_active: active ? 1 : 0 });
  });
}

export async function updateLabourerRateOverride(farmId: string, labourerId: string, rateOverride?: number) {
  const db = await getDatabase();
  const ratePaise = rateOverride == null ? null : rupeesToPaise(rateOverride);
  await db.withTransactionAsync(async () => {
    const assignmentId = await assignmentIdFor(farmId, labourerId);
    await db.runAsync("UPDATE farm_labourers SET rate_override_paise = ?, updated_at = datetime('now') WHERE farm_id = ? AND labourer_id = ?", ratePaise, farmId, labourerId);
    if (assignmentId) await queueSync('farm_labourers', assignmentId, farmId, { id: assignmentId, farm_id: farmId, labourer_id: labourerId, rate_override_paise: ratePaise });
  });
}

export async function updateLabourer(farmId: string, id: string, input: LabourerInput) {
  const fullName = input.fullName.trim();
  if (!fullName) throw new Error('Labourer name is required');
  if (!isIsoDate(input.joiningDate)) throw new Error('Enter a valid joining date');
  const ratePaise = input.rateOverride == null ? null : rupeesToPaise(input.rateOverride);
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    const assignmentId = await assignmentIdFor(farmId, id);
    await db.runAsync(`UPDATE labourers SET full_name = ?, mobile_number = ?, joining_date = ?, photo_uri = ?, notes = ?, updated_at = datetime('now') WHERE id = ?`,
      fullName, input.mobileNumber?.trim() || null, input.joiningDate, input.photoUri || null, input.notes?.trim() || null, id);
    await db.runAsync("UPDATE farm_labourers SET rate_override_paise = ?, updated_at = datetime('now') WHERE farm_id = ? AND labourer_id = ?", ratePaise, farmId, id);
    await queueSync('labourers', id, farmId, { id, full_name: fullName, mobile_number: input.mobileNumber?.trim() || null, joining_date: input.joiningDate, notes: input.notes?.trim() || null });
    if (assignmentId) await queueSync('farm_labourers', assignmentId, farmId, { id: assignmentId, farm_id: farmId, labourer_id: id, rate_override_paise: ratePaise });
  });
}
