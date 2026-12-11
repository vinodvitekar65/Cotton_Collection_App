import * as Crypto from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';
import { getDatabase } from '@/src/db/database';
import { getLocalUserId } from '@/src/features/farms/repository';
import { supabase } from '@/src/services/supabase';
import { bootstrapEntityOrder, buildBootstrapQueueRows, formatSyncError, isRemoteVersionNewer, orderOutbox } from '@/src/domain/sync';
import { notifySyncedDataChanged } from '@/src/features/sync/revision';
import { resolveAccountWorkspace } from '@/src/features/sync/workspace';

type QueueItem={id:string;entity_type:string;entity_id:string;farm_id:string|null;operation:'upsert'|'delete';payload_json:string};
export type SyncStatus={pending:number;failed:number;lastSyncedAt:string|null;lastError:string|null;configured:boolean;signedIn:boolean;email:string|null};
export type SyncResult={uploaded:number;downloaded:number;failed:number;error:string|null};
let syncPromise:Promise<SyncResult>|null=null;
const tableFor:Record<string,string>={farms:'farms',labourers:'labourers',seasons:'seasons',farm_labourers:'farm_labourers',farm_daily_rates:'farm_daily_rates',yesnis:'yesnis',collection_days:'collection_days',collection_entries:'collection_entries',payments:'payments',payment_allocations:'payment_allocations'};

async function enqueueStatus(db:SQLiteDatabase,id:string,status:'pending'|'syncing'|'failed',error?:string){
  await db.runAsync("UPDATE sync_metadata SET status=?, attempts=attempts+?, last_error=?, updated_at=datetime('now') WHERE id=?",status,status==='failed'?1:0,error??null,id);
}
async function currentLocalPayload(db:SQLiteDatabase,item:QueueItem){
  const tables:Record<string,{table:string;columns:string}>= {
    farms:{table:'farms',columns:'id,name,location,description,default_rate_per_kg_paise,is_active,is_archived,updated_at'},
    labourers:{table:'labourers',columns:'id,full_name,mobile_number,joining_date,notes,is_active,updated_at'},
    seasons:{table:'seasons',columns:'id,farm_id,name,start_date,end_date,is_active,updated_at'},
    farm_labourers:{table:'farm_labourers',columns:'id,farm_id,labourer_id,rate_override_paise,is_active,updated_at'},
    farm_daily_rates:{table:'farm_daily_rates',columns:'id,farm_id,rate_date,rate_per_kg_paise'},
    yesnis:{table:'yesnis',columns:'id,farm_id,season_id,yesni_number,name,start_date,end_date'},
    collection_days:{table:'collection_days',columns:'id,farm_id,season_id,yesni_id,collection_date,unassigned_weight_grams,notes'},
    collection_entries:{table:'collection_entries',columns:'id,farm_id,collection_day_id,season_id,labourer_id,weight_grams,rate_per_kg_paise,earnings_paise,notes'},
    payments:{table:'payments',columns:'id,farm_id,labourer_id,payment_date,amount_paise,method,transaction_reference,notes,reverses_payment_id'},
    payment_allocations:{table:'payment_allocations',columns:'id,farm_id,payment_id,collection_entry_id,labourer_id,amount_paise'},
  };
  const spec=tables[item.entity_type];if(!spec)return JSON.parse(item.payload_json) as Record<string,any>;
  const row=await db.getFirstAsync<Record<string,any>>(`SELECT ${spec.columns} FROM ${spec.table} WHERE id=?`,item.entity_id);
  if(!row)return JSON.parse(item.payload_json) as Record<string,any>;
  if(item.entity_type==='farms')return {...row,is_active:Boolean(row.is_active),archived_at:row.is_archived?row.updated_at:null};
  if(item.entity_type==='labourers'||item.entity_type==='seasons'||item.entity_type==='farm_labourers')return {...row,is_active:row.is_active==null?undefined:Boolean(row.is_active)};
  return row;
}

async function normalizeLegacyYesniIds(db:SQLiteDatabase){
  const legacy=await db.getAllAsync<{id:string;farm_id:string}>('SELECT id,farm_id FROM yesnis WHERE id LIKE \'legacy-%\'');
  for(const row of legacy){
    const id=Crypto.randomUUID();
    // Old historical Yesni IDs were text labels, but Supabase stores UUIDs.
    // Re-key locally and carry every collection day reference with it before
    // the one-time upload. No dates or financial values are changed.
    await db.runAsync('UPDATE yesnis SET id=? WHERE id=? AND farm_id=?',id,row.id,row.farm_id);
    await db.runAsync('UPDATE collection_days SET yesni_id=? WHERE yesni_id=? AND farm_id=?',id,row.id,row.farm_id);
    await db.runAsync("UPDATE sync_metadata SET entity_id=? WHERE entity_type='yesnis' AND entity_id=?",id,row.id);
  }
}

async function enqueueExistingLocalData(db:SQLiteDatabase,workspaceId:string){
  const marker=`sync_bootstrap_${workspaceId}`;
  const completed=await db.getFirstAsync<{value:string}>('SELECT value FROM app_settings WHERE key=?',marker);
  if(completed)return;
  await db.withTransactionAsync(async()=>{
    await normalizeLegacyYesniIds(db);
    const queries:Record<typeof bootstrapEntityOrder[number],string>={
      farms:'SELECT id,id AS farm_id FROM farms',
      labourers:'SELECT id,NULL AS farm_id FROM labourers',
      seasons:'SELECT id,farm_id FROM seasons',
      farm_labourers:'SELECT id,farm_id FROM farm_labourers',
      farm_daily_rates:'SELECT id,farm_id FROM farm_daily_rates',
      yesnis:'SELECT id,farm_id FROM yesnis',
      collection_days:'SELECT id,farm_id FROM collection_days',
      collection_entries:'SELECT id,farm_id FROM collection_entries',
      payments:'SELECT id,farm_id FROM payments',
      payment_allocations:'SELECT id,farm_id FROM payment_allocations',
    };
    const records:Partial<Record<typeof bootstrapEntityOrder[number],{id:string;farm_id:string|null}[]>>={};
    for(const entityType of bootstrapEntityOrder)records[entityType]=await db.getAllAsync<{id:string;farm_id:string|null}>(queries[entityType]);
    for(const row of buildBootstrapQueueRows(records)){
      await db.runAsync(`INSERT INTO sync_metadata(id,entity_type,entity_id,farm_id,operation,payload_json,status)
        VALUES(?,?,?,?,'upsert','{}','pending') ON CONFLICT(entity_type,entity_id,operation) DO NOTHING`,
        Crypto.randomUUID(),row.entity_type,row.entity_id,row.farm_id);
    }
    await db.runAsync("INSERT INTO app_settings(key,value) VALUES(?, 'complete') ON CONFLICT(key) DO UPDATE SET value='complete',updated_at=datetime('now')",marker);
  });
}

function cloudPayload(entity:string,payload:Record<string,any>,userId:string,workspaceId:string){
  if(entity==='farms'){const {is_archived,...farm}=payload;return {...farm,owner_id:userId,workspace_id:workspaceId,is_active:Boolean(payload.is_active)};}
  if(entity==='labourers')return {...payload,owner_id:userId};
  if(entity==='seasons'||entity==='farm_labourers')return {...payload,is_active:payload.is_active==null?undefined:Boolean(payload.is_active)};
  return payload;
}
async function pushQueue(userId:string){
  if(!supabase)throw new Error('Supabase is not configured');
  const db=await getDatabase();const workspace=await db.getFirstAsync<{value:string}>("SELECT value FROM app_settings WHERE key='workspace_id'");if(!workspace)throw new Error('Create or join a shared workspace before syncing.');await enqueueExistingLocalData(db,workspace.value);await db.runAsync("UPDATE sync_metadata SET status='pending' WHERE status='syncing'");
  const queue=await db.getAllAsync<QueueItem>(`SELECT id,entity_type,entity_id,farm_id,operation,payload_json FROM sync_metadata WHERE status IN ('pending','failed') ORDER BY created_at`);
  const orderedQueue=orderOutbox(queue);
  let uploaded=0;const failures:string[]=[];
  const processItem=async(item:QueueItem)=>{
    const table=tableFor[item.entity_type];
    if(!table){const message=`Unknown sync entity: ${item.entity_type}`;await enqueueStatus(db,item.id,'failed',message);failures.push(message);return;}
    await enqueueStatus(db,item.id,'syncing');
    try{
      const client=supabase as any;
      if(item.operation==='delete'){
        let request=client.from(table).delete().eq('id',item.entity_id);
        if(item.farm_id)request=request.eq('farm_id',item.farm_id);
        const {error}=await request;if(error)throw error;
      }else{
        const payload=cloudPayload(item.entity_type,await currentLocalPayload(db,item),userId,workspace.value);
        const immutable=item.entity_type==='payments'||item.entity_type==='payment_allocations';
        const {error}=await client.from(table).upsert(payload,{onConflict:'id',ignoreDuplicates:immutable});
        if(error)throw error;
      }
      await db.runAsync('DELETE FROM sync_metadata WHERE id=?',item.id);uploaded++;
    }catch(error){
      const message=`${item.entity_type} ${item.entity_id}: ${formatSyncError(error)}`;
      await enqueueStatus(db,item.id,'failed',message);
      failures.push(message);
    }
  };
  for(const item of orderedQueue)await processItem(item);
  return {uploaded,failures};
}

async function selectAll(table:string){
  if(!supabase)throw new Error('Supabase is not configured');
  const client=supabase as any;const rows:any[]=[];const pageSize=500;
  for(let offset=0;;offset+=pageSize){
    const {data,error}=await client.from(table).select('*').range(offset,offset+pageSize-1);
    if(error)throw error;rows.push(...(data??[]));if(!data||data.length<pageSize)break;
  }
  return rows;
}
async function pullRemote(){
  if(!supabase)throw new Error('Supabase is not configured');
  const [farms,memberships,labourers,seasons,assignments,rates,yesnis,days,entries,payments,allocations]=await Promise.all([
    selectAll('farms'),selectAll('farm_memberships'),selectAll('labourers'),selectAll('seasons'),selectAll('farm_labourers'),selectAll('farm_daily_rates'),selectAll('yesnis'),selectAll('collection_days'),selectAll('collection_entries'),selectAll('payments'),selectAll('payment_allocations'),
  ]);
  payments.sort((a,b)=>Number(Boolean(a.reverses_payment_id))-Number(Boolean(b.reverses_payment_id))||Date.parse(a.created_at)-Date.parse(b.created_at));
  const paymentOrder=new Map(payments.map((payment,index)=>[payment.id,index]));
  allocations.sort((a,b)=>(paymentOrder.get(a.payment_id)??0)-(paymentOrder.get(b.payment_id)??0));
  const db=await getDatabase();const localUserId=await getLocalUserId();let downloaded=0;
  await db.withTransactionAsync(async()=>{
    for(const f of farms){const old=await db.getFirstAsync<{updated_at:string}>('SELECT updated_at FROM farms WHERE id=?',f.id);
      if(!old||isRemoteVersionNewer(f.updated_at,old.updated_at)){await db.runAsync(`INSERT INTO farms(id,user_id,name,location,description,default_rate_per_kg_paise,is_active,is_archived,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET name=excluded.name,location=excluded.location,description=excluded.description,default_rate_per_kg_paise=excluded.default_rate_per_kg_paise,is_active=excluded.is_active,is_archived=excluded.is_archived,updated_at=excluded.updated_at`,f.id,localUserId,f.name,f.location,f.description,f.default_rate_per_kg_paise,f.is_active?1:0,f.archived_at?1:0,f.created_at,f.updated_at);downloaded++;}}
    for(const m of memberships){await db.runAsync(`INSERT INTO farm_memberships(id,farm_id,user_id,role,created_at) VALUES(?,?,?,?,?) ON CONFLICT(farm_id,user_id) DO UPDATE SET role=excluded.role`,m.id,m.farm_id,localUserId,m.role,m.created_at);}
    for(const l of labourers){const old=await db.getFirstAsync<{updated_at:string}>('SELECT updated_at FROM labourers WHERE id=?',l.id);
      if(!old||isRemoteVersionNewer(l.updated_at,old.updated_at)){await db.runAsync(`INSERT INTO labourers(id,user_id,full_name,mobile_number,joining_date,notes,is_active,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET full_name=excluded.full_name,mobile_number=excluded.mobile_number,joining_date=excluded.joining_date,notes=excluded.notes,is_active=excluded.is_active,updated_at=excluded.updated_at`,l.id,localUserId,l.full_name,l.mobile_number,l.joining_date,l.notes,l.is_active?1:0,l.created_at,l.updated_at);downloaded++;}}
    for(const s of seasons){const old=await db.getFirstAsync<{updated_at:string}>('SELECT updated_at FROM seasons WHERE id=?',s.id);if(!old||isRemoteVersionNewer(s.updated_at,old.updated_at)){await db.runAsync(`INSERT INTO seasons(id,farm_id,name,start_date,end_date,is_active,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,start_date=excluded.start_date,end_date=excluded.end_date,is_active=excluded.is_active,updated_at=excluded.updated_at`,s.id,s.farm_id,s.name,s.start_date,s.end_date,s.is_active?1:0,s.created_at,s.updated_at);downloaded++;}}
    for(const a of assignments){const old=await db.getFirstAsync<{updated_at:string}>('SELECT updated_at FROM farm_labourers WHERE id=?',a.id);if(!old||isRemoteVersionNewer(a.updated_at,old.updated_at)){await db.runAsync(`INSERT INTO farm_labourers(id,farm_id,labourer_id,rate_override_paise,is_active,assigned_at,updated_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET rate_override_paise=excluded.rate_override_paise,is_active=excluded.is_active,updated_at=excluded.updated_at`,a.id,a.farm_id,a.labourer_id,a.rate_override_paise,a.is_active?1:0,a.assigned_at,a.updated_at);downloaded++;}}
    for(const r of rates){const old=await db.getFirstAsync<{updated_at:string}>('SELECT updated_at FROM farm_daily_rates WHERE id=?',r.id);if(!old||isRemoteVersionNewer(r.updated_at,old.updated_at)){await db.runAsync(`INSERT INTO farm_daily_rates(id,farm_id,rate_date,rate_per_kg_paise,created_at,updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET rate_per_kg_paise=excluded.rate_per_kg_paise,updated_at=excluded.updated_at`,r.id,r.farm_id,r.rate_date,r.rate_per_kg_paise,r.created_at,r.updated_at);downloaded++;}}
    for(const y of yesnis){const old=await db.getFirstAsync<{updated_at:string}>('SELECT updated_at FROM yesnis WHERE id=?',y.id);if(!old||isRemoteVersionNewer(y.updated_at,old.updated_at)){await db.runAsync(`INSERT INTO yesnis(id,farm_id,season_id,yesni_number,name,start_date,end_date,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,start_date=excluded.start_date,end_date=excluded.end_date,updated_at=excluded.updated_at`,y.id,y.farm_id,y.season_id,y.yesni_number,y.name,y.start_date,y.end_date,y.created_at,y.updated_at);downloaded++;}}
    for(const d of days){const old=await db.getFirstAsync<{updated_at:string}>('SELECT updated_at FROM collection_days WHERE id=?',d.id);if(!old||isRemoteVersionNewer(d.updated_at,old.updated_at)){await db.runAsync(`INSERT INTO collection_days(id,farm_id,season_id,yesni_id,collection_date,unassigned_weight_grams,notes,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET season_id=excluded.season_id,yesni_id=excluded.yesni_id,unassigned_weight_grams=excluded.unassigned_weight_grams,notes=excluded.notes,updated_at=excluded.updated_at`,d.id,d.farm_id,d.season_id,d.yesni_id,d.collection_date,d.unassigned_weight_grams,d.notes,d.created_at,d.updated_at);downloaded++;}}
    for(const e of entries){const old=await db.getFirstAsync<{updated_at:string}>('SELECT updated_at FROM collection_entries WHERE id=?',e.id);if(!old||isRemoteVersionNewer(e.updated_at,old.updated_at)){await db.runAsync(`INSERT INTO collection_entries(id,farm_id,collection_day_id,season_id,labourer_id,weight_grams,rate_per_kg_paise,earnings_paise,notes,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET weight_grams=excluded.weight_grams,earnings_paise=excluded.earnings_paise,notes=excluded.notes,updated_at=excluded.updated_at`,e.id,e.farm_id,e.collection_day_id,e.season_id,e.labourer_id,e.weight_grams,e.rate_per_kg_paise,e.earnings_paise,e.notes,e.created_at,e.updated_at);downloaded++;}}
    for(const p of payments){const exists=await db.getFirstAsync<{id:string}>('SELECT id FROM payments WHERE id=?',p.id);if(!exists){await db.runAsync(`INSERT INTO payments(id,farm_id,labourer_id,payment_date,amount_paise,method,transaction_reference,notes,reverses_payment_id,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)`,p.id,p.farm_id,p.labourer_id,p.payment_date,p.amount_paise,p.method,p.transaction_reference,p.notes,p.reverses_payment_id,p.created_at);downloaded++;}}
    for(const a of allocations){const exists=await db.getFirstAsync<{id:string}>('SELECT id FROM payment_allocations WHERE id=?',a.id);if(!exists){await db.runAsync(`INSERT INTO payment_allocations(id,farm_id,payment_id,collection_entry_id,labourer_id,amount_paise,created_at) VALUES(?,?,?,?,?,?,?)`,a.id,a.farm_id,a.payment_id,a.collection_entry_id,a.labourer_id,a.amount_paise,a.created_at);downloaded++;}}
  });
  return downloaded;
}

export function syncNow():Promise<SyncResult>{
  if(syncPromise)return syncPromise;
  syncPromise=(async()=>{
    if(!supabase)throw new Error('Cloud backup is not configured. Add Supabase credentials to the app environment.');
    const {data,error}=await supabase.auth.getSession();if(error)throw error;if(!data.session)throw new Error('Sign in to sync this device.');
    const db=await getDatabase();
    try{
      await resolveAccountWorkspace();
      const {uploaded,failures}=await pushQueue(data.session.user.id);let downloaded:number;
      try{downloaded=await pullRemote();}catch(pullError){
        const pullMessage=`Download failed: ${formatSyncError(pullError)}`;
        const message=[...failures,pullMessage].join('\n').slice(0,4000);
        await db.runAsync("INSERT INTO app_settings(key,value) VALUES('last_sync_error',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=datetime('now')",message);
        throw new Error(message,{cause:pullError});
      }
      if(downloaded>0)notifySyncedDataChanged();
      await db.runAsync("INSERT INTO app_settings(key,value) VALUES('last_sync_at',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=datetime('now')",new Date().toISOString());
      const failureMessage=failures.length?`${failures.length} upload(s) failed:\n${failures.join('\n')}`.slice(0,4000):'';
      if(failureMessage)await db.runAsync("INSERT INTO app_settings(key,value) VALUES('last_sync_error',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=datetime('now')",failureMessage);
      else await db.runAsync("DELETE FROM app_settings WHERE key='last_sync_error'");
      return {uploaded,downloaded,failed:failures.length,error:failureMessage||null};
    }catch(error){const message=formatSyncError(error);await db.runAsync("INSERT INTO app_settings(key,value) VALUES('last_sync_error',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=datetime('now')",message);throw error;}
  })().finally(()=>{syncPromise=null;});
  return syncPromise;
}

export async function getSyncStatus():Promise<SyncStatus>{
  const db=await getDatabase();const counts=await db.getFirstAsync<{pending:number;failed:number}>("SELECT SUM(CASE WHEN status='pending' OR status='syncing' THEN 1 ELSE 0 END) AS pending,SUM(CASE WHEN status='failed' THEN 1 ELSE 0 END) AS failed FROM sync_metadata");
  const last=await db.getFirstAsync<{value:string}>("SELECT value FROM app_settings WHERE key='last_sync_at'");
  const error=await db.getFirstAsync<{value:string}>("SELECT value FROM app_settings WHERE key='last_sync_error'");
  const session=supabase?await supabase.auth.getSession():null;
  return {pending:counts?.pending??0,failed:counts?.failed??0,lastSyncedAt:last?.value??null,lastError:error?.value??null,configured:Boolean(supabase),signedIn:Boolean(session?.data.session),email:session?.data.session?.user.email??null};
}
