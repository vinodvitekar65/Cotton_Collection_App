import * as SQLite from 'expo-sqlite';
import { INITIAL_SCHEMA, LOCAL_MIGRATIONS, SCHEMA_VERSION } from './schema';
import { backfillHistoricalYesnis } from './yesniMigration';

const DATABASE_NAME = 'kapus-collection.db';
let databasePromise: Promise<SQLite.SQLiteDatabase> | undefined;

export function getDatabase() {
  if (!databasePromise) {
    databasePromise = SQLite.openDatabaseAsync(DATABASE_NAME).then(async (db) => {
      try {
        await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
        await migrateDatabase(db);
        return db;
      } catch (error) {
        await db.closeAsync().catch(() => undefined);
        throw error;
      }
    }).catch((error) => {
      databasePromise = undefined;
      throw error;
    });
  }
  return databasePromise;
}

export async function migrateDatabase(db:SQLite.SQLiteDatabase){
  let { user_version: version } = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version;') ?? { user_version: 0 };
  if (version > SCHEMA_VERSION) throw new Error(`Local database version ${version} is newer than this app supports.`);
  if (version === 0) {
    await db.withTransactionAsync(async () => { await db.execAsync(INITIAL_SCHEMA); });
    version = SCHEMA_VERSION;
  }
  while (version < SCHEMA_VERSION) {
    const targetVersion = version + 1;
    const migration = LOCAL_MIGRATIONS[targetVersion];
    if (!migration) throw new Error(`Missing local database migration ${version + 1}.`);
    try {
      await db.withTransactionAsync(async () => {
        if (targetVersion === 4) {
          const columns = await db.getAllAsync<{ name: string }>('PRAGMA table_info(collection_days)');
          if (!columns.some((column) => column.name === 'yesni_id')) {
            await db.execAsync('ALTER TABLE collection_days ADD COLUMN yesni_id TEXT;');
          }
        }
        // Create the Yesni table before querying it while migrating an older
        // database. The backfill and schema change share one transaction, so
        // an interrupted upgrade can safely retry without losing records.
        await db.execAsync(migration);
        if (targetVersion === 4) {
          await backfillHistoricalYesnis(db);
        }
      });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(`SQLite migration v${targetVersion} failed: ${detail}`, { cause: error });
    }
    version += 1;
  }
}

export async function createSQLiteBackup(){
  const db=await getDatabase();
  return db.serializeAsync();
}

export async function restoreSQLiteBackup(serialized:Uint8Array){
  const current=await getDatabase();
  const staged=await SQLite.deserializeDatabaseAsync(serialized);
  try{
    await staged.execAsync('PRAGMA foreign_keys=ON;');
    await migrateDatabase(staged);
    const integrity=await staged.getFirstAsync<{integrity_check:string}>('PRAGMA integrity_check;');
    if(integrity?.integrity_check!=='ok')throw new Error('Backup database integrity check failed.');
    const foreignKeys=await staged.getAllAsync<{table:string;rowid:number|null;parent:string;fkid:number}>('PRAGMA foreign_key_check;');
    if(foreignKeys.length)throw new Error('Backup contains inconsistent farm or payment references.');
    await SQLite.backupDatabaseAsync({sourceDatabase:staged,destDatabase:current});
    await current.execAsync('PRAGMA foreign_keys=ON;');
  }finally{await staged.closeAsync();}
}

export async function initializeDatabase() {
  await getDatabase();
}
