import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system/legacy';
import * as XLSX from 'xlsx';

import { DateField } from '@/src/components/DateField';
import { PageHeader } from '@/src/components/PageHeader';
import { PrimaryButton } from '@/src/components/PrimaryButton';
import { getCollectionReport, getPaymentReport, type PaymentReportRow, type ReportKind } from '@/src/features/analytics/reportRepository';
import { listSeasons } from '@/src/features/farms/repository';
import { useFarmStore } from '@/src/features/farms/store';
import { colors } from '@/src/theme/colors';
import { useSyncedDataRevision } from '@/src/features/sync/revision';

type Row=Record<string,string|number|null>;
function isoToday(){const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;}
function monthStart(){const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-01`;}
function weekStart(){const d=new Date();d.setDate(d.getDate()-6);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;}
function esc(v:unknown){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]??c));}
const kinds:ReportKind[]=['daily','weekly','monthly','farm','labourer','payment','pending','seasonal'];

export default function ReportsScreen(){
  const syncRevision=useSyncedDataRevision();
  const {t}=useTranslation();const {activeFarmId,farms}=useFarmStore();const farm=farms.find(x=>x.id===activeFarmId);
  const [kind,setKind]=useState<ReportKind>('daily');const [from,setFrom]=useState(isoToday());const [to,setTo]=useState(isoToday());const [rows,setRows]=useState<Row[]>([]);const [loading,setLoading]=useState(false);
  const load=useCallback(async()=>{if(!activeFarmId){setRows([]);return;}setLoading(true);try{
    if(kind==='payment'||kind==='pending'){
      const data=await getPaymentReport(activeFarmId,from,to,kind==='pending');
      const formatted=data.map((x)=>('earnings_paise'in x?{[t('reports.cols.labourer')]:x.labourer,[t('reports.cols.earnings')]:x.earnings_paise/100,[t('reports.cols.paid')]:x.paid_paise/100,[t('reports.cols.pending')]:x.pending_paise/100}:{[t('reports.cols.date')]:x.date,[t('reports.cols.labourer')]:x.labourer,[t('reports.cols.amount')]:x.amount_paise/100,[t('reports.cols.method')]:x.method,[t('reports.cols.reference')]:x.reference,[t('reports.cols.reversal')]:x.reverses,[t('reports.cols.notes')]:x.notes}) as Row);
      if(formatted.length){const total:Row={[t('reports.cols.labourer')]:t('reports.cols.total')};for(const key of Object.keys(formatted[0]))if(typeof formatted[0][key]==='number')total[key]=formatted.reduce((sum,row)=>sum+Number(row[key]??0),0);setRows([...formatted,total]);}else setRows([]);
    }else{
      const data=await getCollectionReport(activeFarmId,from,to,kind);
      const formatted=data.map(x=>({[t('reports.cols.date')]:x.date,[t('reports.cols.season')]:x.season,[t('reports.cols.labourer')]:x.labourer,[t('reports.cols.weight')]:x.weight_grams/1000,[t('reports.cols.rate')]:x.rate_per_kg_paise/100,[t('reports.cols.earnings')]:x.earnings_paise/100,[t('reports.cols.paid')]:x.paid_paise/100,[t('reports.cols.pending')]:x.pending_paise/100,[t('reports.cols.notes')]:x.notes}));
      if(formatted.length){const total:Row={[t('reports.cols.labourer')]:t('reports.cols.total')};for(const key of Object.keys(formatted[0]))if(typeof formatted[0][key]==='number')total[key]=formatted.reduce((sum,row)=>sum+Number(row[key]??0),0);setRows([...formatted,total]);}else setRows([]);
    }
  }catch{Alert.alert(t('reports.title'),t('reports.failed'));}finally{setLoading(false);}},[activeFarmId,from,to,kind,t]);
  useFocusEffect(useCallback(()=>{void load();},[load,syncRevision]));
  const title=t(`reports.${kind}`);
  const selectKind=async(next:ReportKind)=>{
    setKind(next);const end=isoToday();let start=monthStart();
    if(next==='daily')start=end;else if(next==='weekly')start=weekStart();else if(next==='farm')start='1900-01-01';
    if(next==='seasonal'&&activeFarmId){const seasons=await listSeasons(activeFarmId);const season=seasons.find(x=>x.is_active)??seasons[0];if(season){setFrom(season.start_date);setTo(season.end_date);return;}}
    setFrom(start);setTo(end);
  };
  const share=async(type:'pdf'|'xlsx')=>{
    if(!rows.length||!farm)return;try{
      const safeFarm=farm.name.replace(/[^\p{L}\p{N}-]+/gu,'-');const stamp=isoToday();
      if(type==='pdf'){
        const headers=Object.keys(rows[0]);const period=kind==='pending'?t('reports.asOf',{date:isoToday()}):`${from} – ${to}`;const html=`<!doctype html><html><head><meta charset="utf-8"><style>body{font-family:Arial,sans-serif;color:#17231b;padding:24px}h1{font-size:20px}p{color:#53645a}table{width:100%;border-collapse:collapse;font-size:10px}th,td{border:1px solid #dce4de;padding:6px;text-align:left}th{background:#e8f2ec}tfoot{font-weight:bold}</style></head><body><h1>${esc(title)}</h1><p>${esc(farm.name)} · ${esc(period)}</p><table><thead><tr>${headers.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${headers.map(h=>`<td>${esc(row[h])}</td>`).join('')}</tr>`).join('')}</tbody></table></body></html>`;
        const result=await Print.printToFileAsync({html});if(await Sharing.isAvailableAsync())await Sharing.shareAsync(result.uri,{mimeType:'application/pdf',dialogTitle:title});
      }else{
        const sheet=XLSX.utils.json_to_sheet(rows);const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,sheet,'Report');
        const base64=XLSX.write(book,{type:'base64',bookType:'xlsx'});const uri=`${FileSystem.cacheDirectory}${safeFarm}-${kind}-${stamp}.xlsx`;
        await FileSystem.writeAsStringAsync(uri,base64,{encoding:FileSystem.EncodingType.Base64});if(await Sharing.isAvailableAsync())await Sharing.shareAsync(uri,{mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',dialogTitle:title});
      }
    }catch{Alert.alert(t('reports.title'),t('reports.failed'));}
  };
  return <ScrollView style={styles.page} contentContainerStyle={styles.content}>
    <PageHeader eyebrow={t('home.eyebrow')} title={t('reports.title')} action="/settings"/>
    <Text style={styles.farm}>{farm?.name??t('collection.noFarm')}</Text>
    <View style={styles.kinds}>{kinds.map(key=><Pressable key={key} onPress={()=>void selectKind(key)} style={[styles.kind,kind===key&&styles.selected]}><Text style={[styles.kindText,kind===key&&styles.selectedText]}>{t(`reports.${key}`)}</Text></Pressable>)}</View>
    {kind==='pending'?null:<View style={styles.dates}><DateField label={t('reports.from')} value={from} onChange={setFrom}/><DateField label={t('reports.to')} value={to} onChange={setTo}/></View>}
    <PrimaryButton title={t('reports.generate')} onPress={()=>void load()} disabled={loading||!activeFarmId}/>
    {loading?<ActivityIndicator color={colors.primary} style={{marginTop:18}}/>:null}{rows.length?<>
      <Text style={styles.resultTitle}>{title} · {rows.length}</Text>
      <ScrollView horizontal style={styles.tableScroll}><View><View style={[styles.tableRow,styles.tableHead]}>{Object.keys(rows[0]).map(key=><Text key={key} style={[styles.cell,styles.headCell]}>{key}</Text>)}</View>{rows.slice(0,80).map((row,index)=><View key={index} style={styles.tableRow}>{Object.values(row).map((value,cell)=><Text key={cell} numberOfLines={1} style={styles.cell}>{value==null?'—':String(value)}</Text>)}</View>)}{rows.length>80?<Text style={styles.footnote}>PDF and Excel include all {rows.length} rows.</Text>:null}</View></ScrollView>
      <View style={styles.actions}><View style={{flex:1}}><PrimaryButton title={t('reports.pdf')} onPress={()=>void share('pdf')}/></View><View style={{flex:1}}><PrimaryButton title={t('reports.excel')} onPress={()=>void share('xlsx')} secondary/></View></View>
    </>:!loading?<Text style={styles.empty}>{activeFarmId?t('reports.empty'):t('collection.noFarm')}</Text>:null}
  </ScrollView>;
}
const styles=StyleSheet.create({page:{flex:1,backgroundColor:colors.background},content:{padding:20,paddingTop:58,paddingBottom:36},farm:{color:colors.muted,fontSize:12,marginTop:8},kinds:{flexDirection:'row',flexWrap:'wrap',gap:7,marginTop:16},kind:{paddingVertical:8,paddingHorizontal:10,borderRadius:18,borderWidth:1,borderColor:colors.border,backgroundColor:colors.surface},selected:{borderColor:colors.primary,backgroundColor:colors.primarySoft},kindText:{fontSize:11,color:colors.muted},selectedText:{color:colors.primary,fontWeight:'700'},dates:{marginTop:10},resultTitle:{color:colors.text,fontSize:16,fontWeight:'800',marginVertical:15},tableScroll:{marginTop:4,flexGrow:0},tableRow:{flexDirection:'row',minHeight:36,backgroundColor:colors.surface,borderBottomWidth:1,borderBottomColor:colors.border},tableHead:{backgroundColor:colors.primarySoft},cell:{width:115,padding:8,color:colors.text,fontSize:10},headCell:{fontWeight:'800',color:colors.primary},footnote:{fontSize:11,color:colors.muted,padding:8},actions:{flexDirection:'row',gap:10,marginTop:15},empty:{color:colors.muted,fontSize:13,backgroundColor:colors.surface,padding:15,borderRadius:14,marginTop:18}});
