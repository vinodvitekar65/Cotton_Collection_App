export type OrderedSyncItem={id:string;entity_type:string;entity_id:string;created_at?:string;payload_json:string};
const priority:Record<string,number>={farms:0,labourers:1,seasons:2,farm_labourers:3,farm_daily_rates:4,collection_days:5,collection_entries:6,payments:7,payment_allocations:8};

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
