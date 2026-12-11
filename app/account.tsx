import { useCallback, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { Field } from '@/src/components/Field';
import { PageHeader } from '@/src/components/PageHeader';
import { PrimaryButton } from '@/src/components/PrimaryButton';
import { getSyncStatus, syncNow } from '@/src/features/sync/repository';
import type { SyncStatus } from '@/src/features/sync/repository';
import { supabase } from '@/src/services/supabase';
import { colors } from '@/src/theme/colors';

export default function AccountScreen(){
  const {t}=useTranslation();const router=useRouter();const [email,setEmail]=useState('');const [password,setPassword]=useState('');const [signUp,setSignUp]=useState(false);const [busy,setBusy]=useState(false);const [message,setMessage]=useState('');const [status,setStatus]=useState<SyncStatus|null>(null);
  const refresh=useCallback(async()=>{setStatus(await getSyncStatus());},[]);
  useFocusEffect(useCallback(()=>{void refresh();if(!supabase)return;const {data:{subscription}}=supabase.auth.onAuthStateChange(()=>{setTimeout(()=>void refresh(),0);});return()=>subscription.unsubscribe();},[refresh]));
  const authenticate=async()=>{
    if(!supabase)return;setBusy(true);setMessage('');
    try{
      const result=signUp?await supabase.auth.signUp({email:email.trim(),password}):await supabase.auth.signInWithPassword({email:email.trim(),password});
      if(result.error)throw result.error;
      if(signUp&&!result.data.session){setMessage(t('cloud.verify'));await refresh();}
      else if(!signUp){
        // Authentication is complete independently of cloud data sync. A new
        // user has no workspace yet, so syncing here can fail and make the UI
        // look signed out even though Supabase accepted the credentials.
        const authSession=result.data.session;
        if(!authSession)throw new Error('Supabase accepted the login but returned no session. Check the email confirmation and password, then try again.');
        const {data:restored,error:restoreError}=await supabase.auth.setSession({access_token:authSession.access_token,refresh_token:authSession.refresh_token});
        if(restoreError)throw restoreError;
        if(!restored.session)throw new Error('The login succeeded, but this device could not save the session. Please try signing in again.');
        const latest=await getSyncStatus();
        if(!latest.signedIn)throw new Error('The login succeeded, but the saved session could not be read back on this device.');
        const signedInEmail=restored.session.user.email??email.trim();
        setStatus(latest);
        setMessage(t('cloud.signedIn',{email:signedInEmail}));
        if(router.canGoBack())router.back();
      }else await refresh();
    }catch(error){Alert.alert(t('cloud.title'),errorText(error));}
    finally{setBusy(false);}
  };
  const sync=async()=>{setBusy(true);setMessage('');try{const result=await syncNow();setMessage(`${t('cloud.synced',result)}${result.error?`\n${result.error}`:''}`);}catch(error){setMessage(errorText(error));}finally{await refresh();setBusy(false);}};
  const signOut=async()=>{if(!supabase)return;setBusy(true);try{const {error}=await supabase.auth.signOut();if(error)throw error;await refresh();}catch(error){Alert.alert(t('cloud.title'),errorText(error));}finally{setBusy(false);}};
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
function errorText(error:unknown):string{
  if(error instanceof Error)return error.message;
  if(error&&typeof error==='object'){
    const value=error as {message?:unknown;details?:unknown;hint?:unknown;code?:unknown};
    const parts=[value.message,value.details,value.hint,value.code?`Code: ${value.code}`:undefined].filter((part):part is string=>typeof part==='string'&&part.length>0);
    if(parts.length)return [...new Set(parts)].join('\n');
  }
  return 'Authentication failed. Please check your account details and try again.';
}
const styles=StyleSheet.create({page:{flex:1,backgroundColor:colors.background},content:{padding:20,paddingTop:36,paddingBottom:35},panel:{backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,borderRadius:16,padding:15,marginTop:22},label:{fontSize:15,fontWeight:'800',color:colors.text,marginBottom:9},body:{fontSize:13,color:colors.muted,lineHeight:19},statusRow:{minHeight:40,borderTopWidth:1,borderTopColor:colors.border,marginTop:8,paddingTop:9,flexDirection:'row',justifyContent:'space-between',alignItems:'center'},value:{fontSize:12,fontWeight:'700',color:colors.text},error:{fontSize:11,color:colors.danger,marginTop:8},success:{fontSize:12,color:colors.primary,marginVertical:12},link:{fontSize:12,color:colors.primary,fontWeight:'700',textAlign:'center',padding:13}});
