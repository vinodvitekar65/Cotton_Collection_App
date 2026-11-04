import 'react-native-url-polyfill/auto';
import { createClient } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';

const url=process.env.EXPO_PUBLIC_SUPABASE_URL;
const anonKey=process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
const secureStorage={
  getItem:(key:string)=>SecureStore.getItemAsync(key),
  setItem:(key:string,value:string)=>SecureStore.setItemAsync(key,value,{keychainAccessible:SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY}),
  removeItem:(key:string)=>SecureStore.deleteItemAsync(key),
};

export const supabase=url&&anonKey?createClient(url,anonKey,{auth:{storage:secureStorage,autoRefreshToken:true,persistSession:true,detectSessionInUrl:false,flowType:'pkce'}}):null;
export const isSupabaseConfigured=Boolean(supabase);
