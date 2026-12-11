import assert from 'node:assert/strict';
import test from 'node:test';
import { bootstrapEntityOrder, buildBootstrapQueueRows, formatSyncError, isRemoteVersionNewer, orderOutbox } from '../src/domain/sync.ts';

const item=(id,entity_type,entity_id,payload={})=>({id,entity_type,entity_id,payload_json:JSON.stringify(payload)});

test('sync outbox preserves entity dependencies and posts each payment before its allocations',()=>{
  const result=orderOutbox([
    item('a2','payment_allocations','alloc-2',{payment_id:'payment-2'}),
    item('p2','payments','payment-2'),
    item('day','collection_days','day'),
    item('a1','payment_allocations','alloc-1',{payment_id:'payment-1'}),
    item('worker','labourers','worker'),
    item('p1','payments','payment-1'),
    item('farm','farms','farm'),
    item('entry','collection_entries','entry'),
  ]);
  assert.deepEqual(result.map(row=>row.id),['farm','worker','day','entry','p2','a2','p1','a1']);
});

test('offline conflict checks select only a strictly newer cloud timestamp',()=>{
  assert.equal(isRemoteVersionNewer(undefined,'2026-11-04T10:00:00Z'),false);
  assert.equal(isRemoteVersionNewer('2026-11-04T09:59:59Z','2026-11-04T10:00:00Z'),false);
  assert.equal(isRemoteVersionNewer('2026-11-04T10:00:01Z','2026-11-04T10:00:00Z'),true);
  assert.equal(isRemoteVersionNewer('invalid','2026-11-04T10:00:00Z'),false);
});

test('sync errors preserve Supabase message, detail, hint and error code',()=>{
  assert.equal(formatSyncError({message:'row-level security violation',details:'policy denied insert',hint:'check workspace membership',code:'42501'}),
    'row-level security violation · policy denied insert · check workspace membership · Code: 42501');
  assert.equal(formatSyncError(new Error('network unavailable')),'network unavailable');
});

test('existing local workspace data is bootstrapped for every shared entity exactly once per record',()=>{
  assert.deepEqual(bootstrapEntityOrder,['farms','labourers','seasons','farm_labourers','farm_daily_rates','yesnis','collection_days','collection_entries','payments','payment_allocations']);
  const rows=buildBootstrapQueueRows({
    farms:[{id:'farm-1',farm_id:'farm-1'}],
    labourers:[{id:'worker-1',farm_id:null}],
    yesnis:[{id:'yesni-1',farm_id:'farm-1'}],
    collection_days:[{id:'day-1',farm_id:'farm-1'}],
    collection_entries:[{id:'entry-1',farm_id:'farm-1'}],
    payments:[{id:'payment-1',farm_id:'farm-1'}],
  });
  assert.deepEqual(rows.map(({entity_type,entity_id})=>[entity_type,entity_id]),[
    ['farms','farm-1'],['labourers','worker-1'],['yesnis','yesni-1'],['collection_days','day-1'],['collection_entries','entry-1'],['payments','payment-1'],
  ]);
  assert.equal(new Set(rows.map(row=>`${row.entity_type}:${row.entity_id}`)).size,rows.length);
});
