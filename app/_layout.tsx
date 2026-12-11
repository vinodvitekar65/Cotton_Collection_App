import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, Text, View } from 'react-native';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import * as Network from 'expo-network';
import { useTranslation } from 'react-i18next';
import 'react-native-reanimated';

import { initializeDatabase } from '@/src/db/database';
import { colors } from '@/src/theme/colors';
import { supabase } from '@/src/services/supabase';
import { syncNow } from '@/src/features/sync/repository';
import { hasSelectedLanguage, languageReady, setAppLanguage } from '@/src/i18n';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const { t } = useTranslation();
  const [ready, setReady] = useState(false);
  const [startupFailed, setStartupFailed] = useState(false);
  const [startupError, setStartupError] = useState('');
  const [languageChosen,setLanguageChosen]=useState(false);
  const boot = useCallback(async () => {
    setReady(false);
    setStartupFailed(false);
    setStartupError('');
    try { await Promise.all([initializeDatabase(),languageReady]);setLanguageChosen(hasSelectedLanguage()); }
    catch (error) {
      const detail = error instanceof Error ? `${error.message}${error.cause instanceof Error ? `: ${error.cause.message}` : ''}` : String(error);
      console.error('[startup] Local database initialization failed', error);
      setStartupError(detail);
      setStartupFailed(true);
    }
    finally { setReady(true); }
  }, []);
  useEffect(() => { void boot(); }, [boot]);
  useEffect(() => { if (ready) SplashScreen.hideAsync(); }, [ready]);
  useEffect(() => {
    const client=supabase;
    if (!ready || !client) return;
    let connected = false;
    let channel:ReturnType<typeof client.channel>|undefined;
    let timer:ReturnType<typeof setTimeout>|undefined;
    const tables=['farms','seasons','labourers','farm_labourers','farm_daily_rates','yesnis','collection_days','collection_entries','payments','payment_allocations'] as const;
    const stopRealtime=()=>{if(channel){void client.removeChannel(channel);channel=undefined;}};
    const startRealtime=async()=>{const {data}=await client.auth.getSession();if(!data.session||channel)return;let next=client.channel(`workspace-data-${data.session.user.id}`);for(const table of tables)next=next.on('postgres_changes',{event:'*',schema:'public',table},()=>{if(timer)clearTimeout(timer);timer=setTimeout(()=>void syncNow().catch(()=>undefined),700);});channel=next;channel.subscribe();};
    const attempt = async () => {
      const state = await Network.getNetworkStateAsync();
      if (!state.isConnected || state.isInternetReachable === false) return;
      const { data } = await client.auth.getSession();
      if (data.session) { await syncNow().catch(() => undefined); await startRealtime(); }
    };
    const network = Network.addNetworkStateListener((state) => {
      const next = Boolean(state.isConnected && state.isInternetReachable !== false);
      if (next && !connected) void attempt();
      connected = next;
    });
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') { void client.auth.startAutoRefresh(); void attempt(); }
      else void client.auth.stopAutoRefresh();
    });
    const auth=client.auth.onAuthStateChange((_event,session)=>{if(session){void attempt();}else stopRealtime();});
    const retry=setInterval(()=>{if(AppState.currentState==='active')void attempt();},30000);
    void client.auth.startAutoRefresh();
    void attempt();
    return () => { network.remove(); appState.remove(); auth.data.subscription.unsubscribe(); stopRealtime();if(timer)clearTimeout(timer);clearInterval(retry);void client.auth.stopAutoRefresh(); };
  }, [ready]);
  if (!ready) return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background }}><ActivityIndicator color={colors.primary} /></View>;
  if (startupFailed) return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 26, backgroundColor: colors.background }}>
    <Text style={{ color: colors.text, fontSize: 18, fontWeight: '700', textAlign: 'center' }}>{t('startup.title')}</Text>
    <Text style={{ color: colors.muted, textAlign: 'center', marginTop: 8 }}>{t('startup.body')}</Text>
    {!!startupError && <Text selectable style={{ color: colors.muted, fontSize: 11, textAlign: 'center', marginTop: 12 }}>{startupError}</Text>}
    <Pressable onPress={() => void boot()} style={{ marginTop: 18, backgroundColor: colors.primary, borderRadius: 12, paddingHorizontal: 22, paddingVertical: 12 }}><Text style={{ color: '#fff', fontWeight: '700' }}>{t('startup.retry')}</Text></Pressable>
  </View>;
  if(!languageChosen)return <View style={{flex:1,justifyContent:'center',padding:24,backgroundColor:colors.background}}>
    <Text style={{fontSize:27,fontWeight:'800',color:colors.text,textAlign:'center'}}>Choose your language</Text>
    <Text style={{fontSize:19,fontWeight:'700',color:colors.primary,textAlign:'center',marginTop:6}}>भाषा निवडा · भाषा चुनें</Text>
    <Text style={{fontSize:13,color:colors.muted,textAlign:'center',marginTop:10,marginBottom:22}}>You can change this later in Settings.</Text>
    {[['en','English'],['mr','मराठी'],['hi','हिन्दी']].map(([code,label])=><Pressable key={code} accessibilityRole="button" onPress={()=>void setAppLanguage(code as 'en'|'mr'|'hi').then(()=>setLanguageChosen(true))} style={{minHeight:58,justifyContent:'center',alignItems:'center',backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,borderRadius:15,marginVertical:5}}><Text style={{fontSize:16,fontWeight:'700',color:colors.text}}>{label}</Text></Pressable>)}
  </View>;
  return <Stack screenOptions={{ headerShown: false }}>
    <Stack.Screen name="(tabs)" />
    <Stack.Screen name="settings" options={{ headerShown: false }} />
    <Stack.Screen name="account" options={{ headerShown: false }} />
    <Stack.Screen name="backup" options={{ headerShown: false }} />
    <Stack.Screen name="workspace" options={{ headerShown: false }} />
    <Stack.Screen name="yesni-report" options={{ headerShown: false }} />
    <Stack.Screen name="+not-found" />
  </Stack>;
}
