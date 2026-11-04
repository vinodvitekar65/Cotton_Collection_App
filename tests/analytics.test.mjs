import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

const schemaSource=readFileSync(new URL('../src/db/schema.ts',import.meta.url),'utf8');
const schema=schemaSource.match(/export const INITIAL_SCHEMA = `([\s\S]*?)`;/)?.[1];
assert.ok(schema);
const analytics=readFileSync(new URL('../src/features/analytics/repository.ts',import.meta.url),'utf8');
const reports=readFileSync(new URL('../src/features/analytics/reportRepository.ts',import.meta.url),'utf8');
function query(source,pattern){const found=source.match(pattern);assert.ok(found,`query found: ${pattern}`);return found[1];}
const dashboardQuery=query(analytics,/db\.getFirstAsync<FarmDashboard>\(`([\s\S]*?)`\s*,\s*farmId/);
const dailyQuery=query(analytics,/db\.getAllAsync<TimePoint>\(`([\s\S]*?)`,\s*farmId,\s*fromDate,\s*toDate\)/);
const financialQuery=query(analytics,/db\.getFirstAsync<PeriodFinancials>\(`([\s\S]*?)`,\s*farmId,\s*fromDate,\s*toDate\)/);
const collectionReportQuery=query(reports,/db\.getAllAsync<CollectionReportRow>\(`([\s\S]*?)`,\s*farmId,from,to,farmId,from,to\)/);
const pendingQuery=query(reports,/db\.getAllAsync<\{labourer:string;earnings_paise:number;paid_paise:number;pending_paise:number\}>\(`([\s\S]*?)`,farmId\)/);
const allDashboardFn=analytics.slice(analytics.indexOf('export async function getAllFarmsDashboard'),analytics.indexOf('export async function getAllFarmsDailySeries'));
const allDailyFn=analytics.slice(analytics.indexOf('export async function getAllFarmsDailySeries'),analytics.indexOf('export async function getAllFarmsMonthlySeries'));
const allRecentFn=analytics.slice(analytics.indexOf('export async function getAllFarmsRecentDays'));
const allDashboardTemplate=query(allDashboardFn,/getFirstAsync<FarmDashboard & \{collectionDays:number\}>\(`([\s\S]*?)`/);
const allDailyTemplate=query(allDailyFn,/getAllAsync<TimePoint>\(`([\s\S]*?)`/);
const allRecentTemplate=query(allRecentFn,/getAllAsync<RecentDay>\(`([\s\S]*?)`/);
const allFarmsSql=(template)=>template.replaceAll('${clause}','?,?');

function fixture(){
  const db=new DatabaseSync(':memory:');db.exec(schema);
  const today=db.prepare("SELECT date('now','localtime') AS day").get().day;
  db.prepare('INSERT INTO users(id) VALUES (?)').run('user-a');
  for(const f of ['farm-a','farm-b']){db.prepare('INSERT INTO farms(id,user_id,name) VALUES(?,?,?)').run(f,'user-a',f);db.prepare('INSERT INTO farm_memberships(id,farm_id,user_id,role) VALUES(?,?,?,?)').run(`member-${f}`,f,'user-a','owner');db.prepare('INSERT INTO seasons(id,farm_id,name,start_date,end_date) VALUES(?,?,?,?,?)').run(`season-${f}`,f,'Season','2020-01-01','2035-12-31');db.prepare('INSERT INTO collection_days(id,farm_id,season_id,collection_date,unassigned_weight_grams) VALUES(?,?,?,?,?)').run(`day-${f}`,f,`season-${f}`,today,f==='farm-a'?3000:90000);}
  db.prepare('INSERT INTO labourers(id,user_id,full_name,joining_date) VALUES(?,?,?,?)').run('worker-a','user-a','Ramesh','2020-01-01');
  db.prepare('INSERT INTO farm_labourers(id,farm_id,labourer_id) VALUES(?,?,?)').run('assignment-a','farm-a','worker-a');
  db.prepare(`INSERT INTO collection_entries(id,farm_id,collection_day_id,season_id,labourer_id,weight_grams,rate_per_kg_paise,earnings_paise) VALUES(?,?,?,?,?,?,?,?)`).run('entry-a','farm-a','day-farm-a','season-farm-a','worker-a',2000,1000,2000);
  db.prepare('INSERT INTO payments(id,farm_id,labourer_id,payment_date,amount_paise,method) VALUES(?,?,?,?,?,?)').run('payment-a','farm-a','worker-a',today,500,'cash');
  db.prepare('INSERT INTO payment_allocations(id,farm_id,payment_id,collection_entry_id,labourer_id,amount_paise) VALUES(?,?,?,?,?,?)').run('allocation-a','farm-a','payment-a','entry-a','worker-a',500);
  return {db,today};
}

test('farm dashboard and daily series sum unassigned weight once and never mix farms',()=>{
  const {db,today}=fixture();
  const dashboard=db.prepare(dashboardQuery).get(...Array(9).fill('farm-a'));
  assert.equal(dashboard.totalWeightGrams,5000);
  assert.equal(dashboard.todayWeightGrams,5000);
  const series=db.prepare(dailyQuery).all('farm-a',today,today);
  assert.deepEqual(series.map(x=>x.weight_grams),[5000]);
  db.close();
});

test('period earnings and collection report expose correct paid and pending balances',()=>{
  const {db,today}=fixture();
  const financial=db.prepare(financialQuery).get('farm-a',today,today);
  assert.deepEqual({...financial},{earningsPaise:2000,paidPaise:500});
  const report=db.prepare(collectionReportQuery).all('farm-a',today,today,'farm-a',today,today);
  assert.equal(report.length,2);
  const assigned=report.find(x=>x.labourer==='Ramesh');
  assert.equal(assigned.pending_paise,1500);
  assert.equal(report.find(x=>x.labourer==='Unassigned cotton').weight_grams,3000);
  db.close();
});

test('pending payment report remains scoped to the selected farm',()=>{
  const {db}=fixture();
  const rows=db.prepare(pendingQuery).all('farm-a');
  assert.equal(rows.length,1);assert.equal(rows[0].labourer,'Ramesh');assert.equal(rows[0].pending_paise,1500);
  db.close();
});

test('explicit All Farms analytics combine farms without multiplying their daily totals',()=>{
  const {db,today}=fixture();const ids=['farm-a','farm-b'];
  const dashboard=db.prepare(allFarmsSql(allDashboardTemplate)).get(...Array.from({length:9},()=>ids).flat());
  assert.equal(dashboard.totalWeightGrams,95000);assert.equal(dashboard.todayWeightGrams,95000);assert.equal(dashboard.activeToday,1);assert.equal(dashboard.registeredLabourers,1);
  const series=db.prepare(allFarmsSql(allDailyTemplate)).all(...ids,today,today,...ids,today,today);
  assert.equal(series.length,1);assert.equal(series[0].weight_grams,95000);
  const recent=db.prepare(allFarmsSql(allRecentTemplate)).all(...ids,...ids,5);
  assert.equal(recent.length,1);assert.equal(recent[0].total_weight_grams,95000);
  db.close();
});
