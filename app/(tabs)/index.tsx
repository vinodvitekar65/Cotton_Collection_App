import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { ArrowUpRight, CalendarDays, ChartNoAxesCombined, Sprout, Wallet } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';

import { PageHeader } from '@/src/components/PageHeader';
import { StatCard } from '@/src/components/StatCard';
import { useFarmStore } from '@/src/features/farms/store';
import { getAllFarmsDashboard, getAllFarmsDailySeries, getAllFarmsMonthlySeries, getAllFarmsRecentDays, getAllFarmsTopLabourers, getDailySeries, getFarmDashboard, getMonthlySeries, getRecentDays, getTopLabourers } from '@/src/features/analytics/repository';
import type { FarmDashboard, RecentDay, TimePoint, TopLabourer } from '@/src/features/analytics/repository';
import { colors } from '@/src/theme/colors';
import { useSyncedDataRevision } from '@/src/features/sync/revision';
import { getDatabase } from '@/src/db/database';

function localDate(date: Date) { return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`; }
function kg(grams: number) { return (grams/1000).toLocaleString(undefined,{maximumFractionDigits:1}); }
function money(paise: number) { return `₹${(paise/100).toLocaleString(undefined,{maximumFractionDigits:2})}`; }

export default function HomeScreen() {
  const router = useRouter();
  const { t } = useTranslation();
  const syncRevision = useSyncedDataRevision();
  const { farms, activeFarmId, refresh } = useFarmStore();
  const activeFarm = farms.find((farm) => farm.id === activeFarmId);
  const [allFarms,setAllFarms]=useState(false);
  const [stats,setStats] = useState<FarmDashboard | null>(null);
  const [daily,setDaily] = useState<TimePoint[]>([]);
  const [monthly,setMonthly] = useState<TimePoint[]>([]);
  const [top,setTop] = useState<TopLabourer[]>([]);
  const [recent,setRecent] = useState<RecentDay[]>([]);
  const [loading,setLoading] = useState(false);
  const [workspaceName,setWorkspaceName] = useState('');

  const load = useCallback(async () => {
    const db=await getDatabase();
    const workspace=await db.getFirstAsync<{value:string}>("SELECT value FROM app_settings WHERE key='workspace_name'");
    setWorkspaceName(workspace?.value??'');
    await refresh();
    const farmIds=farms.map((item)=>item.id);
    if ((!activeFarmId&&!allFarms)||(!farmIds.length&&allFarms)) { setStats(null); setDaily([]); setMonthly([]); setTop([]); setRecent([]); return; }
    setLoading(true);
    const end = new Date(); const start = new Date(); start.setDate(end.getDate()-6);
    try {
      const [summary,days,months,leaders,latest] = allFarms ? await Promise.all([
        getAllFarmsDashboard(farmIds),getAllFarmsDailySeries(farmIds,localDate(start),localDate(end)),getAllFarmsMonthlySeries(farmIds,6),getAllFarmsTopLabourers(farmIds,3),getAllFarmsRecentDays(farmIds,4),
      ]) : await Promise.all([
        getFarmDashboard(activeFarmId!),getDailySeries(activeFarmId!,localDate(start),localDate(end)),getMonthlySeries(activeFarmId!,6),getTopLabourers(activeFarmId!,3),getRecentDays(activeFarmId!,4),
      ]);
      setStats(summary);setDaily(days);setMonthly(months);setTop(leaders);setRecent(latest);
    } finally { setLoading(false); }
  },[activeFarmId,allFarms,farms,refresh]);
  useFocusEffect(useCallback(()=>{void load();},[load,syncRevision]));

  const overview = [
    [t('home.today'),`${kg(stats?.todayWeightGrams ?? 0)} kg`],
    [t('home.total'),`${kg(stats?.totalWeightGrams ?? 0)} kg`],
    [t('analytics.todayActive'),String(stats?.activeToday ?? 0)],
    [t('analytics.registered'),String(stats?.registeredLabourers ?? 0)],
    [t('analytics.earnings'),money(stats?.totalEarningsPaise ?? 0)],
    [t('analytics.paid'),money(stats?.totalPaidPaise ?? 0)],
    [t('analytics.pending'),money(stats?.pendingPaise ?? 0)],
    [t('analytics.average'),`${kg(stats?.averageDailyGrams ?? 0)} kg`],
  ];

  return <ScrollView style={styles.page} contentContainerStyle={styles.content}>
    <PageHeader eyebrow={t('home.eyebrow')} title={t('home.title')} action="/settings" />
    {workspaceName?<Pressable accessibilityRole="button" onPress={()=>router.push('/workspace')} style={styles.workspaceBanner}><Sprout color={colors.primary} size={18}/><View style={{flex:1}}><Text style={styles.workspaceLabel}>{t('workspace.current')}</Text><Text style={styles.workspaceName}>{workspaceName}</Text></View><Text style={styles.chevron}>›</Text></Pressable>:null}
    <Pressable accessibilityRole="button" onPress={()=>router.push('/farms')} style={styles.farmPicker}>
      <View style={styles.farmIcon}><Sprout color={colors.primary} size={20} /></View>
      <View style={{flex:1}}><Text style={styles.farmLabel}>{t('home.activeFarm')}</Text><Text style={styles.farmName}>{activeFarm?.name ?? t('home.noFarm')}</Text></View><Text style={styles.chevron}>›</Text>
    </Pressable>
    {farms.length>1?<Pressable accessibilityRole="button" onPress={()=>setAllFarms(x=>!x)} style={[styles.allFarmsToggle,allFarms&&styles.allFarmsSelected]}><Text style={[styles.allFarmsText,allFarms&&styles.allFarmsTextSelected]}>{allFarms?t('home.singleFarm'):t('home.allFarms')}</Text></Pressable>:null}
    {activeFarm || allFarms ? <>
      <Text style={styles.sectionTitle}>{t('home.overview')}</Text>
      {loading && !stats ? <ActivityIndicator color={colors.primary} /> : <View style={styles.grid}>{overview.map(([label,value])=><StatCard key={label} label={label} value={value} />)}</View>}
      <View style={styles.quickRow}><Quick icon={CalendarDays} label={t('analytics.addCollection')} onPress={()=>router.push('/(tabs)/collection')} /><Quick icon={Sprout} label={t('analytics.addLabourer')} onPress={()=>router.push('/(tabs)/labourers')} /><Quick icon={Wallet} label={t('analytics.makePayment')} onPress={()=>router.push('/(tabs)/payments')} /></View>
      <View style={styles.sectionLine}><Text style={styles.sectionTitle}>{t('analytics.daily')}</Text><ChartNoAxesCombined color={colors.primary} size={19}/></View>
      <View style={styles.panel}>{daily.length ? daily.map((item)=><View key={item.label} style={styles.barRow}><Text style={styles.barLabel}>{item.label.slice(5)}</Text><View style={styles.barTrack}><View style={[styles.bar,{width:`${Math.max(3,Math.round(item.weight_grams/Math.max(...daily.map(x=>x.weight_grams),1)*100))}%`}]} /></View><Text style={styles.barValue}>{kg(item.weight_grams)}</Text></View>) : <Text style={styles.emptyText}>{t('analytics.noData')}</Text>}</View>
      <Text style={styles.sectionTitle}>{t('analytics.monthly')}</Text>
      <View style={styles.panel}>{monthly.length ? monthly.map((item)=><View key={item.label} style={styles.barRow}><Text style={styles.barLabel}>{item.label}</Text><View style={styles.barTrack}><View style={[styles.bar,{width:`${Math.max(3,Math.round(item.weight_grams/Math.max(...monthly.map(x=>x.weight_grams),1)*100))}%`,backgroundColor:colors.accent}]} /></View><Text style={styles.barValue}>{kg(item.weight_grams)}</Text></View>) : <Text style={styles.emptyText}>{t('analytics.noData')}</Text>}</View>
      <Text style={styles.sectionTitle}>{t('analytics.top')}</Text>
      <View style={styles.panel}>{top.length ? top.map((worker,index)=><View key={worker.labourer_id} style={styles.listRow}><Text style={styles.rank}>{index+1}</Text><Text style={styles.listName}>{worker.full_name}</Text><Text style={styles.listAmount}>{kg(worker.weight_grams)} kg</Text></View>) : <Text style={styles.emptyText}>{t('analytics.noData')}</Text>}</View>
      <View style={styles.sectionLine}><Text style={styles.sectionTitle}>{t('analytics.recent')}</Text>{allFarms?null:<Pressable onPress={()=>router.push('/collection-history')}><ArrowUpRight color={colors.primary} size={20}/></Pressable>}</View>
      <View style={styles.panel}>{recent.length ? recent.map((day)=><Pressable key={day.id} disabled={allFarms} onPress={()=>router.push({pathname:'/(tabs)/collection',params:{date:day.collection_date}})} style={styles.listRow}><Text style={styles.listName}>{day.collection_date}</Text><Text style={styles.listAmount}>{kg(day.total_weight_grams)} kg</Text></Pressable>) : <Text style={styles.emptyText}>{t('analytics.noData')}</Text>}</View>
      <Pressable style={styles.analyticsLink} onPress={()=>router.push('/analytics')}><ChartNoAxesCombined color={colors.primary} size={19}/><Text style={styles.analyticsLinkText}>{t('analytics.title')}</Text><ArrowUpRight color={colors.muted} size={18}/></Pressable>
    </> : <View style={styles.emptyPanel}><Sprout color={colors.primary} size={25}/><Text style={styles.emptyText}>{t('home.getStartedBody')}</Text><Pressable onPress={()=>router.push('/farms')}><Text style={styles.analyticsLinkText}>{t('farm.add')}</Text></Pressable></View>}
    <Text style={styles.footer}>{t('home.offlineReady')}</Text>
  </ScrollView>;
}

function Quick({icon:Icon,label,onPress}:{icon:typeof Sprout;label:string;onPress:()=>void}) { return <Pressable onPress={onPress} style={styles.quick}><Icon color={colors.primary} size={19}/><Text style={styles.quickText}>{label}</Text></Pressable>; }
const styles=StyleSheet.create({
  page:{flex:1,backgroundColor:colors.background},content:{padding:20,paddingTop:58,paddingBottom:34},
  workspaceBanner:{flexDirection:'row',alignItems:'center',gap:11,backgroundColor:colors.primarySoft,borderRadius:14,padding:13,marginTop:16},workspaceLabel:{color:colors.muted,fontSize:10,fontWeight:'700'},workspaceName:{color:colors.text,fontSize:14,fontWeight:'800',marginTop:2},farmPicker:{flexDirection:'row',alignItems:'center',backgroundColor:colors.surface,borderRadius:16,padding:14,borderWidth:1,borderColor:colors.border,marginTop:20},farmIcon:{width:42,height:42,borderRadius:13,backgroundColor:colors.primarySoft,alignItems:'center',justifyContent:'center',marginRight:12},farmLabel:{color:colors.muted,fontSize:11,marginBottom:3},farmName:{color:colors.text,fontSize:16,fontWeight:'700'},chevron:{color:colors.muted,fontSize:28,marginLeft:8,marginTop:-4},allFarmsToggle:{alignSelf:'flex-start',borderRadius:18,borderWidth:1,borderColor:colors.border,backgroundColor:colors.surface,paddingVertical:8,paddingHorizontal:12,marginTop:9},allFarmsSelected:{borderColor:colors.primary,backgroundColor:colors.primarySoft},allFarmsText:{fontSize:11,color:colors.muted,fontWeight:'700'},allFarmsTextSelected:{color:colors.primary},
  sectionTitle:{color:colors.text,fontSize:17,fontWeight:'800',marginTop:23,marginBottom:12},sectionLine:{flexDirection:'row',alignItems:'center',justifyContent:'space-between'},grid:{flexDirection:'row',flexWrap:'wrap',gap:10},quickRow:{flexDirection:'row',gap:8,marginTop:14},quick:{flex:1,minHeight:72,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,borderRadius:14,padding:10,justifyContent:'center',gap:7},quickText:{color:colors.text,fontSize:11,fontWeight:'700'},
  panel:{backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,borderRadius:15,paddingHorizontal:13,paddingVertical:7},barRow:{flexDirection:'row',alignItems:'center',minHeight:34,gap:8},barLabel:{width:45,color:colors.muted,fontSize:10},barTrack:{flex:1,height:8,backgroundColor:colors.background,borderRadius:8,overflow:'hidden'},bar:{height:8,backgroundColor:colors.primary,borderRadius:8},barValue:{width:44,textAlign:'right',color:colors.text,fontSize:10,fontWeight:'700'},
  listRow:{minHeight:43,borderBottomWidth:1,borderBottomColor:colors.border,flexDirection:'row',alignItems:'center'},rank:{width:26,color:colors.primary,fontWeight:'800'},listName:{flex:1,color:colors.text,fontSize:13,fontWeight:'600'},listAmount:{color:colors.primary,fontWeight:'800',fontSize:12},emptyText:{color:colors.muted,fontSize:12,paddingVertical:12,lineHeight:18},emptyPanel:{alignItems:'center',gap:13,backgroundColor:colors.surface,borderRadius:16,padding:22,marginTop:20},analyticsLink:{flexDirection:'row',alignItems:'center',gap:10,backgroundColor:colors.primarySoft,borderRadius:14,padding:14,marginTop:18},analyticsLinkText:{flex:1,color:colors.primary,fontWeight:'800'},footer:{color:colors.muted,textAlign:'center',fontSize:11,marginTop:20},
});
