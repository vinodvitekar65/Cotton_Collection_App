import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { resources } from './resources';

const LANGUAGE_KEY = 'kapus.language';
let selectedLanguage: 'en'|'mr'|'hi'|null=null;

void i18n.use(initReactI18next).init({
  resources,
  lng: 'en',
  fallbackLng: 'en',
  supportedLngs: ['en', 'mr', 'hi'],
  interpolation: { escapeValue: false },
  react: { useSuspense: false },
});

export const languageReady = AsyncStorage.getItem(LANGUAGE_KEY).then((language) => {
  if (language && ['en', 'mr', 'hi'].includes(language)) {
    selectedLanguage=language as 'en'|'mr'|'hi';
    return i18n.changeLanguage(language);
  }
});

export function hasSelectedLanguage(){return selectedLanguage!=null;}

export async function setAppLanguage(language: 'en' | 'mr' | 'hi') {
  await AsyncStorage.setItem(LANGUAGE_KEY, language);
  selectedLanguage=language;
  await i18n.changeLanguage(language);
}

export default i18n;
