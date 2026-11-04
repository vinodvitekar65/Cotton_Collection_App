import { useCallback, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { Field } from '@/src/components/Field';
import { PageHeader } from '@/src/components/PageHeader';
import { PrimaryButton } from '@/src/components/PrimaryButton';
import { getSyncStatus, syncNow } from '@/src/features/sync/repository';
import type { SyncStatus } from '@/src/features/sync/repository';
import { supabase } from '@/src/services/supabase';
import { colors } from '@/src/theme/colors';

export default function AccountScreen(){
  const {t}=useTranslation();const [email,setEmail]=useState('');const [password,setPassword]=useState('');const [signUp,setSignUp]=useState(false);const [busy,setBusy]=useState(false);const [message,setMessage]=useState('');const [status,setStatus]=useState<SyncStatus|null>(null);
  const refresh=useCallback(async()=>{setStatus(await getSyncStatus());},[]);
  useFocusEffect(useCallback(()=>{void refresh();if(!supabase)return;const {data:{subscription}}=supabase.auth.onAuthStateChange(()=>{setTimeout(()=>void refresh(),0);});return()=>subscription.unsubscribe();},[refresh]));
  const authenticate=async()=>{
    if(!supabase)return;setBusy(true);setMessage('');
    try{
      const result=signUp?await supabase.auth.signUp({email:email.trim(),password}):await supabase.auth.signInWithPassword({email:email.trim(),password});
      if(result.error)throw result.error;
      if(signUp&&!result.data.session)setMessage(t('cloud.verify'));
      else if(!signUp){const result=await syncNow();Alert.alert(t('cloud.title'),t('cloud.synced',result));}
      await refresh();
    }catch(error){Alert.alert(t('cloud.title'),error instanceof Error?error.message:t('cloud.syncError'));}
    finally{setBusy(false);}
  };
  const sync=async()=>{setBusy(true);setMessage('');try{const result=await syncNow();setMessage(t('cloud.synced',result));}catch(error){setMessage(error instanceof Error?error.message:t('cloud.syncError'));}finally{await refresh();setBusy(false);}};
  const signOut=async()=>{if(!supabase)return;setBusy(true);try{const {error}=await supabase.auth.signOut();if(error)throw error;await refresh();}catch(error){Alert.alert(t('cloud.title'),error instanceof Error?error.message:t('cloud.syncError'));}finally{setBusy(false);}};
  return <ScrollView style={styles.page} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
    <PageHeader eyebrow="KAPUS" title={t('cloud.title')} action="/settings"/>
    {!status?.configured?<View style={styles.panel}><Text style={styles.label}>{t('cloud.setup')}</Text><Text style={styles.body}>{t('cloud.notConfigured')}</Text></View>:status.signedIn?<>
      <View style={styles.panel}><Text style={styles.body}>{t('cloud.signedIn',{email:status.email||email})}</Text><StatusRow label={t('cloud.pending')} value={String(status.pending)}/><StatusRow label={t('cloud.failedCount')} value={String(status.failed)}/><StatusRow label={t('cloud.lastSync')} value={status.lastSyncedAt?new Date(status.lastSyncedAt).toLocaleString():t('cloud.never')}/>{status.lastError?<Text style={styles.error}>{status.lastError}</Text>:null}</View>
      {message?<Text style={styles.success}>{message}</Text>:null}<PrimaryButton title={busy?'…':t('cloud.syncNow')} onPress={()=>void sync()} disabled={busy}/><View style={{marginTop:10}}><PrimaryButton title={t('cloud.signOut')} onPress={()=>void signOut()} secondary disabled={busy}/></View>
    </>:<>
      <View style={styles.panel}><Text style={styles.body}>{t('cloud.noSession')}</Text><Field label={t('cloud.email')} value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email"/><Field label={t('cloud.password')} value={password} onChangeText={setPassword} secureTextEntry autoComplete={signUp?'new-password':'password'}/>
        <PrimaryButton title={busy?'…':t(signUp?'cloud.signUp':'cloud.signIn')} onPress={()=>void authenticate()} disabled={busy||!email.trim()||password.length<8}/>
        <Text accessibilityRole="button" onPress={()=>setSignUp(value=>!value)} style={styles.link}>{t(signUp?'cloud.switchMode':'cloud.switchSignUp')}</Text>
      </View>
      {message?<Text style={styles.success}>{message}</Text>:null}
    </>}
  </ScrollView>;
}
function StatusRow({label,value}:{label:string;value:string}){return <View style={styles.statusRow}><Text style={styles.body}>{label}</Text><Text style={styles.value}>{value}</Text></View>;}
const styles=StyleSheet.create({page:{flex:1,backgroundColor:colors.background},content:{padding:20,paddingTop:36,paddingBottom:35},panel:{backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,borderRadius:16,padding:15,marginTop:22},label:{fontSize:15,fontWeight:'800',color:colors.text,marginBottom:9},body:{fontSize:13,color:colors.muted,lineHeight:19},statusRow:{minHeight:40,borderTopWidth:1,borderTopColor:colors.border,marginTop:8,paddingTop:9,flexDirection:'row',justifyContent:'space-between',alignItems:'center'},value:{fontSize:12,fontWeight:'700',color:colors.text},error:{fontSize:11,color:colors.danger,marginTop:8},success:{fontSize:12,color:colors.primary,marginVertical:12},link:{fontSize:12,color:colors.primary,fontWeight:'700',textAlign:'center',padding:13}});
