export type CollectionWorker = {
  id: string;
  full_name: string;
  rate_override_paise: number | null;
};

export type CollectionEntry = {
  id: string;
  farm_id: string;
  collection_day_id: string;
  season_id: string | null;
  labourer_id: string;
  labourer_name: string;
  weight_grams: number;
  rate_per_kg_paise: number;
  earnings_paise: number;
  notes: string | null;
};

export type CollectionDay = {
  id: string;
  farm_id: string;
  season_id: string;
  yesni_id: string | null;
  collection_date: string;
  unassigned_weight_grams: number;
  notes: string | null;
  daily_rate_paise: number | null;
  entries: CollectionEntry[];
};

export type SaveCollectionEntry = { labourerId: string; weightGrams: number; notes?: string };
export type SaveCollectionDay = { collectionDate: string; yesniId?: string; unassignedWeightGrams: number; dailyRatePaise: number | null; notes?: string; entries: SaveCollectionEntry[] };
export type CollectionDaySummary = { id: string; collection_date: string; unassigned_weight_grams: number; total_weight_grams: number; entry_count: number; total_earnings_paise: number };
