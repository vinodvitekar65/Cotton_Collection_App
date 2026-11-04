import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { CalendarDays, CheckCircle2 } from 'lucide-react-native';
import { DateField } from '@/src/components/DateField';
import { Field } from '@/src/components/Field';
import { PrimaryButton } from '@/src/components/PrimaryButton';
import { createSeason, listSeasons, setActiveSeason } from '@/src/features/farms/repository';
import { useFarmStore } from '@/src/features/farms/store';
import type { Season, SeasonInput } from '@/src/features/farms/types';
import { colors } from '@/src/theme/colors';

const currentYear = new Date().getFullYear();
const initialForm = (): SeasonInput => ({ name: `Cotton Season ${currentYear}`, startDate: `${currentYear}-10-01`, endDate: `${currentYear + 1}-03-31` });

export default function SeasonsScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { activeFarmId, farms, refresh: refreshFarms } = useFarmStore();
  const farm = farms.find((item) => item.id === activeFarmId);
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [form, setForm] = useState<SeasonInput>(initialForm());
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const load = useCallback(async () => {
    await refreshFarms();
    if (activeFarmId) setSeasons(await listSeasons(activeFarmId)); else setSeasons([]);
  }, [activeFarmId, refreshFarms]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const save = async () => {
    if (!activeFarmId) return;
    try {
      setError('');
      await createSeason(activeFarmId, form);
      setForm(initialForm()); setShowForm(false); await load();
    } catch { setError(t('season.error')); }
  };

  const activate = (season: Season) => Alert.alert(t('season.confirmActive'), `${season.name} ${t('season.activeBody')}`, [
    { text: t('common.cancel'), style: 'cancel' },
    { text: t('season.setActive'), onPress: () => { void setActiveSeason(activeFarmId!, season.id).then(load); } },
  ]);

  return <ScrollView style={styles.page} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
    <Pressable style={styles.back} onPress={() => router.back()}><Text style={styles.backText}>‹  {t('common.back')}</Text></Pressable>
    <Text style={styles.eyebrow}>{t('season.eyebrow')}</Text>
    <Text style={styles.title}>{t('season.title')}</Text>
    <Text style={styles.subtitle}>{farm ? t('season.forFarm', { farm: farm.name }) : t('season.noFarm')}</Text>
    {!activeFarmId ? <PrimaryButton title={t('common.manageFarms')} onPress={() => router.push('/farms')} /> : <>
      <View style={styles.seasonList}>{seasons.map((season) => <View key={season.id} style={styles.seasonCard}>
        <View style={styles.seasonIcon}><CalendarDays color={colors.primary} size={20} /></View>
        <View style={{ flex: 1 }}><Text style={styles.seasonName}>{season.name}</Text><Text style={styles.dates}>{season.start_date}  –  {season.end_date}</Text></View>
        {season.is_active ? <View style={styles.active}><CheckCircle2 color={colors.primary} size={17} /><Text style={styles.activeText}>{t('season.active')}</Text></View> : <Pressable onPress={() => activate(season)}><Text style={styles.setActive}>{t('season.setActive')}</Text></Pressable>}
      </View>)}</View>
      {!seasons.length ? <View style={styles.empty}><Text style={styles.emptyTitle}>{t('season.noSeasons')}</Text><Text style={styles.emptyText}>{t('season.noSeasonsBody')}</Text></View> : null}
      <View style={styles.formCard}>
        <Text style={styles.formTitle}>{showForm ? t('season.create') : t('season.setup')}</Text>
        {showForm ? <>
          <Field label={t('season.name')} value={form.name} onChangeText={(name) => setForm({ ...form, name })} placeholder={t('season.namePlaceholder')} />
          <DateField label={t('season.start')} value={form.startDate} onChange={(startDate) => setForm({ ...form, startDate })} />
          <DateField label={t('season.end')} value={form.endDate} onChange={(endDate) => setForm({ ...form, endDate })} />
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <PrimaryButton title={t('season.save')} onPress={() => void save()} disabled={!form.name.trim()} />
          <PrimaryButton title={t('common.cancel')} secondary onPress={() => { setShowForm(false); setError(''); }} />
        </> : <PrimaryButton title={t('season.add')} onPress={() => setShowForm(true)} />}
      </View>
    </>}
  </ScrollView>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background }, content: { padding: 20, paddingTop: 42, paddingBottom: 40 }, back: { marginBottom: 19 }, backText: { color: colors.primary, fontWeight: '700' },
  eyebrow: { color: colors.primary, fontSize: 11, fontWeight: '800', letterSpacing: 1.2 }, title: { color: colors.text, fontSize: 27, fontWeight: '800', marginTop: 5 }, subtitle: { color: colors.muted, fontSize: 14, lineHeight: 21, marginTop: 7 },
  seasonList: { gap: 10, marginTop: 20 }, seasonCard: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 15, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 11 }, seasonIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }, seasonName: { color: colors.text, fontSize: 15, fontWeight: '700' }, dates: { color: colors.muted, fontSize: 11, marginTop: 5 }, active: { alignItems: 'center', gap: 3 }, activeText: { fontSize: 9, color: colors.primary, fontWeight: '800' }, setActive: { color: colors.primary, fontSize: 12, fontWeight: '700' },
  empty: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 15, padding: 20, marginTop: 18 }, emptyTitle: { color: colors.text, fontWeight: '700' }, emptyText: { color: colors.muted, fontSize: 13, lineHeight: 19, marginTop: 6 },
  formCard: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 16, padding: 16, marginTop: 22 }, formTitle: { color: colors.text, fontSize: 17, fontWeight: '800', marginBottom: 14 }, error: { color: colors.danger, fontSize: 13, marginBottom: 10 },
});
