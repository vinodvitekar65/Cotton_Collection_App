import * as SQLite from 'expo-sqlite';
import { INITIAL_SCHEMA, LOCAL_MIGRATIONS, SCHEMA_VERSION } from './schema';

const DATABASE_NAME = 'kapus-collection.db';
let databasePromise: Promise<SQLite.SQLiteDatabase> | undefined;

export function getDatabase() {
  databasePromise ??= SQLite.openDatabaseAsync(DATABASE_NAME).then(async (db) => {
    await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    await migrateDatabase(db);
    return db;
  });
  return databasePromise;
}

export async function migrateDatabase(db:SQLite.SQLiteDatabase){
  let { user_version: version } = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version;') ?? { user_version: 0 };
  if (version > SCHEMA_VERSION) throw new Error(`Local database version ${version} is newer than this app supports.`);
  if (version === 0) { await db.execAsync(INITIAL_SCHEMA); version = 1; }
  while (version < SCHEMA_VERSION) {
    const migration = LOCAL_MIGRATIONS[version + 1];
    if (!migration) throw new Error(`Missing local database migration ${version + 1}.`);
    await db.execAsync(migration);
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
