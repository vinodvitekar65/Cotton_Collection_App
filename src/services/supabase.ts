import 'react-native-url-polyfill/auto';
import { createClient } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';

const url=process.env.EXPO_PUBLIC_SUPABASE_URL;
const anonKey=process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
const secureStorage={
  getItem:async(key:string)=>{
    // AsyncStorage is the authoritative Supabase session store on Android.
    // SecureStore's Android Keystore can return an unreadable/null PKCE value
    // on some emulator/device installs, even after a successful sign-in.
    try{
      const persisted=await AsyncStorage.getItem(key);
      if(persisted!==null)return persisted;
    }catch(error){console.warn('[auth] Could not read the persistent auth store.',error);}
    try{
      const persisted=await SecureStore.getItemAsync(key);
      if(persisted!==null){await AsyncStorage.setItem(key,persisted);return persisted;}
      return null;
    }
    catch(error){
      const message=error instanceof Error?error.message:String(error);
      const isSupabaseAuthKey=key.startsWith('sb-')&&key.includes('auth-token');
      const isUnreadableCiphertext=/decrypt|key_v1|keychain operation failed/i.test(message);
      if(!isSupabaseAuthKey||!isUnreadableCiphertext)throw error;
      // A stale Android Keystore entry can make Supabase fail before sign-in/sign-up
      // reaches the server. Remove only that unreadable auth cache entry; local
      // SQLite farm records are stored separately and are never touched here.
      console.warn('[auth] Removing an unreadable cached Supabase auth entry.');
      try{await SecureStore.deleteItemAsync(key);}
      catch(cleanupError){console.warn('[auth] Could not remove the stale auth entry.',cleanupError);}
      return null;
    }
  },
  setItem:async(key:string,value:string)=>{
    await AsyncStorage.setItem(key,value);
    try{await SecureStore.setItemAsync(key,value,{keychainAccessible:SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY});}
    catch(error){console.warn('[auth] SecureStore mirror unavailable; using persistent app storage.',error);}
  },
  removeItem:async(key:string)=>{
    await AsyncStorage.removeItem(key);
    try{await SecureStore.deleteItemAsync(key);}catch(error){console.warn('[auth] Could not remove the SecureStore auth mirror.',error);}
  },
};

export const supabase=url&&anonKey?createClient(url,anonKey,{auth:{storage:secureStorage,autoRefreshToken:true,persistSession:true,detectSessionInUrl:false,flowType:'pkce'}}):null;
export const isSupabaseConfigured=Boolean(supabase);
