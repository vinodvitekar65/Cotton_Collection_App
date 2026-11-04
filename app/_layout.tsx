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
  const [languageChosen,setLanguageChosen]=useState(false);
  const boot = useCallback(async () => {
    setReady(false);
    setStartupFailed(false);
    try { await Promise.all([initializeDatabase(),languageReady]);setLanguageChosen(hasSelectedLanguage()); }
    catch { setStartupFailed(true); }
    finally { setReady(true); }
  }, []);
  useEffect(() => { void boot(); }, [boot]);
  useEffect(() => { if (ready) SplashScreen.hideAsync(); }, [ready]);
  useEffect(() => {
    const client=supabase;
    if (!ready || !client) return;
    let connected = false;
    const attempt = async () => {
      const state = await Network.getNetworkStateAsync();
      if (!state.isConnected || state.isInternetReachable === false) return;
      const { data } = await client.auth.getSession();
      if (data.session) await syncNow().catch(() => undefined);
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
    void client.auth.startAutoRefresh();
    void attempt();
    return () => { network.remove(); appState.remove(); void client.auth.stopAutoRefresh(); };
  }, [ready]);
  if (!ready) return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background }}><ActivityIndicator color={colors.primary} /></View>;
  if (startupFailed) return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 26, backgroundColor: colors.background }}>
    <Text style={{ color: colors.text, fontSize: 18, fontWeight: '700', textAlign: 'center' }}>{t('startup.title')}</Text>
    <Text style={{ color: colors.muted, textAlign: 'center', marginTop: 8 }}>{t('startup.body')}</Text>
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
    <Stack.Screen name="+not-found" />
  </Stack>;
}
