import { getDatabase } from '@/src/db/database';

export type ReportKind='daily'|'weekly'|'monthly'|'farm'|'labourer'|'payment'|'pending'|'seasonal';
export type CollectionReportRow={date:string;season:string|null;labourer:string;weight_grams:number;rate_per_kg_paise:number;earnings_paise:number;paid_paise:number;pending_paise:number;notes:string|null};
export type PaymentReportRow={date:string;labourer:string;amount_paise:number;method:string;reference:string|null;reverses:string|null;notes:string|null};

export async function getCollectionReport(farmId:string,from:string,to:string,kind:ReportKind){
  const db=await getDatabase();
  return db.getAllAsync<CollectionReportRow>(`SELECT d.collection_date AS date,s.name AS season,l.full_name AS labourer,e.weight_grams,e.rate_per_kg_paise,e.earnings_paise,
    COALESCE((SELECT SUM(CASE WHEN p.reverses_payment_id IS NULL THEN a.amount_paise ELSE -a.amount_paise END) FROM payment_allocations a JOIN payments p ON p.farm_id=a.farm_id AND p.id=a.payment_id WHERE a.farm_id=e.farm_id AND a.collection_entry_id=e.id),0) AS paid_paise,
    max(0,e.earnings_paise-COALESCE((SELECT SUM(CASE WHEN p.reverses_payment_id IS NULL THEN a.amount_paise ELSE -a.amount_paise END) FROM payment_allocations a JOIN payments p ON p.farm_id=a.farm_id AND p.id=a.payment_id WHERE a.farm_id=e.farm_id AND a.collection_entry_id=e.id),0)) AS pending_paise,e.notes
    FROM collection_entries e JOIN collection_days d ON d.farm_id=e.farm_id AND d.id=e.collection_day_id LEFT JOIN seasons s ON s.farm_id=e.farm_id AND s.id=e.season_id JOIN labourers l ON l.id=e.labourer_id
    WHERE e.farm_id=? AND d.collection_date BETWEEN ? AND ?
    UNION ALL SELECT d.collection_date,s.name,'Unassigned cotton',d.unassigned_weight_grams,0,0,0,0,d.notes FROM collection_days d LEFT JOIN seasons s ON s.farm_id=d.farm_id AND s.id=d.season_id
    WHERE d.farm_id=? AND d.collection_date BETWEEN ? AND ? AND d.unassigned_weight_grams>0 ORDER BY date,labourer`,farmId,from,to,farmId,from,to);
}

export async function getPaymentReport(farmId:string,from:string,to:string,pendingOnly=false){
  const db=await getDatabase();
  if(pendingOnly)return db.getAllAsync<{labourer:string;earnings_paise:number;paid_paise:number;pending_paise:number}>(`SELECT l.full_name AS labourer,COALESCE(SUM(e.earnings_paise),0) AS earnings_paise,
    COALESCE((SELECT SUM(CASE WHEN p.reverses_payment_id IS NULL THEN a.amount_paise ELSE -a.amount_paise END) FROM payment_allocations a JOIN payments p ON p.farm_id=a.farm_id AND p.id=a.payment_id WHERE a.farm_id=fl.farm_id AND a.labourer_id=fl.labourer_id),0) AS paid_paise,
    max(0,COALESCE(SUM(e.earnings_paise),0)-COALESCE((SELECT SUM(CASE WHEN p.reverses_payment_id IS NULL THEN a.amount_paise ELSE -a.amount_paise END) FROM payment_allocations a JOIN payments p ON p.farm_id=a.farm_id AND p.id=a.payment_id WHERE a.farm_id=fl.farm_id AND a.labourer_id=fl.labourer_id),0)) AS pending_paise
    FROM farm_labourers fl JOIN labourers l ON l.id=fl.labourer_id LEFT JOIN collection_entries e ON e.farm_id=fl.farm_id AND e.labourer_id=fl.labourer_id WHERE fl.farm_id=? GROUP BY fl.labourer_id HAVING pending_paise>0 ORDER BY pending_paise DESC`,farmId);
  return db.getAllAsync<PaymentReportRow>(`SELECT p.payment_date AS date,l.full_name AS labourer,p.amount_paise,p.method,p.transaction_reference AS reference,
    reversal.payment_date AS reverses,p.notes FROM payments p JOIN labourers l ON l.id=p.labourer_id LEFT JOIN payments reversal ON reversal.farm_id=p.farm_id AND reversal.reverses_payment_id=p.id
    WHERE p.farm_id=? AND p.payment_date BETWEEN ? AND ? ORDER BY p.payment_date,p.created_at`,farmId,from,to);
}
