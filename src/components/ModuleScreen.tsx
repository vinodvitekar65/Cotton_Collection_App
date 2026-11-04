import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { PageHeader } from './PageHeader';
import { colors } from '@/src/theme/colors';

export function ModuleScreen({ page }: { page: 'collection' | 'labourers' | 'payments' | 'more' }) {
  const { t } = useTranslation();
  return <ScrollView style={styles.page} contentContainerStyle={styles.content}>
    <PageHeader eyebrow={t('home.eyebrow')} title={t(`pages.${page}`)} action="/settings" />
    <View style={styles.panel}>
      <Text style={styles.message}>{t(`pages.${page}Body`)}</Text>
      {page === 'more' ? <Text style={styles.settings}>{t('more.settingsHint')}</Text> : null}
    </View>
  </ScrollView>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  content: { padding: 20, paddingTop: 58 },
  panel: { marginTop: 25, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 17, padding: 20 },
  message: { color: colors.text, fontSize: 15, lineHeight: 23 },
  settings: { marginTop: 15, color: colors.primary, fontWeight: '700' },
});
