import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { PageHeader } from '@/src/components/PageHeader';
import { listCollectionDays } from '@/src/features/collection/repository';
import type { CollectionDaySummary } from '@/src/features/collection/types';
import { useFarmStore } from '@/src/features/farms/store';
import { colors } from '@/src/theme/colors';

function weight(grams: number) {
  return `${(grams / 1000).toLocaleString(undefined, { maximumFractionDigits: 3 })} kg`;
}

export default function CollectionHistoryScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { activeFarmId, farms } = useFarmStore();
  const farm = farms.find((item) => item.id === activeFarmId);
  const [days, setDays] = useState<CollectionDaySummary[]>([]);
  const [loading, setLoading] = useState(true);

  useFocusEffect(useCallback(() => {
    let mounted = true;
    setLoading(true);
    if (!activeFarmId) { setDays([]); setLoading(false); return () => { mounted = false; }; }
    void listCollectionDays(activeFarmId).then((rows) => { if (mounted) setDays(rows); }).finally(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, [activeFarmId]));

  return <ScrollView style={styles.page} contentContainerStyle={styles.content}>
    <PageHeader eyebrow={t('collection.eyebrow')} title={t('collection.historyTitle')} action="/settings" />
    {farm ? <Text style={styles.subtitle}>{t('home.activeFarm')}: {farm.name}</Text> : null}
    {loading ? <ActivityIndicator color={colors.primary} style={styles.loading} /> : days.length ? days.map((day) => <Pressable key={day.id} accessibilityRole="button" onPress={() => router.push({ pathname: '/(tabs)/collection', params: { date: day.collection_date } })} style={styles.card}>
      <View style={styles.row}><Text style={styles.date}>{day.collection_date}</Text><Text style={styles.weight}>{weight(day.total_weight_grams)}</Text></View>
      <Text style={styles.detail}>{day.entry_count ? `${day.entry_count} ${t('collection.labourerCount').toLowerCase()}` : t('collection.blankHistory')} · {t('collection.earnings')}: ₹{(day.total_earnings_paise / 100).toFixed(2)}</Text>
    </Pressable>) : <View style={styles.empty}><Text style={styles.emptyTitle}>{t('collection.noHistory')}</Text></View>}
  </ScrollView>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background }, content: { padding: 20, paddingTop: 58, paddingBottom: 36 },
  subtitle: { color: colors.muted, fontSize: 13, marginTop: 8, marginBottom: 14 }, loading: { marginTop: 36 },
  card: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 14, padding: 15, marginTop: 9 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, date: { color: colors.text, fontSize: 15, fontWeight: '700' }, weight: { color: colors.primary, fontSize: 15, fontWeight: '800' },
  detail: { color: colors.muted, fontSize: 12, marginTop: 7 }, empty: { backgroundColor: colors.surface, borderRadius: 14, padding: 18, marginTop: 18 }, emptyTitle: { color: colors.muted, fontSize: 13 },
});
