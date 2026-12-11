import {useCallback,useState} from 'react';
import {Alert,Share,StyleSheet,Text,View} from 'react-native';
import {useFocusEffect,useRouter} from 'expo-router';
import {useTranslation} from 'react-i18next';
import {getDatabase} from '@/src/db/database';
import {Field} from '@/src/components/Field';
import {PageHeader} from '@/src/components/PageHeader';
import {PrimaryButton} from '@/src/components/PrimaryButton';
import {supabase} from '@/src/services/supabase';
import {syncNow} from '@/src/features/sync/repository';
import {notifySyncedDataChanged} from '@/src/features/sync/revision';
import {resolveAccountWorkspace} from '@/src/features/sync/workspace';
import {colors} from '@/src/theme/colors';

export default function WorkspaceScreen(){
 const {t}=useTranslation();const router=useRouter();const [name,setName]=useState('');const [code,setCode]=useState('');const [current,setCurrent]=useState('');const [busy,setBusy]=useState(false);const [signedIn,setSignedIn]=useState(false);
 const refresh=useCallback(async()=>{if(!supabase)return;const {data:sessionResult}=await supabase.auth.getSession();setSignedIn(Boolean(sessionResult.session));if(!sessionResult.session){setCurrent('');return;}try{const workspace=await resolveAccountWorkspace();if(workspace){setCurrent(workspace.name);return;}}catch(error){console.warn('[workspace] Could not resolve this signed-in account workspace.',error);}const db=await getDatabase();const savedName=await db.getFirstAsync<{value:string}>("SELECT value FROM app_settings WHERE key='workspace_name'");setCurrent(savedName?.value??'');},[]);
 useFocusEffect(useCallback(()=>{void refresh();if(!supabase)return;const {data:{subscription}}=supabase.auth.onAuthStateChange(()=>{setTimeout(()=>void refresh(),0);});return()=>subscription.unsubscribe();},[refresh]));
 const saveId=async(id:string,workspaceName:string)=>{const db=await getDatabase();const session=await supabase?.auth.getSession();const accountId=session?.data.session?.user.id;if(!accountId)throw new Error('Sign in again before connecting this workspace.');await db.withTransactionAsync(async()=>{await db.runAsync("INSERT INTO app_settings(key,value) VALUES('workspace_id',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=datetime('now')",id);await db.runAsync("INSERT INTO app_settings(key,value) VALUES('workspace_name',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=datetime('now')",workspaceName);await db.runAsync("INSERT INTO app_settings(key,value) VALUES('workspace_account_id',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=datetime('now')",accountId);});setCurrent(workspaceName);await refresh();};
 const create=async()=>{if(!supabase)return;if(!signedIn){Alert.alert(t('workspace.title'),t('workspace.signInRequired'));return;}setBusy(true);try{
   const {data,error}=await supabase.rpc('create_workspace',{workspace_name:name.trim()});if(error)throw error;
   const result=Array.isArray(data)?data[0]:data;
   if(!result?.workspace_id||!result?.joining_code)throw new Error('Workspace creation returned no joining code. Check that migration 0003_shared_workspace.sql was applied.');
   await saveId(result.workspace_id,name.trim());
   let syncWarning='';
   try{const result=await syncNow();notifySyncedDataChanged();if(result.error)syncWarning=`\n\nInitial sync has failed records: ${result.error}`;}catch(syncError){syncWarning=`\n\nInitial sync is pending: ${errorText(syncError)}`;}
   Alert.alert(t('workspace.created'),`${result.joining_code}${syncWarning}`,[{text:t('workspace.share'),onPress:()=>void Share.share({message:`${t('workspace.joinCode')}: ${result.joining_code}`})},{text:t('common.cancel')}]);
  }catch(e){Alert.alert(t('workspace.title'),errorText(e));}finally{setBusy(false);}};
 const join=async()=>{if(!supabase)return;if(!signedIn){Alert.alert(t('workspace.title'),t('workspace.signInRequired'));return;}setBusy(true);try{
   const {data,error}=await supabase.rpc('join_workspace',{joining_code:code.trim()});if(error)throw error;if(typeof data!=='string'||!data)throw new Error(`Joining code was accepted but returned an invalid workspace ID: ${JSON.stringify(data)}`);
   const workspaceResult=await supabase.from('workspaces').select('name').eq('id',data).maybeSingle();
   if(workspaceResult.error)throw workspaceResult.error;
   if(!workspaceResult.data?.name)throw new Error('The code was accepted, but this account cannot read the workspace. Reapply supabase/migrations/0003_shared_workspace.sql in the Supabase SQL Editor.');
   await saveId(data,workspaceResult.data.name);
   let message='';
   try{const result=await syncNow();notifySyncedDataChanged();message=`${t('cloud.synced',result)}${result.error?`\n${result.error}`:''}`;}
   catch(syncError){message=`Joined ${workspaceResult.data.name}, but initial sync failed: ${errorText(syncError)}`;}
   Alert.alert(t('workspace.title'),message,[{text:'OK',onPress:()=>router.replace('/(tabs)')}]);
  }catch(e){Alert.alert(t('workspace.title'),errorText(e));}finally{setBusy(false);}};
 return <View style={s.page}><PageHeader eyebrow="KAPUS" title={t('workspace.title')} action="/settings"/><Text style={s.current}>{current?`${t('workspace.current')}: ${current}`:t('workspace.noWorkspace')}</Text>{signedIn?<Text style={s.hint}>{t('workspace.sameAccount')}</Text>:null}
  {!signedIn?<View style={s.authPanel}><Text style={s.authText}>{t('workspace.signInRequired')}</Text><PrimaryButton title={t('cloud.signIn')} onPress={()=>router.push('/account')} disabled={!supabase}/></View>:null}
  <View style={s.panel}><Text style={s.heading}>{t('workspace.create')}</Text><Field label={t('workspace.name')} value={name} onChangeText={setName}/><PrimaryButton title={busy?'…':t('workspace.createAction')} onPress={()=>void create()} disabled={busy||!name.trim()||!supabase||!signedIn}/></View>
  <View style={s.panel}><Text style={s.heading}>{t('workspace.join')}</Text><Field label={t('workspace.joinCode')} value={code} onChangeText={setCode} autoCapitalize="characters"/><PrimaryButton title={busy?'…':t('workspace.joinAction')} onPress={()=>void join()} disabled={busy||code.trim().length<6||!supabase||!signedIn}/></View>
 </View>;
}
function errorText(error:unknown):string{
 if(typeof error==='string')return error;
 if(error&&typeof error==='object'){
  const value=error as {message?:unknown;details?:unknown;hint?:unknown;code?:unknown};
  const parts=[value.message,value.details,value.hint,value.code?`Code: ${value.code}`:undefined].filter((part):part is string=>typeof part==='string'&&part.length>0);
  if(parts.length)return [...new Set(parts)].join('\n');
  try{return JSON.stringify(error);}catch{return 'Unknown workspace error';}
 }
 return error instanceof Error?error.message:'Unknown workspace error';
}
const s=StyleSheet.create({page:{flex:1,backgroundColor:colors.background,padding:20,paddingTop:38},current:{color:colors.muted,fontSize:13,marginTop:13},hint:{color:colors.primaryDark,fontSize:12,lineHeight:17,marginTop:8},panel:{backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,borderRadius:15,padding:15,marginTop:15,gap:10},authPanel:{backgroundColor:colors.primarySoft,borderRadius:15,padding:15,marginTop:15,gap:10},authText:{color:colors.text,fontSize:13,lineHeight:19},heading:{fontSize:16,fontWeight:'800',color:colors.text}});
