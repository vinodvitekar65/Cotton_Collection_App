import { getDatabase } from '@/src/db/database';

export type FarmDashboard = {
  todayWeightGrams: number; totalWeightGrams: number; activeToday: number; registeredLabourers: number;
  totalEarningsPaise: number; totalPaidPaise: number; pendingPaise: number; averageDailyGrams: number;
};
export type TimePoint = { label: string; weight_grams: number };
export type TopLabourer = { labourer_id: string; full_name: string; weight_grams: number; earnings_paise: number };
export type RecentDay = { id: string; collection_date: string; total_weight_grams: number; entry_count: number };
export type PeriodFinancials = { earningsPaise:number; paidPaise:number; pendingPaise:number };

export async function getFarmDashboard(farmId: string): Promise<FarmDashboard> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<FarmDashboard>(`SELECT
    COALESCE((SELECT SUM(d.unassigned_weight_grams) FROM collection_days d WHERE d.farm_id=? AND d.collection_date=date('now','localtime')),0) + COALESCE((SELECT SUM(e.weight_grams) FROM collection_entries e JOIN collection_days d ON d.farm_id=e.farm_id AND d.id=e.collection_day_id WHERE e.farm_id=? AND d.collection_date=date('now','localtime')),0) AS todayWeightGrams,
    COALESCE((SELECT SUM(d.unassigned_weight_grams) FROM collection_days d WHERE d.farm_id=?),0) + COALESCE((SELECT SUM(e.weight_grams) FROM collection_entries e WHERE e.farm_id=?),0) AS totalWeightGrams,
    (SELECT COUNT(DISTINCT e.labourer_id) FROM collection_entries e JOIN collection_days d ON d.farm_id=e.farm_id AND d.id=e.collection_day_id WHERE e.farm_id=? AND d.collection_date=date('now','localtime')) AS activeToday,
    (SELECT COUNT(*) FROM farm_labourers fl JOIN labourers l ON l.id=fl.labourer_id WHERE fl.farm_id=? AND l.is_active=1) AS registeredLabourers,
    (SELECT COALESCE(SUM(earnings_paise),0) FROM collection_entries WHERE farm_id=?) AS totalEarningsPaise,
    (SELECT COALESCE(SUM(CASE WHEN p.reverses_payment_id IS NULL THEN a.amount_paise ELSE -a.amount_paise END),0) FROM payment_allocations a JOIN payments p ON p.farm_id=a.farm_id AND p.id=a.payment_id WHERE a.farm_id=?) AS totalPaidPaise,
    (SELECT COUNT(DISTINCT collection_date) FROM collection_days WHERE farm_id=? AND (unassigned_weight_grams > 0 OR EXISTS(SELECT 1 FROM collection_entries e WHERE e.farm_id=collection_days.farm_id AND e.collection_day_id=collection_days.id))) AS collectionDays` , farmId,farmId,farmId,farmId,farmId,farmId,farmId,farmId,farmId);
  const row2 = row as (FarmDashboard & { collectionDays: number }) | null;
  if (!row2) return { todayWeightGrams: 0,totalWeightGrams: 0,activeToday: 0,registeredLabourers: 0,totalEarningsPaise: 0,totalPaidPaise: 0,pendingPaise: 0,averageDailyGrams: 0 };
  return { ...row2, pendingPaise: Math.max(0,row2.totalEarningsPaise-row2.totalPaidPaise), averageDailyGrams: row2.collectionDays ? Math.round(row2.totalWeightGrams/row2.collectionDays) : 0 };
}

export async function getDailySeries(farmId: string, fromDate: string, toDate: string) {
  const db = await getDatabase();
  return db.getAllAsync<TimePoint>(`SELECT d.collection_date AS label, d.unassigned_weight_grams + COALESCE(SUM(e.weight_grams),0) AS weight_grams
    FROM collection_days d LEFT JOIN collection_entries e ON e.farm_id=d.farm_id AND e.collection_day_id=d.id
    WHERE d.farm_id=? AND d.collection_date BETWEEN ? AND ? GROUP BY d.id ORDER BY d.collection_date`, farmId, fromDate, toDate);
}

export async function getPeriodFinancials(farmId:string,fromDate:string,toDate:string):Promise<PeriodFinancials>{
  const db=await getDatabase();
  const row=await db.getFirstAsync<PeriodFinancials>(`SELECT COALESCE(SUM(e.earnings_paise),0) AS earningsPaise,
    COALESCE(SUM((SELECT SUM(CASE WHEN p.reverses_payment_id IS NULL THEN a.amount_paise ELSE -a.amount_paise END) FROM payment_allocations a JOIN payments p ON p.farm_id=a.farm_id AND p.id=a.payment_id WHERE a.farm_id=e.farm_id AND a.collection_entry_id=e.id)),0) AS paidPaise
    FROM collection_entries e JOIN collection_days d ON d.farm_id=e.farm_id AND d.id=e.collection_day_id WHERE e.farm_id=? AND d.collection_date BETWEEN ? AND ?`,farmId,fromDate,toDate);
  const earningsPaise=row?.earningsPaise??0;const paidPaise=row?.paidPaise??0;
  return {earningsPaise,paidPaise,pendingPaise:Math.max(0,earningsPaise-paidPaise)};
}

export async function getMonthlySeries(farmId: string, months = 6) {
  const db = await getDatabase();
  return db.getAllAsync<TimePoint>(`SELECT label,SUM(weight_grams) AS weight_grams FROM (
    SELECT substr(collection_date,1,7) AS label,unassigned_weight_grams AS weight_grams FROM collection_days WHERE farm_id=? AND collection_date >= date('now','localtime',?)
    UNION ALL SELECT substr(d.collection_date,1,7),e.weight_grams FROM collection_entries e JOIN collection_days d ON d.farm_id=e.farm_id AND d.id=e.collection_day_id
    WHERE e.farm_id=? AND d.collection_date >= date('now','localtime',?)) GROUP BY label ORDER BY label`, farmId, `-${Math.max(1,months)} months`, farmId, `-${Math.max(1,months)} months`);
}

export async function getTopLabourers(farmId: string, limit = 5, fromDate?:string, toDate?:string) {
  const db = await getDatabase();
  if(fromDate&&toDate)return db.getAllAsync<TopLabourer>(`SELECT l.id AS labourer_id,l.full_name,SUM(e.weight_grams) AS weight_grams,SUM(e.earnings_paise) AS earnings_paise
    FROM collection_entries e JOIN collection_days d ON d.farm_id=e.farm_id AND d.id=e.collection_day_id JOIN labourers l ON l.id=e.labourer_id
    WHERE e.farm_id=? AND d.collection_date BETWEEN ? AND ? GROUP BY l.id ORDER BY weight_grams DESC LIMIT ?`,farmId,fromDate,toDate,limit);
  return db.getAllAsync<TopLabourer>(`SELECT l.id AS labourer_id,l.full_name,SUM(e.weight_grams) AS weight_grams,SUM(e.earnings_paise) AS earnings_paise
    FROM collection_entries e JOIN labourers l ON l.id=e.labourer_id WHERE e.farm_id=? GROUP BY l.id ORDER BY weight_grams DESC LIMIT ?`,farmId,limit);
}

export async function getRecentDays(farmId: string, limit = 5) {
  const db = await getDatabase();
  return db.getAllAsync<RecentDay>(`SELECT d.id,d.collection_date,d.unassigned_weight_grams+COALESCE(SUM(e.weight_grams),0) AS total_weight_grams,COUNT(e.id) AS entry_count
    FROM collection_days d LEFT JOIN collection_entries e ON e.farm_id=d.farm_id AND e.collection_day_id=d.id WHERE d.farm_id=?
    GROUP BY d.id ORDER BY d.collection_date DESC LIMIT ?`,farmId,limit);
}

const inClause=(ids:string[])=>ids.map(()=>'?').join(',');
export async function getAllFarmsDashboard(farmIds:string[]):Promise<FarmDashboard>{
  if(!farmIds.length)return {todayWeightGrams:0,totalWeightGrams:0,activeToday:0,registeredLabourers:0,totalEarningsPaise:0,totalPaidPaise:0,pendingPaise:0,averageDailyGrams:0};
  const db=await getDatabase();const clause=inClause(farmIds);
  const row=await db.getFirstAsync<FarmDashboard & {collectionDays:number}>(`SELECT
    COALESCE((SELECT SUM(unassigned_weight_grams) FROM collection_days WHERE farm_id IN (${clause}) AND collection_date=date('now','localtime')),0)+COALESCE((SELECT SUM(e.weight_grams) FROM collection_entries e JOIN collection_days d ON d.farm_id=e.farm_id AND d.id=e.collection_day_id WHERE e.farm_id IN (${clause}) AND d.collection_date=date('now','localtime')),0) AS todayWeightGrams,
    COALESCE((SELECT SUM(unassigned_weight_grams) FROM collection_days WHERE farm_id IN (${clause})),0)+COALESCE((SELECT SUM(weight_grams) FROM collection_entries WHERE farm_id IN (${clause})),0) AS totalWeightGrams,
    (SELECT COUNT(DISTINCT e.labourer_id) FROM collection_entries e JOIN collection_days d ON d.farm_id=e.farm_id AND d.id=e.collection_day_id WHERE e.farm_id IN (${clause}) AND d.collection_date=date('now','localtime')) AS activeToday,
    (SELECT COUNT(DISTINCT fl.labourer_id) FROM farm_labourers fl JOIN labourers l ON l.id=fl.labourer_id WHERE fl.farm_id IN (${clause}) AND l.is_active=1) AS registeredLabourers,
    (SELECT COALESCE(SUM(earnings_paise),0) FROM collection_entries WHERE farm_id IN (${clause})) AS totalEarningsPaise,
    (SELECT COALESCE(SUM(CASE WHEN p.reverses_payment_id IS NULL THEN a.amount_paise ELSE -a.amount_paise END),0) FROM payment_allocations a JOIN payments p ON p.farm_id=a.farm_id AND p.id=a.payment_id WHERE a.farm_id IN (${clause})) AS totalPaidPaise,
    (SELECT COUNT(*) FROM collection_days WHERE farm_id IN (${clause}) AND (unassigned_weight_grams>0 OR EXISTS(SELECT 1 FROM collection_entries e WHERE e.farm_id=collection_days.farm_id AND e.collection_day_id=collection_days.id))) AS collectionDays`,...Array.from({length:9},()=>farmIds).flat());
  const value=row??{todayWeightGrams:0,totalWeightGrams:0,activeToday:0,registeredLabourers:0,totalEarningsPaise:0,totalPaidPaise:0,collectionDays:0};
  return {...value,pendingPaise:Math.max(0,value.totalEarningsPaise-value.totalPaidPaise),averageDailyGrams:value.collectionDays?Math.round(value.totalWeightGrams/value.collectionDays):0};
}
export async function getAllFarmsDailySeries(farmIds:string[],fromDate:string,toDate:string){
  if(!farmIds.length)return [];
  const db=await getDatabase();const clause=inClause(farmIds);
  return db.getAllAsync<TimePoint>(`SELECT label,SUM(weight_grams) AS weight_grams FROM (
    SELECT collection_date AS label,unassigned_weight_grams AS weight_grams FROM collection_days WHERE farm_id IN (${clause}) AND collection_date BETWEEN ? AND ?
    UNION ALL SELECT d.collection_date,e.weight_grams FROM collection_entries e JOIN collection_days d ON d.farm_id=e.farm_id AND d.id=e.collection_day_id WHERE e.farm_id IN (${clause}) AND d.collection_date BETWEEN ? AND ?
    ) GROUP BY label ORDER BY label`,...farmIds,fromDate,toDate,...farmIds,fromDate,toDate);
}
export async function getAllFarmsMonthlySeries(farmIds:string[],months=6){
  if(!farmIds.length)return [];
  const db=await getDatabase();const clause=inClause(farmIds);const modifier=`-${Math.max(1,months)} months`;
  return db.getAllAsync<TimePoint>(`SELECT label,SUM(weight_grams) AS weight_grams FROM (
    SELECT substr(collection_date,1,7) AS label,unassigned_weight_grams AS weight_grams FROM collection_days WHERE farm_id IN (${clause}) AND collection_date>=date('now','localtime',?)
    UNION ALL SELECT substr(d.collection_date,1,7),e.weight_grams FROM collection_entries e JOIN collection_days d ON d.farm_id=e.farm_id AND d.id=e.collection_day_id WHERE e.farm_id IN (${clause}) AND d.collection_date>=date('now','localtime',?)) GROUP BY label ORDER BY label`,...farmIds,modifier,...farmIds,modifier);
}
export async function getAllFarmsTopLabourers(farmIds:string[],limit=5){
  if(!farmIds.length)return [];
  const db=await getDatabase();const clause=inClause(farmIds);
  return db.getAllAsync<TopLabourer>(`SELECT l.id AS labourer_id,l.full_name,SUM(e.weight_grams) AS weight_grams,SUM(e.earnings_paise) AS earnings_paise FROM collection_entries e JOIN labourers l ON l.id=e.labourer_id WHERE e.farm_id IN (${clause}) GROUP BY l.id ORDER BY weight_grams DESC LIMIT ?`,...farmIds,limit);
}
export async function getAllFarmsRecentDays(farmIds:string[],limit=5){
  if(!farmIds.length)return [];
  const db=await getDatabase();const clause=inClause(farmIds);
  return db.getAllAsync<RecentDay>(`SELECT MIN(id) AS id,collection_date,SUM(weight_grams) AS total_weight_grams,SUM(entry_count) AS entry_count FROM (
    SELECT d.id,d.collection_date,d.unassigned_weight_grams AS weight_grams,0 AS entry_count FROM collection_days d WHERE d.farm_id IN (${clause})
    UNION ALL SELECT d.id,d.collection_date,e.weight_grams,1 FROM collection_entries e JOIN collection_days d ON d.farm_id=e.farm_id AND d.id=e.collection_day_id WHERE e.farm_id IN (${clause})) GROUP BY collection_date ORDER BY collection_date DESC LIMIT ?`,...farmIds,...farmIds,limit);
}
