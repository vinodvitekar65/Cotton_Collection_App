import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { PageHeader } from '@/src/components/PageHeader';
import { getLabourerFarmLedger } from '@/src/features/farms/repository';
import { useFarmStore } from '@/src/features/farms/store';
import { useSyncedDataRevision } from '@/src/features/sync/revision';
import { colors } from '@/src/theme/colors';

const rupees=(paise:number)=>`₹${(paise/100).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2})}`;
const kg=(grams:number)=>`${(grams/1000).toLocaleString('en-IN',{maximumFractionDigits:3})} kg`;

export default function LabourerProfileScreen(){
  const {t}=useTranslation();
  const params=useLocalSearchParams<{labourerId?:string;farmId?:string}>();
  const {farms}=useFarmStore();
  const revision=useSyncedDataRevision();
  const [ledger,setLedger]=useState<Awaited<ReturnType<typeof getLabourerFarmLedger>>>(null);
  const farmId=String(params.farmId??'');
  const labourerId=String(params.labourerId??'');
  const farm=farms.find(item=>item.id===farmId);
  const load=useCallback(async()=>{if(farmId&&labourerId)setLedger(await getLabourerFarmLedger(farmId,labourerId));},[farmId,labourerId]);
  useFocusEffect(useCallback(()=>{void load();},[load,revision]));
  return <ScrollView style={s.page} contentContainerStyle={s.content}>
    <PageHeader eyebrow={farm?.name??'KAPUS'} title={ledger?.labourer.full_name??t('worker.profile')} action="/settings" />
    {!ledger?<Text style={s.muted}>{t('worker.noProfile')}</Text>:<>
      <Text style={s.subtitle}>{ledger.labourer.mobile_number??t('worker.noMobile')} · {t('worker.joining')}: {ledger.labourer.joining_date}</Text>
      <View style={s.metrics}>
        <Metric label={t('worker.totalCotton')} value={kg(ledger.totals.weight_grams)} />
        <Metric label={t('worker.workingDays')} value={String(ledger.workingDays)} />
        <Metric label={t('worker.averagePerDay')} value={kg(ledger.averageGramsPerDay)} />
        <Metric label={t('worker.totalEarnings')} value={rupees(ledger.totals.earnings_paise)} />
        <Metric label={t('worker.totalPaid')} value={rupees(ledger.totals.paid_paise)} />
        <Metric label={t('worker.pendingBalance')} value={rupees(ledger.totals.pending_paise)} />
      </View>
      <Text style={s.sectionTitle}>{t('worker.collectionHistory')}</Text>
      {ledger.days.length?ledger.days.map((day,index)=><View key={`${day.collection_date}-${index}`} style={s.card}>
        <View style={s.row}><Text style={s.heading}>{day.collection_date}</Text><Text style={s.status}>{t(`worker.${day.payment_status==='paid'?'full':day.payment_status}`)}</Text></View>
        <View style={s.row}><Text style={s.muted}>{t('worker.cotton')}</Text><Text style={s.value}>{kg(day.weight_grams)}</Text></View>
        <View style={s.row}><Text style={s.muted}>{t('worker.rate')}</Text><Text style={s.value}>{rupees(day.rate_per_kg_paise)}/kg</Text></View>
        <View style={s.row}><Text style={s.muted}>{t('worker.earnings')}</Text><Text style={s.value}>{rupees(day.earnings_paise)}</Text></View>
        <View style={s.row}><Text style={s.muted}>{t('worker.paid')}</Text><Text style={s.value}>{rupees(day.paid_paise)}</Text></View>
        <View style={s.row}><Text style={s.muted}>{t('worker.pending')}</Text><Text style={s.value}>{rupees(day.pending_paise)}</Text></View>
      </View>):<Text style={s.muted}>{t('worker.noCollection')}</Text>}
      <Text style={s.sectionTitle}>{t('worker.paymentHistory')}</Text>
      {ledger.payments.length?ledger.payments.map((payment,index)=><View key={`${payment.payment_date}-${index}`} style={s.card}>
        <View style={s.row}><Text style={s.heading}>{payment.payment_date}</Text><Text style={s.value}>{payment.reverses_payment_id?`−${rupees(payment.amount_paise)}`:rupees(payment.amount_paise)}</Text></View>
        <Text style={s.muted}>{t(`payment.method${payment.method==='cash'?'Cash':payment.method==='upi'?'Upi':'Other'}`)}{payment.transaction_reference?` · ${payment.transaction_reference}`:''}</Text>
      </View>):<Text style={s.muted}>{t('worker.noPayments')}</Text>}
    </>}
  </ScrollView>;
}
function Metric({label,value}:{label:string;value:string}){return <View style={s.metric}><Text style={s.metricLabel}>{label}</Text><Text style={s.metricValue}>{value}</Text></View>;}
const s=StyleSheet.create({page:{flex:1,backgroundColor:colors.background},content:{padding:20,paddingTop:32,paddingBottom:36},subtitle:{color:colors.muted,fontSize:13,marginVertical:10},metrics:{flexDirection:'row',flexWrap:'wrap',gap:9,marginTop:12},metric:{width:'48%',minHeight:82,backgroundColor:colors.surface,borderColor:colors.border,borderWidth:1,borderRadius:14,padding:12,justifyContent:'space-between'},metricLabel:{color:colors.muted,fontSize:11},metricValue:{color:colors.text,fontSize:17,fontWeight:'800'},sectionTitle:{color:colors.text,fontSize:18,fontWeight:'800',marginTop:24,marginBottom:2},card:{backgroundColor:colors.surface,borderColor:colors.border,borderWidth:1,borderRadius:14,padding:14,marginTop:10,gap:9},row:{flexDirection:'row',justifyContent:'space-between',alignItems:'center'},heading:{color:colors.text,fontWeight:'800',fontSize:14},value:{color:colors.text,fontSize:13,fontWeight:'700'},status:{color:colors.primary,fontWeight:'700',fontSize:12},muted:{color:colors.muted,fontSize:12}});
