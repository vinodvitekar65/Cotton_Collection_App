import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ChartNoAxesCombined } from 'lucide-react-native';

import { DateField } from '@/src/components/DateField';
import { PageHeader } from '@/src/components/PageHeader';
import { CollectionLineChart } from '@/src/components/CollectionLineChart';
import { useFarmStore } from '@/src/features/farms/store';
import { listSeasons } from '@/src/features/farms/repository';
import type { Season } from '@/src/features/farms/types';
import { getDailySeries, getPeriodFinancials, getTopLabourers } from '@/src/features/analytics/repository';
import type { PeriodFinancials, TimePoint, TopLabourer } from '@/src/features/analytics/repository';
import { colors } from '@/src/theme/colors';
import { useSyncedDataRevision } from '@/src/features/sync/revision';

type Range='today'|'week'|'month'|'season'|'custom';
function today(){const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;}
function daysAgo(count:number){const d=new Date();d.setDate(d.getDate()-count);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;}
function kg(n:number){return `${(n/1000).toLocaleString(undefined,{maximumFractionDigits:2})} kg`;}
function money(n:number){return `₹${(n/100).toLocaleString(undefined,{maximumFractionDigits:2})}`;}

export default function AnalyticsScreen(){
  const syncRevision=useSyncedDataRevision();
  const {t}=useTranslation();const router=useRouter();const {activeFarmId,farms}=useFarmStore();const farm=farms.find(x=>x.id===activeFarmId);
  const [range,setRange]=useState<Range>('week');const [customStart,setCustomStart]=useState(daysAgo(6));const [customEnd,setCustomEnd]=useState(today());
  const [seasons,setSeasons]=useState<Season[]>([]);const [selectedSeason,setSelectedSeason]=useState('');const [financials,setFinancials]=useState<PeriodFinancials|null>(null);const [series,setSeries]=useState<TimePoint[]>([]);const [top,setTop]=useState<TopLabourer[]>([]);const [loading,setLoading]=useState(false);const hasData=useRef(false);
  const currentSeason=seasons.find(s=>s.id===selectedSeason)??seasons.find(s=>s.is_active)??seasons[0];
  const period=useMemo(()=>{
    if(range==='today')return [today(),today()];if(range==='week')return [daysAgo(6),today()];
    if(range==='month'){const d=new Date();return [`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-01`,today()];}
    if(range==='season'&&currentSeason)return [currentSeason.start_date,currentSeason.end_date];
    return [customStart,customEnd];
  },[range,currentSeason,customStart,customEnd]);
  useEffect(()=>{let alive=true;setSeasons([]);setSelectedSeason('');hasData.current=false;setSeries([]);setTop([]);setFinancials(null);if(activeFarmId)void listSeasons(activeFarmId).then(items=>{if(alive){setSeasons(items);setSelectedSeason(items.find(s=>s.is_active)?.id??items[0]?.id??'');}});return()=>{alive=false;};},[activeFarmId]);
  const load=useCallback(async()=>{
    if(!activeFarmId){setSeries([]);setTop([]);setFinancials(null);hasData.current=false;return;}if(!hasData.current)setLoading(true);
    try{const [rows,leaders,finance]=await Promise.all([getDailySeries(activeFarmId,period[0],period[1]),getTopLabourers(activeFarmId,10,period[0],period[1]),getPeriodFinancials(activeFarmId,period[0],period[1])]);setFinancials(finance);setSeries(rows);setTop(leaders);hasData.current=true;}
    finally{setLoading(false);}
  },[activeFarmId,period]);
  useFocusEffect(useCallback(()=>{void load();},[load,syncRevision]));
  const periodTotal=series.reduce((a,x)=>a+x.weight_grams,0);const peak=series.reduce((a,x)=>Math.max(a,x.weight_grams),0);const avg=series.length?Math.round(periodTotal/series.length):0;
  const filters:[Range,string][]=[['today',t('analytics.todayFilter')],['week',t('analytics.weekFilter')],['month',t('analytics.monthFilter')],['season',t('analytics.seasonFilter')],['custom',t('analytics.customFilter')]];
  return <ScrollView style={styles.page} contentContainerStyle={styles.content}>
    <PageHeader eyebrow={t('home.eyebrow')} title={t('analytics.title')} action="/settings"/>
    {farm?<Text style={styles.subtitle}>{t('home.activeFarm')}: {farm.name}</Text>:<Text style={styles.subtitle}>{t('collection.noFarm')}</Text>}
    <View style={styles.filters}>{filters.map(([key,label])=><Pressable key={key} onPress={()=>setRange(key)} style={[styles.filter,range===key&&styles.filterSelected]}><Text style={[styles.filterText,range===key&&styles.filterTextSelected]}>{label}</Text></Pressable>)}</View>
    {range==='season'&&seasons.length>0?<ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.seasonStrip}>{seasons.map(s=><Pressable key={s.id} onPress={()=>setSelectedSeason(s.id)} style={[styles.seasonChip, (currentSeason?.id===s.id)&&styles.filterSelected]}><Text style={styles.seasonText}>{s.name}</Text></Pressable>)}</ScrollView>:null}
    {range==='custom'?<View style={styles.custom}><DateField label={t('payment.date')} value={customStart} onChange={setCustomStart}/><DateField label={t('payment.date')} value={customEnd} onChange={setCustomEnd}/></View>:null}
    {loading&&!hasData.current?<ActivityIndicator color={colors.primary} style={{marginTop:25}}/>:<>
      <View style={styles.summary}><Metric label={t('collection.total')} value={kg(periodTotal)}/><Metric label={t('analytics.average')} value={kg(avg)}/><Metric label={t('analytics.pending')} value={money(financials?.pendingPaise??0)}/><Metric label={t('analytics.earnings')} value={money(financials?.earningsPaise??0)}/><Metric label={t('analytics.paid')} value={money(financials?.paidPaise??0)}/><Metric label={t('analytics.highest')} value={kg(peak)}/></View>
      <Text style={styles.section}>{t('analytics.daily')}</Text>
      <View style={styles.panel}>{series.length?<CollectionLineChart data={series}/>:<Text style={styles.empty}>{t('analytics.noData')}</Text>}</View>
      <Text style={styles.section}>{t('analytics.top')}</Text>
      <View style={styles.panel}>{top.length?top.map((worker,i)=><View key={worker.labourer_id} style={styles.worker}><Text style={styles.rank}>{i+1}</Text><Text style={styles.workerName}>{worker.full_name}</Text><Text style={styles.amount}>{kg(worker.weight_grams)}</Text></View>):<Text style={styles.empty}>{t('analytics.noData')}</Text>}</View>
      <Pressable style={styles.report} onPress={()=>router.push('/reports')}><ChartNoAxesCombined color={colors.primary} size={20}/><Text style={styles.reportText}>{t('analytics.reports')}</Text></Pressable>
    </>}
  </ScrollView>;
}
function Metric({label,value}:{label:string;value:string}){return <View style={styles.metric}><Text style={styles.metricLabel}>{label}</Text><Text style={styles.metricValue}>{value}</Text></View>;}
const styles=StyleSheet.create({page:{flex:1,backgroundColor:colors.background},content:{padding:20,paddingTop:58,paddingBottom:36},subtitle:{color:colors.muted,fontSize:12,marginTop:7},filters:{flexDirection:'row',flexWrap:'wrap',gap:7,marginTop:18},filter:{borderRadius:20,borderWidth:1,borderColor:colors.border,backgroundColor:colors.surface,paddingVertical:8,paddingHorizontal:12},filterSelected:{backgroundColor:colors.primarySoft,borderColor:colors.primary},filterText:{fontSize:11,color:colors.muted,fontWeight:'700'},filterTextSelected:{color:colors.primary},seasonStrip:{maxHeight:42,marginTop:8},seasonChip:{padding:9,marginRight:8,borderRadius:18,borderWidth:1,borderColor:colors.border},seasonText:{fontSize:11,color:colors.text},custom:{marginTop:12},summary:{flexDirection:'row',flexWrap:'wrap',gap:9,marginTop:17},metric:{width:'48%',minHeight:72,backgroundColor:colors.surface,borderRadius:13,borderWidth:1,borderColor:colors.border,padding:12,justifyContent:'space-between'},metricLabel:{fontSize:10,color:colors.muted},metricValue:{fontSize:16,color:colors.text,fontWeight:'800'},section:{fontSize:17,fontWeight:'800',color:colors.text,marginTop:24,marginBottom:11},panel:{backgroundColor:colors.surface,borderRadius:14,borderWidth:1,borderColor:colors.border,paddingHorizontal:12,paddingVertical:6},barRow:{minHeight:38,flexDirection:'row',alignItems:'center',gap:7},date:{width:43,color:colors.muted,fontSize:10},track:{flex:1,height:8,backgroundColor:colors.background,borderRadius:8,overflow:'hidden'},bar:{height:8,backgroundColor:colors.primary,borderRadius:8},amount:{width:62,textAlign:'right',fontSize:10,color:colors.primary,fontWeight:'800'},worker:{minHeight:43,flexDirection:'row',alignItems:'center',borderBottomWidth:1,borderBottomColor:colors.border},rank:{width:27,color:colors.primary,fontWeight:'800'},workerName:{flex:1,color:colors.text,fontSize:13,fontWeight:'600'},empty:{padding:13,color:colors.muted,fontSize:12},report:{flexDirection:'row',alignItems:'center',gap:10,backgroundColor:colors.primarySoft,padding:14,borderRadius:14,marginTop:20},reportText:{color:colors.primary,fontWeight:'800'}});
