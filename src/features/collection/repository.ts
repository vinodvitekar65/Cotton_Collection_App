import * as Crypto from 'expo-crypto';
import { getDatabase } from '@/src/db/database';
import { isIsoDate } from '@/src/domain/dates';
import { calculateEarningsPaise, resolveRatePerKgPaise } from '@/src/domain/collection';
import type { CollectionDay, CollectionDaySummary, CollectionEntry, CollectionWorker, SaveCollectionDay } from './types';

async function enqueue(entityType: string, entityId: string, farmId: string, operation: 'upsert' | 'delete', payload: unknown) {
  const db = await getDatabase();
  await db.runAsync(`INSERT INTO sync_metadata (id, entity_type, entity_id, farm_id, operation, payload_json)
    VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(entity_type, entity_id, operation) DO UPDATE SET
    farm_id = excluded.farm_id, payload_json = excluded.payload_json, status = 'pending', updated_at = datetime('now')`,
    Crypto.randomUUID(), entityType, entityId, farmId, operation, JSON.stringify(payload));
}

export async function listCollectionWorkers(farmId: string) {
  const db = await getDatabase();
  return db.getAllAsync<CollectionWorker>(`SELECT l.id, l.full_name, fl.rate_override_paise
    FROM farm_labourers fl JOIN labourers l ON l.id = fl.labourer_id
    WHERE fl.farm_id = ? AND fl.is_active = 1 AND l.is_active = 1 ORDER BY l.full_name COLLATE NOCASE`, farmId);
}

export async function getCollectionForDate(farmId: string, date: string): Promise<CollectionDay | null> {
  const db = await getDatabase();
  const day = await db.getFirstAsync<Omit<CollectionDay, 'entries'>>(`SELECT d.id, d.farm_id, d.season_id, d.yesni_id, d.collection_date,
    d.unassigned_weight_grams, d.notes, r.rate_per_kg_paise AS daily_rate_paise
    FROM collection_days d LEFT JOIN farm_daily_rates r ON r.farm_id = d.farm_id AND r.rate_date = d.collection_date
    WHERE d.farm_id = ? AND d.collection_date = ?`, farmId, date);
  if (!day) return null;
  const entries = await db.getAllAsync<CollectionEntry>(`SELECT e.id, e.farm_id, e.collection_day_id, e.season_id, e.labourer_id,
    l.full_name AS labourer_name, e.weight_grams, e.rate_per_kg_paise, e.earnings_paise, e.notes
    FROM collection_entries e JOIN labourers l ON l.id = e.labourer_id
    WHERE e.farm_id = ? AND e.collection_day_id = ? ORDER BY l.full_name COLLATE NOCASE`, farmId, day.id);
  return { ...day, entries };
}

export async function listCollectionDays(farmId: string, limit?: number) {
  const db = await getDatabase();
  const query = `SELECT d.id, d.collection_date, d.unassigned_weight_grams,
    d.unassigned_weight_grams + COALESCE(SUM(e.weight_grams), 0) AS total_weight_grams,
    COUNT(e.id) AS entry_count, COALESCE(SUM(e.earnings_paise), 0) AS total_earnings_paise
    FROM collection_days d LEFT JOIN collection_entries e ON e.farm_id = d.farm_id AND e.collection_day_id = d.id
    WHERE d.farm_id = ? GROUP BY d.id ORDER BY d.collection_date DESC`;
  return limit == null
    ? db.getAllAsync<CollectionDaySummary>(query, farmId)
    : db.getAllAsync<CollectionDaySummary>(`${query} LIMIT ?`, farmId, limit);
}

export async function listRecentCollectionDays(farmId: string, limit = 12) {
  return listCollectionDays(farmId, limit);
}

export async function listYesnis(farmId:string){
  const db=await getDatabase();
  return db.getAllAsync<{id:string;farm_id:string;season_id:string|null;yesni_number:number;name:string;start_date:string;end_date:string|null;total_weight_grams:number;total_earnings_paise:number;day_count:number}>(
    `SELECT y.*,COALESCE(SUM(d.unassigned_weight_grams),0)+COALESCE(SUM(x.assigned_grams),0) total_weight_grams,
      COALESCE(SUM(x.earnings),0) total_earnings_paise,COUNT(DISTINCT d.id) day_count FROM yesnis y
      LEFT JOIN collection_days d ON d.farm_id=y.farm_id AND d.yesni_id=y.id
      LEFT JOIN (SELECT farm_id,collection_day_id,SUM(weight_grams) assigned_grams,SUM(earnings_paise) earnings FROM collection_entries GROUP BY farm_id,collection_day_id) x
        ON x.farm_id=d.farm_id AND x.collection_day_id=d.id
      WHERE y.farm_id=? GROUP BY y.id ORDER BY y.yesni_number DESC`,farmId);
}

export async function createYesni(farmId:string,startDate:string,name?:string){
  if(!isIsoDate(startDate))throw new Error('Enter a valid Yesni start date');
  const db=await getDatabase();const id=Crypto.randomUUID();
  await db.withTransactionAsync(async()=>{
    const row=await db.getFirstAsync<{next:number}>('SELECT COALESCE(MAX(yesni_number),0)+1 next FROM yesnis WHERE farm_id=?',farmId);
    const number=row?.next??1;const label=name?.trim()||`Yesni ${number}`;
    await db.runAsync('INSERT INTO yesnis(id,farm_id,yesni_number,name,start_date) VALUES(?,?,?,?,?)',id,farmId,number,label,startDate);
    await enqueue('yesnis',id,farmId,'upsert',{id,farm_id:farmId,yesni_number:number,name:label,start_date:startDate,end_date:null});
  });return id;
}

export async function findYesniForDate(farmId:string,date:string){
  const db=await getDatabase();return db.getFirstAsync<{id:string;name:string;yesni_number:number}>('SELECT id,name,yesni_number FROM yesnis WHERE farm_id=? AND start_date<=? AND (end_date IS NULL OR end_date>=?) ORDER BY yesni_number DESC LIMIT 1',farmId,date,date);
}

export async function getYesniReport(farmId:string,yesniId:string){
  const db=await getDatabase();
  const yesni=await db.getFirstAsync<{id:string;farm_id:string;name:string;yesni_number:number;start_date:string;end_date:string|null}>('SELECT id,farm_id,name,yesni_number,start_date,end_date FROM yesnis WHERE farm_id=? AND id=?',farmId,yesniId);
  if(!yesni)return null;
  const days=await db.getAllAsync<{collection_date:string;unassigned_weight_grams:number;assigned_weight_grams:number;total_weight_grams:number;earnings_paise:number}>(`SELECT d.collection_date,d.unassigned_weight_grams,COALESCE(SUM(e.weight_grams),0) assigned_weight_grams,d.unassigned_weight_grams+COALESCE(SUM(e.weight_grams),0) total_weight_grams,COALESCE(SUM(e.earnings_paise),0) earnings_paise FROM collection_days d LEFT JOIN collection_entries e ON e.farm_id=d.farm_id AND e.collection_day_id=d.id WHERE d.farm_id=? AND d.yesni_id=? GROUP BY d.id ORDER BY d.collection_date`,farmId,yesniId);
  const labourers=await db.getAllAsync<{labourer_id:string;labourer_name:string;weight_grams:number;earnings_paise:number}>(`SELECT e.labourer_id,l.full_name labourer_name,SUM(e.weight_grams) weight_grams,SUM(e.earnings_paise) earnings_paise FROM collection_entries e JOIN collection_days d ON d.farm_id=e.farm_id AND d.id=e.collection_day_id JOIN labourers l ON l.id=e.labourer_id WHERE e.farm_id=? AND d.yesni_id=? GROUP BY e.labourer_id,l.full_name ORDER BY l.full_name`,farmId,yesniId);
  const totals=days.reduce((a,d)=>({weight_grams:a.weight_grams+d.total_weight_grams,earnings_paise:a.earnings_paise+d.earnings_paise}),{weight_grams:0,earnings_paise:0});
  return {yesni,days,labourers,totals};
}

export async function saveCollectionDay(farmId: string, input: SaveCollectionDay) {
  if (!isIsoDate(input.collectionDate)) throw new Error('Enter a valid collection date');
  if (!Number.isSafeInteger(input.unassignedWeightGrams) || input.unassignedWeightGrams < 0) throw new Error('Unassigned weight must be a non-negative value in grams');
  if (input.dailyRatePaise != null && (!Number.isSafeInteger(input.dailyRatePaise) || input.dailyRatePaise < 0)) throw new Error('Daily rate must be a non-negative amount in paise');
  const seen = new Set<string>();
  for (const entry of input.entries) {
    if (!Number.isSafeInteger(entry.weightGrams) || entry.weightGrams <= 0) throw new Error('Each assigned weight must be greater than zero');
    if (seen.has(entry.labourerId)) throw new Error('A labourer can only have one entry per day');
    seen.add(entry.labourerId);
  }
  if (input.unassignedWeightGrams === 0 && input.entries.length === 0) throw new Error('Enter assigned or unassigned cotton before saving');

  const db = await getDatabase();
  let dayId = '';
  await db.withTransactionAsync(async () => {
    const season = await db.getFirstAsync<{ id: string }>(`SELECT id FROM seasons WHERE farm_id = ? AND start_date <= ? AND end_date >= ? ORDER BY is_active DESC LIMIT 2`, farmId, input.collectionDate, input.collectionDate);
    if (!season) throw new Error('No cotton season covers this collection date');
    const secondSeason = await db.getFirstAsync<{ id: string }>(`SELECT id FROM seasons WHERE farm_id = ? AND start_date <= ? AND end_date >= ? AND id <> ? LIMIT 1`, farmId, input.collectionDate, input.collectionDate, season.id);
    if (secondSeason) throw new Error('More than one cotton season covers this date');
    const yesni=input.yesniId?await db.getFirstAsync<{id:string}>('SELECT id FROM yesnis WHERE farm_id=? AND id=? AND start_date<=? AND (end_date IS NULL OR end_date>=?)',farmId,input.yesniId,input.collectionDate,input.collectionDate):await db.getFirstAsync<{id:string}>('SELECT id FROM yesnis WHERE farm_id=? AND start_date<=? AND (end_date IS NULL OR end_date>=?) ORDER BY yesni_number DESC LIMIT 1',farmId,input.collectionDate,input.collectionDate);
    if(!yesni)throw new Error('Create a Yesni for this collection date before recording cotton');
    const existingDay = await db.getFirstAsync<{ id: string }>('SELECT id FROM collection_days WHERE farm_id = ? AND collection_date = ?', farmId, input.collectionDate);
    dayId = existingDay?.id ?? Crypto.randomUUID();
    await db.runAsync(`INSERT INTO collection_days (id, farm_id, season_id, yesni_id, collection_date, unassigned_weight_grams, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(farm_id, collection_date) DO UPDATE SET season_id = excluded.season_id, yesni_id=excluded.yesni_id,
      unassigned_weight_grams = excluded.unassigned_weight_grams, notes = excluded.notes, updated_at = datetime('now')`,
      dayId, farmId, season.id, yesni.id, input.collectionDate, input.unassignedWeightGrams, input.notes?.trim() || null);
    await enqueue('collection_days', dayId, farmId, 'upsert', { id: dayId, farm_id: farmId, season_id: season.id, yesni_id:yesni.id, collection_date: input.collectionDate, unassigned_weight_grams: input.unassignedWeightGrams, notes: input.notes?.trim() || null });

    const currentRate = await db.getFirstAsync<{ default_rate_per_kg_paise: number }>('SELECT default_rate_per_kg_paise FROM farms WHERE id = ? AND is_archived = 0', farmId);
    if (!currentRate) throw new Error('Farm is unavailable');
    if (input.dailyRatePaise == null) {
      const oldRate = await db.getFirstAsync<{ id: string }>('SELECT id FROM farm_daily_rates WHERE farm_id = ? AND rate_date = ?', farmId, input.collectionDate);
      if (oldRate) {
        await db.runAsync('DELETE FROM farm_daily_rates WHERE id = ?', oldRate.id);
        await enqueue('farm_daily_rates', oldRate.id, farmId, 'delete', { id: oldRate.id });
      }
    } else {
      const oldRate = await db.getFirstAsync<{ id: string }>('SELECT id FROM farm_daily_rates WHERE farm_id = ? AND rate_date = ?', farmId, input.collectionDate);
      const rateId = oldRate?.id ?? Crypto.randomUUID();
      await db.runAsync(`INSERT INTO farm_daily_rates (id, farm_id, rate_date, rate_per_kg_paise) VALUES (?, ?, ?, ?)
        ON CONFLICT(farm_id, rate_date) DO UPDATE SET rate_per_kg_paise = excluded.rate_per_kg_paise, updated_at = datetime('now')`, rateId, farmId, input.collectionDate, input.dailyRatePaise);
      await enqueue('farm_daily_rates', rateId, farmId, 'upsert', { id: rateId, farm_id: farmId, rate_date: input.collectionDate, rate_per_kg_paise: input.dailyRatePaise });
    }

    for (const entry of input.entries) {
      const assignment = await db.getFirstAsync<{ rate_override_paise: number | null }>('SELECT rate_override_paise FROM farm_labourers WHERE farm_id = ? AND labourer_id = ?', farmId, entry.labourerId);
      if (!assignment) throw new Error('Labourer is not assigned to this farm');
      const existingEntry = await db.getFirstAsync<{ id: string; rate_per_kg_paise: number }>('SELECT id, rate_per_kg_paise FROM collection_entries WHERE farm_id = ? AND collection_day_id = ? AND labourer_id = ?', farmId, dayId, entry.labourerId);
      const rate = existingEntry?.rate_per_kg_paise ?? resolveRatePerKgPaise(assignment.rate_override_paise, input.dailyRatePaise, currentRate.default_rate_per_kg_paise);
      const earnings = calculateEarningsPaise(entry.weightGrams, rate);
      const entryId = existingEntry?.id ?? Crypto.randomUUID();
      if (existingEntry) {
        await db.runAsync('UPDATE collection_entries SET season_id = ?, weight_grams = ?, earnings_paise = ?, notes = ?, updated_at = datetime(\'now\') WHERE farm_id = ? AND id = ?', season.id, entry.weightGrams, earnings, entry.notes?.trim() || null, farmId, entryId);
      } else {
        await db.runAsync(`INSERT INTO collection_entries (id, farm_id, collection_day_id, season_id, labourer_id, weight_grams, rate_per_kg_paise, earnings_paise, notes)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, entryId, farmId, dayId, season.id, entry.labourerId, entry.weightGrams, rate, earnings, entry.notes?.trim() || null);
      }
      await enqueue('collection_entries', entryId, farmId, 'upsert', { id: entryId, farm_id: farmId, collection_day_id: dayId, season_id: season.id, labourer_id: entry.labourerId, weight_grams: entry.weightGrams, rate_per_kg_paise: rate, earnings_paise: earnings, notes: entry.notes?.trim() || null });
    }
  });
  return dayId;
}

export async function deleteCollectionEntry(farmId: string, entryId: string) {
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    const entry = await db.getFirstAsync<{ id: string }>('SELECT id FROM collection_entries WHERE farm_id = ? AND id = ?', farmId, entryId);
    if (!entry) return;
    const allocations = await db.getFirstAsync<{ count: number }>('SELECT COUNT(*) AS count FROM payment_allocations WHERE farm_id = ? AND collection_entry_id = ?', farmId, entryId);
    if ((allocations?.count ?? 0) > 0) throw new Error('This entry has payment history. Reverse its allocation before deleting it.');
    await db.runAsync('DELETE FROM collection_entries WHERE farm_id = ? AND id = ?', farmId, entryId);
    await enqueue('collection_entries', entryId, farmId, 'delete', { id: entryId });
  });
}
