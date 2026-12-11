import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { MapPin, Pencil, Sprout, Archive } from 'lucide-react-native';
import { Field } from '@/src/components/Field';
import { PrimaryButton } from '@/src/components/PrimaryButton';
import { archiveFarm, createFarm, setFarmActive, updateFarm } from '@/src/features/farms/repository';
import { useFarmStore } from '@/src/features/farms/store';
import type { Farm, FarmInput } from '@/src/features/farms/types';
import { colors } from '@/src/theme/colors';
import { useSyncedDataRevision } from '@/src/features/sync/revision';

const emptyForm: FarmInput = { name: '', location: '', description: '', defaultRatePerKg: 0 };

export default function FarmsScreen() {
  const syncRevision = useSyncedDataRevision();
  const { t } = useTranslation();
  const router = useRouter();
  const { farms, activeFarmId, refresh, selectFarm } = useFarmStore();
  const [form, setForm] = useState<FarmInput>(emptyForm);
  const [editing, setEditing] = useState<Farm | null>(null);
  const [error, setError] = useState('');
  useFocusEffect(useCallback(() => { void refresh(); }, [refresh,syncRevision]));

  const submit = async () => {
    try {
      setError('');
      const id = editing
        ? (await updateFarm(editing.id, form), editing.id)
        : await createFarm({ ...form, defaultRatePerKg: Number(form.defaultRatePerKg) });
      await refresh();
      await selectFarm(id);
      setEditing(null);
      setForm(emptyForm);
    } catch (cause) {
      setError(t('farm.error'));
    }
  };

  const beginEdit = (farm: Farm) => {
    setEditing(farm);
    setForm({ name: farm.name, location: farm.location ?? '', description: farm.description ?? '', defaultRatePerKg: farm.default_rate_per_kg });
    setError('');
  };

  const confirmArchive = (farm: Farm) => Alert.alert(
    t('farm.confirmArchive'),
    `“${farm.name}” ${t('farm.archiveBody')}`,
    [{ text: t('common.cancel'), style: 'cancel' }, { text: t('farm.archiveConfirm'), style: 'destructive', onPress: () => { void archiveFarm(farm.id).then(refresh); } }],
  );

  const toggleFarm = (farm: Farm) => Alert.alert(
    t(farm.is_active ? 'farm.deactivateTitle' : 'farm.activateTitle'),
    `“${farm.name}” ${t(farm.is_active ? 'farm.deactivateBody' : 'farm.activateBody')}`,
    [{ text: t('common.cancel'), style: 'cancel' }, { text: t(farm.is_active ? 'farm.inactiveAction' : 'farm.activate'), onPress: () => { void setFarmActive(farm.id, farm.is_active === 0).then(refresh); } }],
  );

  return <ScrollView style={styles.page} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
    <Pressable style={styles.back} onPress={() => router.back()}><Text style={styles.backText}>‹  {t('common.back')}</Text></Pressable>
    <Text style={styles.eyebrow}>{t('farm.eyebrow')}</Text>
    <Text style={styles.title}>{t('farm.title')}</Text>
    <Text style={styles.subtitle}>{t('farm.subtitle')}</Text>

    <View style={styles.list}>{farms.map((farm) => {
      const selected = farm.id === activeFarmId;
      return <View key={farm.id} style={[styles.farmCard, selected && styles.activeCard]}>
        <View style={styles.farmLine}>
          <View style={styles.icon}><Sprout color={colors.primary} size={21} /></View>
          <View style={{ flex: 1 }}>
            <Text style={styles.farmName}>{farm.name}</Text>
            {farm.location ? <Text style={styles.location}><MapPin color={colors.muted} size={12} /> {farm.location}</Text> : null}
          </View>
          {selected ? <Text style={styles.activeBadge}>{t('common.active')}</Text> : !farm.is_active ? <Text style={styles.inactiveBadge}>{t('farm.inactive')}</Text> : null}
        </View>
        <Text style={styles.rate}>{t('farm.rateLine')} · ₹{farm.default_rate_per_kg.toFixed(2)}/kg</Text>
        <View style={styles.actions}>
          {!selected && farm.is_active ? <Pressable style={styles.action} onPress={() => void selectFarm(farm.id)}><Text style={styles.actionText}>{t('farm.switch')}</Text></Pressable> : null}
          <Pressable style={styles.iconAction} accessibilityLabel={t(farm.is_active ? 'farm.deactivate' : 'farm.activate')} onPress={() => toggleFarm(farm)}><Text style={styles.statusAction}>{t(farm.is_active ? 'farm.deactivate' : 'farm.activate')}</Text></Pressable>
          <Pressable style={styles.iconAction} accessibilityLabel={`${t('common.edit')} ${farm.name}`} onPress={() => beginEdit(farm)}><Pencil color={colors.muted} size={17} /></Pressable>
          <Pressable style={styles.iconAction} accessibilityLabel={`${t('farm.archive')} ${farm.name}`} onPress={() => confirmArchive(farm)}><Archive color={colors.danger} size={17} /></Pressable>
        </View>
      </View>;
    })}</View>

    <View style={styles.formCard}>
      <Text style={styles.formTitle}>{editing ? t('farm.edit') : t('farm.add')}</Text>
      <Field label={t('farm.name')} value={form.name} onChangeText={(name) => setForm({ ...form, name })} placeholder={t('farm.namePlaceholder')} autoCapitalize="words" returnKeyType="next" />
      <Field label={t('farm.location')} value={form.location} onChangeText={(location) => setForm({ ...form, location })} placeholder={t('farm.locationPlaceholder')} />
      <Field label={t('farm.rate')} value={String(form.defaultRatePerKg ?? '')} onChangeText={(value) => setForm({ ...form, defaultRatePerKg: value ? Number(value) : 0 })} placeholder={t('farm.ratePlaceholder')} keyboardType="decimal-pad" />
      <Field label={t('farm.description')} value={form.description} onChangeText={(description) => setForm({ ...form, description })} placeholder={t('farm.descriptionPlaceholder')} multiline />
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <PrimaryButton title={editing ? t('farm.update') : t('farm.save')} onPress={() => void submit()} disabled={!form.name.trim()} />
      {editing ? <PrimaryButton title={t('farm.cancelEdit')} onPress={() => { setEditing(null); setForm(emptyForm); setError(''); }} secondary /> : null}
    </View>
  </ScrollView>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background }, content: { padding: 20, paddingTop: 42, paddingBottom: 40 },
  back: { marginBottom: 19 }, backText: { color: colors.primary, fontWeight: '700', fontSize: 14 },
  eyebrow: { color: colors.primary, fontSize: 11, fontWeight: '800', letterSpacing: 1.2 }, title: { color: colors.text, fontSize: 27, fontWeight: '800', marginTop: 5 }, subtitle: { color: colors.muted, fontSize: 14, lineHeight: 21, marginTop: 7 },
  list: { gap: 11, marginTop: 22 }, farmCard: { backgroundColor: colors.surface, padding: 15, borderRadius: 16, borderWidth: 1, borderColor: colors.border }, activeCard: { borderColor: colors.primary }, farmLine: { flexDirection: 'row', alignItems: 'center' }, icon: { width: 40, height: 40, borderRadius: 12, backgroundColor: colors.primarySoft, justifyContent: 'center', alignItems: 'center', marginRight: 12 }, farmName: { color: colors.text, fontSize: 16, fontWeight: '700' }, location: { color: colors.muted, fontSize: 12, marginTop: 4, flexDirection: 'row', alignItems: 'center' }, activeBadge: { color: colors.primary, fontWeight: '800', fontSize: 10, letterSpacing: 0.7 }, inactiveBadge: { color: colors.muted, fontWeight: '800', fontSize: 9, letterSpacing: 0.5 }, rate: { color: colors.muted, fontSize: 12, marginTop: 12 }, actions: { flexDirection: 'row', alignItems: 'center', marginTop: 10, gap: 8 }, action: { flex: 1, minHeight: 38, justifyContent: 'center' }, actionText: { color: colors.primary, fontWeight: '700', fontSize: 13 }, iconAction: { minWidth: 38, height: 38, paddingHorizontal: 8, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background }, statusAction: { fontSize: 10, color: colors.muted, fontWeight: '700' },
  formCard: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 16, padding: 16, marginTop: 22 }, formTitle: { color: colors.text, fontSize: 17, fontWeight: '800', marginBottom: 16 }, error: { color: colors.danger, fontSize: 13, marginBottom: 10 },
});
