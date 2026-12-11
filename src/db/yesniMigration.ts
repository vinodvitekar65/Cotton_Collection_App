import type { SQLiteDatabase } from 'expo-sqlite';

/** Assign pre-Yesni collection days to a historical Yesni without changing
 * their quantities, rates, earnings, dates, or payment allocations. The Yesni
 * schema must already exist before this function is called. */
export async function backfillHistoricalYesnis(db: SQLiteDatabase) {
  const historicalGroups = await db.getAllAsync<{ farm_id: string; season_id: string | null; first_date: string; last_date: string }>(
    `SELECT farm_id,season_id,MIN(collection_date) first_date,MAX(collection_date) last_date
     FROM collection_days WHERE yesni_id IS NULL GROUP BY farm_id,season_id`,
  );
  for (const group of historicalGroups) {
    const existing = await db.getFirstAsync<{ id: string }>(
      `SELECT id FROM yesnis WHERE farm_id=? AND season_id IS ? AND start_date<=? AND (end_date IS NULL OR end_date>=?) ORDER BY yesni_number LIMIT 1`,
      group.farm_id, group.season_id, group.first_date, group.last_date,
    );
    let yesniId = existing?.id;
    if (!yesniId) {
      const next = await db.getFirstAsync<{ number: number }>('SELECT COALESCE(MAX(yesni_number),0)+1 number FROM yesnis WHERE farm_id=?', group.farm_id);
      const number = next?.number ?? 1;
      const baseId = `legacy-${group.farm_id}-${group.season_id ?? 'none'}`;
      const duplicate = await db.getFirstAsync<{ id: string }>('SELECT id FROM yesnis WHERE id=?', baseId);
      yesniId = duplicate ? `${baseId}-${number}` : baseId;
      await db.runAsync(
        `INSERT INTO yesnis(id,farm_id,season_id,yesni_number,name,start_date,end_date) VALUES(?,?,?,?,?,?,?)`,
        yesniId, group.farm_id, group.season_id, number, 'Historical collections', group.first_date, group.last_date,
      );
    }
    await db.runAsync(
      'UPDATE collection_days SET yesni_id=? WHERE farm_id=? AND season_id IS ? AND yesni_id IS NULL',
      yesniId, group.farm_id, group.season_id,
    );
  }
}
