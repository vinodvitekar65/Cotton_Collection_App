import assert from 'node:assert/strict';
import test from 'node:test';
import { isRemoteVersionNewer, orderOutbox } from '../src/domain/sync.ts';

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
