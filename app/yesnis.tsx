import { useCallback, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { DateField } from '@/src/components/DateField';
import { PageHeader } from '@/src/components/PageHeader';
import { createYesni, listYesnis } from '@/src/features/collection/repository';
import { useFarmStore } from '@/src/features/farms/store';
import { colors } from '@/src/theme/colors';
import { useSyncedDataRevision } from '@/src/features/sync/revision';

type YesniRow=Awaited<ReturnType<typeof listYesnis>>[number];
function today(){const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;}
export default function YesnisScreen(){
  const syncRevision=useSyncedDataRevision();
  const {t}=useTranslation();const router=useRouter();const {activeFarmId,farms}=useFarmStore();const farm=farms.find(x=>x.id===activeFarmId);
  const [rows,setRows]=useState<YesniRow[]>([]);const [start,setStart]=useState(today());const [name,setName]=useState('');
  const refresh=useCallback(async()=>{if(activeFarmId)setRows(await listYesnis(activeFarmId));else setRows([]);},[activeFarmId]);
  useFocusEffect(useCallback(()=>{void refresh();},[refresh,syncRevision]));
  const add=async()=>{if(!activeFarmId)return;try{await createYesni(activeFarmId,start,name);setName('');await refresh();}catch{Alert.alert(t('yesni.title'),t('yesni.saveError'));}};
  return <ScrollView style={s.page} contentContainerStyle={s.content}>
    <PageHeader eyebrow={t('home.eyebrow')} title={t('yesni.title')} action="/settings"/>
    <Text style={s.subtitle}>{farm?.name??t('collection.noFarm')}</Text>
    <View style={s.card}><Text style={s.stat}>{t('yesni.total')}: {(rows.reduce((sum,y)=>sum+y.total_weight_grams,0)/1000).toLocaleString(undefined,{maximumFractionDigits:2})} kg</Text></View>
    <View style={s.form}><Text style={s.label}>{t('yesni.name')}</Text><TextInput value={name} onChangeText={setName} placeholder={t('yesni.namePlaceholder')} placeholderTextColor={colors.muted} style={s.input}/><DateField label={t('yesni.startDate')} value={start} onChange={setStart}/><Pressable onPress={()=>void add()} disabled={!activeFarmId} style={s.button}><Text style={s.buttonText}>{t('yesni.add')}</Text></Pressable></View>
    {rows.map(y=><Pressable accessibilityRole="button" onPress={()=>router.push({pathname:'/yesni-report',params:{yesniId:y.id}})} key={y.id} style={s.card}><Text style={s.title}>{y.name}</Text><Text style={s.line}>{y.start_date} – {y.end_date??t('yesni.ongoing')}</Text><View style={s.stats}><Text style={s.stat}>{t('yesni.totalCotton')}: {(y.total_weight_grams/1000).toLocaleString(undefined,{maximumFractionDigits:2})} kg</Text><Text style={s.stat}>{t('yesni.totalEarnings')}: ₹{(y.total_earnings_paise/100).toLocaleString()}</Text></View><Text style={s.line}>{t('yesni.days')}: {y.day_count} · {t('yesni.report')}</Text></Pressable>)}
    {!rows.length?<Text style={s.empty}>{t('yesni.empty')}</Text>:null}
  </ScrollView>;
}
const s=StyleSheet.create({page:{flex:1,backgroundColor:colors.background},content:{padding:20,paddingTop:58,paddingBottom:36},subtitle:{fontSize:12,color:colors.muted,marginTop:8},form:{backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,borderRadius:15,padding:14,marginTop:17,gap:10},label:{fontSize:12,fontWeight:'700',color:colors.text},input:{minHeight:46,borderWidth:1,borderColor:colors.border,borderRadius:11,paddingHorizontal:12,color:colors.text},button:{minHeight:48,borderRadius:12,backgroundColor:colors.primary,alignItems:'center',justifyContent:'center'},buttonText:{color:'#fff',fontWeight:'800'},card:{backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,borderRadius:15,padding:15,marginTop:12},title:{fontSize:16,fontWeight:'800',color:colors.text},line:{fontSize:12,color:colors.muted,marginTop:6},stats:{marginTop:13,gap:5},stat:{fontSize:13,color:colors.text,fontWeight:'700'},empty:{color:colors.muted,marginTop:18,padding:13}});
