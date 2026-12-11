export type OrderedSyncItem={id:string;entity_type:string;entity_id:string;created_at?:string;payload_json:string};
const priority:Record<string,number>={farms:0,labourers:1,seasons:2,farm_labourers:3,farm_daily_rates:4,yesnis:5,collection_days:6,collection_entries:7,payments:8,payment_allocations:9};
export const bootstrapEntityOrder=['farms','labourers','seasons','farm_labourers','farm_daily_rates','yesnis','collection_days','collection_entries','payments','payment_allocations'] as const;
export type BootstrapRecord={id:string;farm_id:string|null};
export function buildBootstrapQueueRows(records:Partial<Record<typeof bootstrapEntityOrder[number],readonly BootstrapRecord[]>>){
  return bootstrapEntityOrder.flatMap(entity_type=>(records[entity_type]??[]).map(row=>({entity_type,entity_id:row.id,farm_id:row.farm_id})));
}

export function orderOutbox<T extends OrderedSyncItem>(items:readonly T[]):T[]{
  const payments=items.filter(item=>item.entity_type==='payments');
  const allocations=items.filter(item=>item.entity_type==='payment_allocations');
  const ordered:T[]=[];
  ordered.push(...items.filter(item=>item.entity_type!=='payments'&&item.entity_type!=='payment_allocations').slice().sort((a,b)=>(priority[a.entity_type]??99)-(priority[b.entity_type]??99)));
  const used=new Set<string>();
  for(const payment of payments){
    ordered.push(payment);
    for(const allocation of allocations){
      if(used.has(allocation.id))continue;
      try{if(JSON.parse(allocation.payload_json).payment_id===payment.entity_id){ordered.push(allocation);used.add(allocation.id);}}catch{}
    }
  }
  ordered.push(...allocations.filter(item=>!used.has(item.id)));
  return ordered;
}

export function isRemoteVersionNewer(remoteUpdatedAt:string|undefined,localUpdatedAt:string|undefined){
  if(!localUpdatedAt)return true;
  if(!remoteUpdatedAt)return false;
  const remote=Date.parse(remoteUpdatedAt);const local=Date.parse(localUpdatedAt);
  return Number.isFinite(remote)&&Number.isFinite(local)&&remote>local;
}

export function formatSyncError(error:unknown):string{
  if(typeof error==='string')return error;
  if(error instanceof Error){
    const cause=error.cause;
    return cause&&cause!==error?`${error.message}: ${formatSyncError(cause)}`:error.message;
  }
  if(error&&typeof error==='object'){
    const value=error as {message?:unknown;details?:unknown;hint?:unknown;code?:unknown};
    const parts=[value.message,value.details,value.hint,value.code?`Code: ${value.code}`:undefined]
      .filter((part):part is string=>typeof part==='string'&&part.length>0);
    if(parts.length)return [...new Set(parts)].join(' · ');
    try{return JSON.stringify(error);}catch{return 'Unknown cloud synchronization error';}
  }
  return 'Unknown cloud synchronization error';
}
