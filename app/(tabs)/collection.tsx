import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Trash2 } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';

import { DateField } from '@/src/components/DateField';
import { Field } from '@/src/components/Field';
import { PageHeader } from '@/src/components/PageHeader';
import { PrimaryButton } from '@/src/components/PrimaryButton';
import { getCollectionForDate, listCollectionWorkers, listRecentCollectionDays, listYesnis, saveCollectionDay, deleteCollectionEntry } from '@/src/features/collection/repository';
import type { CollectionDay, CollectionWorker } from '@/src/features/collection/types';
import { useFarmStore } from '@/src/features/farms/store';
import { listSeasons } from '@/src/features/farms/repository';
import type { Season } from '@/src/features/farms/types';
import { calculateEarningsPaise, findSeasonForDate, kilogramsToGrams, resolveRatePerKgPaise, rupeesToPaise } from '@/src/domain/collection';
import { isIsoDate } from '@/src/domain/dates';
import { colors } from '@/src/theme/colors';
import { useSyncedDataRevision } from '@/src/features/sync/revision';

type FormRow = CollectionWorker & { weightKg: string; existingEntryId?: string; savedRatePaise?: number };
type RecentDay = { id: string; collection_date: string; unassigned_weight_grams: number; total_weight_grams: number; entry_count: number; total_earnings_paise: number };

function todayIso() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function asKg(grams: number) { return String(grams / 1000); }
function asRupees(paise: number) { return (paise / 100).toFixed(2); }
function money(paise: number) { return `₹${asRupees(paise)}`; }

export default function CollectionScreen() {
  const { t } = useTranslation();
  const syncRevision = useSyncedDataRevision();
  const router = useRouter();
  const params = useLocalSearchParams<{ date?: string }>();
  const { farms, activeFarmId, refresh: refreshFarms } = useFarmStore();
  const farm = farms.find((item) => item.id === activeFarmId);
  const [collectionDate, setCollectionDate] = useState(() => params.date && isIsoDate(params.date) ? params.date : todayIso());
  const [rows, setRows] = useState<FormRow[]>([]);
  const [day, setDay] = useState<CollectionDay | null>(null);
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [yesnis,setYesnis]=useState<Awaited<ReturnType<typeof listYesnis>>>([]);
  const [selectedYesniId,setSelectedYesniId]=useState('');
  const [dailyRate, setDailyRate] = useState('');
  const [unassignedKg, setUnassignedKg] = useState('');
  const [notes, setNotes] = useState('');
  const [recent, setRecent] = useState<RecentDay[]>([]);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadingDate, setLoadingDate] = useState(false);
  const loadToken = useRef(0);

  const matchingSeason = useMemo(() => {
    try { return findSeasonForDate(collectionDate, seasons); }
    catch { return null; }
  }, [collectionDate, seasons]);

  const loadDate = useCallback(async (farmId: string, date: string, workers?: CollectionWorker[]) => {
    const token = ++loadToken.current;
    setLoadingDate(true);
    try {
      const [dayRecord, workerList, seasonList,yesniList] = await Promise.all([
        getCollectionForDate(farmId, date),
        workers ? Promise.resolve(workers) : listCollectionWorkers(farmId),
        listSeasons(farmId),
        listYesnis(farmId),
      ]);
      if (token !== loadToken.current) return;
      setDay(dayRecord);
      setSeasons(seasonList);
      setYesnis(yesniList);
      const forDate=yesniList.find(y=>y.start_date<=date&&(!y.end_date||y.end_date>=date));
      setSelectedYesniId(dayRecord?.yesni_id??forDate?.id??'');
      const workerById = new Map(workerList.map((worker) => [worker.id, worker]));
      for (const entry of dayRecord?.entries ?? []) {
        if (!workerById.has(entry.labourer_id)) workerById.set(entry.labourer_id, { id: entry.labourer_id, full_name: entry.labourer_name, rate_override_paise: null });
      }
      const existingByWorker = new Map((dayRecord?.entries ?? []).map((entry) => [entry.labourer_id, entry]));
      const nextRows = [...workerById.values()].map((worker) => {
        const existing = existingByWorker.get(worker.id);
        return { ...worker, weightKg: existing ? asKg(existing.weight_grams) : '', existingEntryId: existing?.id, savedRatePaise: existing?.rate_per_kg_paise };
      });
      setRows(nextRows);
      setDailyRate(dayRecord?.daily_rate_paise == null ? '' : asRupees(dayRecord.daily_rate_paise));
      setUnassignedKg(dayRecord && dayRecord.unassigned_weight_grams > 0 ? asKg(dayRecord.unassigned_weight_grams) : '');
      setNotes(dayRecord?.notes ?? '');
      setError(''); setSaved(false);
    } finally {
      if (token === loadToken.current) setLoadingDate(false);
    }
  }, []);

  const load = useCallback(async () => {
    await refreshFarms();
    if (!activeFarmId) { setRows([]); setDay(null); setRecent([]); setLoadingDate(false); return; }
    const [workers, history] = await Promise.all([listCollectionWorkers(activeFarmId), listRecentCollectionDays(activeFarmId)]);
    setRecent(history);
    await loadDate(activeFarmId, collectionDate, workers);
  }, [activeFarmId, collectionDate, loadDate, refreshFarms]);

  useFocusEffect(useCallback(() => { void load(); }, [load,syncRevision]));

  useEffect(() => {
    const date = Array.isArray(params.date) ? params.date[0] : params.date;
    if (!date || !isIsoDate(date) || date === collectionDate) return;
    setCollectionDate(date);
    if (activeFarmId) void loadDate(activeFarmId, date);
  }, [activeFarmId, collectionDate, loadDate, params.date]);

  const changeDate = (date: string) => {
    setCollectionDate(date);
    if (activeFarmId) void loadDate(activeFarmId, date);
  };

  const setWeight = (labourerId: string, weightKg: string) => {
    setRows((current) => current.map((row) => row.id === labourerId ? { ...row, weightKg } : row));
    setSaved(false);
  };

  const parsedRate = () => dailyRate.trim() ? rupeesToPaise(dailyRate) : null;
  const unassignedGrams = (() => { try { return unassignedKg.trim() ? kilogramsToGrams(unassignedKg, true) : 0; } catch { return 0; } })();
  const assignedGrams = rows.reduce((sum, row) => { try { return sum + (row.weightKg.trim() ? kilogramsToGrams(row.weightKg) : 0); } catch { return sum; } }, 0);
  const earningsTotal = rows.reduce((sum, row) => {
    try {
      if (!row.weightKg.trim()) return sum;
      const weight = kilogramsToGrams(row.weightKg);
      const rate = row.savedRatePaise ?? resolveRatePerKgPaise(row.rate_override_paise, parsedRate(), Math.round((farm?.default_rate_per_kg ?? 0) * 100));
      return sum + calculateEarningsPaise(weight, rate);
    } catch { return sum; }
  }, 0);
  const formatWeight = (grams: number) => `${(grams / 1000).toLocaleString(undefined, { maximumFractionDigits: 3 })} kg`;

  const save = async () => {
    if (!activeFarmId) return;
    if (!matchingSeason) { setError(t('collection.noSeason')); return; }
    if(!selectedYesniId){setError(t('yesni.selectRequired'));return;}
    try {
      setSaving(true); setError(''); setSaved(false);
      const parsedUnassigned = unassignedKg.trim() ? kilogramsToGrams(unassignedKg, true) : 0;
      const entries = rows.filter((row) => row.weightKg.trim()).map((row) => ({ labourerId: row.id, weightGrams: kilogramsToGrams(row.weightKg) }));
      await saveCollectionDay(activeFarmId, { collectionDate, yesniId:selectedYesniId, unassignedWeightGrams: parsedUnassigned, dailyRatePaise: parsedRate(), notes, entries });
      setSaved(true);
      const [history] = await Promise.all([listRecentCollectionDays(activeFarmId), loadDate(activeFarmId, collectionDate)]);
      setRecent(history);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : '';
      setError(message.includes('Weight') ? t('collection.invalidWeight') : t('collection.saveError'));
    } finally { setSaving(false); }
  };

  const confirmDelete = (row: FormRow) => Alert.alert(t('collection.confirmDelete'), `${row.full_name}. ${t('collection.deleteBody')}`, [
    { text: t('common.cancel'), style: 'cancel' },
    { text: t('collection.deleteAction'), style: 'destructive', onPress: () => {
      if (!activeFarmId || !row.existingEntryId) return;
      void deleteCollectionEntry(activeFarmId, row.existingEntryId).then(() => loadDate(activeFarmId, collectionDate)).then(() => listRecentCollectionDays(activeFarmId)).then(setRecent).catch(() => Alert.alert(t('collection.delete'), t('collection.deleteError')));
    } },
  ]);

  return <ScrollView style={styles.page} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
    <PageHeader eyebrow={t('collection.eyebrow')} title={t('collection.title')} action="/settings" />
    <Text style={styles.subtitle}>{farm ? t('collection.subtitle') : t('collection.noFarm')}</Text>
    {!farm ? <PrimaryButton title={t('collection.manageFarms')} onPress={() => router.push('/farms')} /> : <>
      <View style={styles.farmBadge}><Text style={styles.farmLabel}>{t('home.activeFarm')}</Text><Text style={styles.farmName}>{farm.name}</Text></View>
      <View style={styles.formCard}>
        <DateField label={t('collection.date')} value={collectionDate} onChange={changeDate} />
        {loadingDate ? <ActivityIndicator color={colors.primary} style={styles.dateLoading} /> : null}
        {matchingSeason ? <Text style={styles.seasonLabel}>{t('collection.season')}: {matchingSeason.name}</Text> : <View style={styles.warning}><Text style={styles.warningTitle}>{t('collection.noSeason')}</Text><Text style={styles.warningText}>{t('collection.noSeasonBody')}</Text><Pressable onPress={() => router.push('/seasons')}><Text style={styles.link}>{t('collection.manageSeasons')}</Text></Pressable></View>}
        <Text style={styles.seasonLabel}>{t('yesni.select')}</Text>
        <View style={styles.yesniChoices}>{yesnis.filter(y=>y.start_date<=collectionDate&&(!y.end_date||y.end_date>=collectionDate)).map(y=><Pressable key={y.id} onPress={()=>{setSelectedYesniId(y.id);setSaved(false);}} style={[styles.yesniChip,selectedYesniId===y.id&&styles.yesniSelected]}><Text style={[styles.yesniText,selectedYesniId===y.id&&styles.yesniTextSelected]}>{y.name}</Text></Pressable>)}</View>
        {!selectedYesniId?<Pressable onPress={()=>router.push('/yesnis')}><Text style={styles.link}>{t('yesni.createFirst')}</Text></Pressable>:null}
        <Field label={t('collection.unassigned')} value={unassignedKg} onChangeText={(value) => { setUnassignedKg(value); setSaved(false); }} placeholder="0.000" keyboardType="decimal-pad" />
        <Field label={t('collection.customRate')} value={dailyRate} onChangeText={(value) => { setDailyRate(value); setSaved(false); }} placeholder={money(Math.round(farm.default_rate_per_kg * 100))} keyboardType="decimal-pad" />
        <Text style={styles.hint}>{t('collection.rateHint')}</Text>
        <Field label={t('collection.notes')} value={notes} onChangeText={setNotes} placeholder={t('collection.notesPlaceholder')} multiline />
        <Text style={styles.sectionTitle}>{t('collection.workers')}</Text>
        {rows.length ? rows.map((row) => {
          let weight = 0;
          try { if (row.weightKg.trim()) weight = kilogramsToGrams(row.weightKg); } catch { /* invalid value is reported on save */ }
          let rate = row.savedRatePaise;
          try { rate ??= resolveRatePerKgPaise(row.rate_override_paise, parsedRate(), Math.round(farm.default_rate_per_kg * 100)); } catch { rate ??= Math.round(farm.default_rate_per_kg * 100); }
          const earnings = weight ? calculateEarningsPaise(weight, rate) : 0;
          return <View key={row.id} style={styles.entryRow}>
            <View style={styles.workerHeader}><Text style={styles.workerName}>{row.full_name}</Text>{row.existingEntryId ? <Pressable accessibilityRole="button" accessibilityLabel={t('collection.delete')} onPress={() => confirmDelete(row)}><Trash2 color={colors.danger} size={17} /></Pressable> : null}</View>
            <View style={styles.entryLine}>
              <View style={styles.weightField}><Field label={t('collection.weight')} value={row.weightKg} onChangeText={(value) => setWeight(row.id, value)} placeholder="0.000" keyboardType="decimal-pad" /></View>
              <View style={styles.rateInfo}><Text style={styles.smallLabel}>{t('collection.applicableRate')}</Text><Text style={styles.rateText}>{money(rate)}/kg</Text><Text style={styles.smallLabel}>{t('collection.earnings')}: {money(earnings)}</Text></View>
            </View>
          </View>;
        }) : <Text style={styles.hint}>{t('worker.noWorkers')}</Text>}
        <View style={styles.summary}>
          <Summary label={t('collection.assigned')} value={formatWeight(assignedGrams)} />
          <Summary label={t('collection.unassignedSummary')} value={formatWeight(unassignedGrams)} />
          <Summary label={t('collection.total')} value={formatWeight(assignedGrams + unassignedGrams)} strong />
          <Summary label={t('collection.labourerCount')} value={String(rows.filter((row) => row.weightKg.trim()).length)} />
          <Summary label={t('collection.earnings')} value={money(earningsTotal)} strong />
        </View>
        {error ? <Text style={styles.error}>{error}</Text> : null}
        {saved ? <Text accessibilityLiveRegion="polite" style={styles.success}>{t('collection.saved')}</Text> : null}
        <PrimaryButton title={saving ? '…' : t('collection.save')} onPress={() => void save()} disabled={saving || loadingDate || !matchingSeason || !selectedYesniId} />
      </View>
      <View style={styles.historyHeading}><Text style={styles.historyTitle}>{t('collection.history')}</Text><Pressable accessibilityRole="button" onPress={() => router.push('/collection-history')}><Text style={styles.link}>{t('collection.viewAll')}</Text></Pressable></View>
      {recent.length ? recent.map((item) => <Pressable key={item.id} onPress={() => changeDate(item.collection_date)} style={[styles.historyCard, day?.id === item.id && styles.historySelected]}>
        <View style={{ flex: 1 }}><Text style={styles.historyDate}>{item.collection_date}</Text><Text style={styles.smallLabel}>{item.entry_count ? `${item.entry_count} ${t('collection.labourerCount').toLowerCase()}` : t('collection.blankHistory')}</Text></View>
        <Text style={styles.historyWeight}>{formatWeight(item.total_weight_grams)}</Text>
      </Pressable>) : <Text style={styles.hint}>{t('collection.noHistory')}</Text>}
    </>}
  </ScrollView>;
}

function Summary({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return <View style={styles.summaryRow}><Text style={[styles.summaryLabel, strong && styles.summaryStrong]}>{label}</Text><Text style={[styles.summaryValue, strong && styles.summaryStrong]}>{value}</Text></View>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background }, content: { padding: 20, paddingTop: 58, paddingBottom: 36 },
  subtitle: { color: colors.muted, fontSize: 13, lineHeight: 19, marginTop: 7 }, dateLoading: { marginTop: -3, marginBottom: 12, alignSelf: 'flex-start' },
  farmBadge: { backgroundColor: colors.primarySoft, borderRadius: 13, paddingHorizontal: 13, paddingVertical: 10, marginTop: 18 }, farmLabel: { color: colors.primary, fontWeight: '800', fontSize: 9, letterSpacing: 0.8 }, farmName: { color: colors.primaryDark, fontWeight: '700', fontSize: 14, marginTop: 3 },
  formCard: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 17, padding: 15, marginTop: 14 }, seasonLabel: { color: colors.primary, fontSize: 12, fontWeight: '700', marginTop: -4, marginBottom: 14 }, yesniChoices:{flexDirection:'row',flexWrap:'wrap',gap:7,marginTop:-8,marginBottom:13},yesniChip:{paddingHorizontal:11,paddingVertical:8,borderRadius:18,borderWidth:1,borderColor:colors.border},yesniSelected:{backgroundColor:colors.primarySoft,borderColor:colors.primary},yesniText:{fontSize:11,color:colors.muted,fontWeight:'700'},yesniTextSelected:{color:colors.primary}, warning: { borderColor: '#E5CC91', backgroundColor: '#FFF9E9', borderWidth: 1, borderRadius: 12, padding: 12, marginBottom: 14 }, warningTitle: { color: '#795815', fontWeight: '700', fontSize: 13 }, warningText: { color: '#796B4E', fontSize: 12, lineHeight: 18, marginTop: 4 }, link: { color: colors.primary, fontWeight: '700', fontSize: 12, marginTop: 8 }, hint: { color: colors.muted, fontSize: 11, lineHeight: 16, marginTop: -7, marginBottom: 12 },
  sectionTitle: { color: colors.text, fontSize: 16, fontWeight: '800', marginTop: 4, marginBottom: 9 }, entryRow: { paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.border }, workerHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, workerName: { color: colors.text, fontSize: 14, fontWeight: '700' }, entryLine: { flexDirection: 'row', gap: 11, alignItems: 'flex-start' }, weightField: { flex: 1 }, rateInfo: { width: 116, paddingTop: 4 }, smallLabel: { color: colors.muted, fontSize: 10 }, rateText: { color: colors.text, fontSize: 13, fontWeight: '700', marginVertical: 5 },
  summary: { backgroundColor: colors.background, borderRadius: 13, paddingHorizontal: 12, paddingVertical: 8, marginBottom: 13 }, summaryRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 6 }, summaryLabel: { color: colors.muted, fontSize: 12 }, summaryValue: { color: colors.text, fontSize: 12, fontWeight: '600' }, summaryStrong: { color: colors.text, fontWeight: '800' }, error: { color: colors.danger, fontSize: 12, marginBottom: 10 }, success: { color: colors.primary, fontSize: 12, marginBottom: 10 },
  historyHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 25, marginBottom: 10 }, historyTitle: { color: colors.text, fontSize: 18, fontWeight: '800' }, historyCard: { minHeight: 64, flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 14, paddingHorizontal: 13, marginBottom: 9 }, historySelected: { borderColor: colors.primary }, historyDate: { color: colors.text, fontSize: 14, fontWeight: '700' }, historyWeight: { color: colors.primary, fontSize: 15, fontWeight: '800' },
});
