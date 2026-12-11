import { useCallback,useState } from 'react';
import { ScrollView,StyleSheet,Text,View } from 'react-native';
import { useFocusEffect,useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { PageHeader } from '@/src/components/PageHeader';
import { getYesniReport } from '@/src/features/collection/repository';
import { useFarmStore } from '@/src/features/farms/store';
import { colors } from '@/src/theme/colors';
import { useSyncedDataRevision } from '@/src/features/sync/revision';
type Report=NonNullable<Awaited<ReturnType<typeof getYesniReport>>>;
export default function YesniReportScreen(){
  const syncRevision=useSyncedDataRevision();
  const {t}=useTranslation();const {yesniId}=useLocalSearchParams<{yesniId:string}>();const {activeFarmId}=useFarmStore();const [report,setReport]=useState<Report|null>(null);
  const load=useCallback(async()=>{if(activeFarmId&&yesniId)setReport(await getYesniReport(activeFarmId,yesniId));},[activeFarmId,yesniId]);useFocusEffect(useCallback(()=>{void load();},[load,syncRevision]));
  return <ScrollView style={s.page} contentContainerStyle={s.body}><PageHeader eyebrow={t('home.eyebrow')} title={report?.yesni.name??t('yesni.report')} action="/settings"/>
    {report?<><Text style={s.sub}>{report.yesni.start_date} – {report.yesni.end_date??t('yesni.ongoing')}</Text><View style={s.card}><Text style={s.metric}>{t('yesni.totalCotton')}: {(report.totals.weight_grams/1000).toLocaleString(undefined,{maximumFractionDigits:2})} kg</Text><Text style={s.metric}>{t('yesni.totalEarnings')}: ₹{(report.totals.earnings_paise/100).toLocaleString()}</Text></View>
    <Text style={s.heading}>{t('yesni.labourer')}</Text>{report.labourers.map(x=><View key={x.labourer_id} style={s.row}><Text style={s.name}>{x.labourer_name}</Text><Text style={s.value}>{(x.weight_grams/1000).toFixed(2)} kg · ₹{(x.earnings_paise/100).toFixed(2)}</Text></View>)}
    <Text style={s.heading}>{t('yesni.date')}</Text>{report.days.map(d=><View key={d.collection_date} style={s.row}><Text style={s.name}>{d.collection_date}</Text><Text style={s.value}>{(d.total_weight_grams/1000).toFixed(2)} kg · ₹{(d.earnings_paise/100).toFixed(2)}</Text></View>)}</>:null}
  </ScrollView>;
}
const s=StyleSheet.create({page:{flex:1,backgroundColor:colors.background},body:{padding:20,paddingTop:58,paddingBottom:32},sub:{color:colors.muted,marginTop:8},card:{backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,borderRadius:14,padding:14,marginTop:14,gap:9},metric:{fontSize:14,fontWeight:'800',color:colors.text},heading:{fontSize:17,fontWeight:'800',color:colors.text,marginTop:24,marginBottom:8},row:{minHeight:48,flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:12,borderBottomWidth:1,borderBottomColor:colors.border},name:{flex:1,color:colors.text,fontWeight:'600'},value:{color:colors.primary,fontSize:12,fontWeight:'700'}});
