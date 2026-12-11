import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Check, Cloud, HardDrive, Users } from 'lucide-react-native';
import { setAppLanguage } from '@/src/i18n';
import { colors } from '@/src/theme/colors';

const languages = [
  { code: 'en', nativeName: 'English' },
  { code: 'mr', nativeName: 'मराठी' },
  { code: 'hi', nativeName: 'हिन्दी' },
] as const;

export default function SettingsScreen() {
  const router = useRouter();
  const { t, i18n } = useTranslation();
  const [saved, setSaved] = useState(false);
  const choose = async (language: (typeof languages)[number]['code']) => {
    await setAppLanguage(language);
    setSaved(true);
  };
  return <ScrollView style={styles.page} contentContainerStyle={styles.content}>
    <Text style={styles.eyebrow}>KAPUS</Text>
    <Text style={styles.title}>{t('settings.title')}</Text>
    <Text style={styles.label}>{t('settings.language')}</Text>
    <View style={styles.options}>{languages.map(({ code, nativeName }) => {
      const selected = i18n.resolvedLanguage === code;
      return <Pressable key={code} accessibilityRole="radio" accessibilityState={{ selected }} onPress={() => void choose(code)} style={[styles.option, selected && styles.selected]}>
        <Text style={[styles.optionText, selected && styles.selectedText]}>{nativeName}</Text>
        {selected ? <Check color={colors.primary} size={20} /> : null}
      </Pressable>;
    })}</View>
    {saved ? <Text accessibilityLiveRegion="polite" style={styles.confirmation}>{t('settings.languageSaved')}</Text> : null}
    <Pressable accessibilityRole="button" onPress={() => router.push('/account')} style={styles.cloudRow}><Cloud color={colors.primary} size={20} /><Text style={styles.cloudText}>{t('cloud.title')}</Text><Text style={styles.arrow}>›</Text></Pressable>
    <Pressable accessibilityRole="button" onPress={() => router.push('/workspace')} style={styles.cloudRow}><Users color={colors.primary} size={20} /><Text style={styles.cloudText}>{t('workspace.title')}</Text><Text style={styles.arrow}>›</Text></Pressable>
    <Pressable accessibilityRole="button" onPress={() => router.push('/backup')} style={styles.cloudRow}><HardDrive color={colors.primary} size={20} /><Text style={styles.cloudText}>{t('backup.title')}</Text><Text style={styles.arrow}>›</Text></Pressable>
    <Text style={styles.note}>₹ · kg</Text>
  </ScrollView>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  content: { padding: 20, paddingTop: 32 },
  eyebrow: { color: colors.primary, fontSize: 11, fontWeight: '800', letterSpacing: 1.4, marginBottom: 6 },
  title: { color: colors.text, fontSize: 27, fontWeight: '800', marginBottom: 30 },
  label: { color: colors.text, fontSize: 15, fontWeight: '700', marginBottom: 12 },
  options: { gap: 10 },
  option: { minHeight: 55, paddingHorizontal: 16, borderRadius: 14, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  selected: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  optionText: { color: colors.text, fontSize: 15, fontWeight: '600' },
  selectedText: { color: colors.primaryDark },
  confirmation: { color: colors.primary, marginTop: 15, fontSize: 13 },
  note: { color: colors.muted, fontSize: 12, marginTop: 34 },
  cloudRow: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 11, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 14, paddingHorizontal: 14, marginTop: 26 },
  cloudText: { flex: 1, color: colors.text, fontSize: 14, fontWeight: '700' }, arrow: { color: colors.muted, fontSize: 24 },
});
