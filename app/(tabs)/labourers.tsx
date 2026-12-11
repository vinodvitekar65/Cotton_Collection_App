import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { UserRoundPlus, UsersRound } from 'lucide-react-native';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as Crypto from 'expo-crypto';
import { DateField } from '@/src/components/DateField';
import { Field } from '@/src/components/Field';
import { PrimaryButton } from '@/src/components/PrimaryButton';
import { assignLabourer, createLabourer, listLabourers, listUnassignedLabourers, setLabourerFarmActive, updateLabourer } from '@/src/features/farms/repository';
import { useFarmStore } from '@/src/features/farms/store';
import type { Labourer, LabourerInput } from '@/src/features/farms/types';
import { colors } from '@/src/theme/colors';
import { useSyncedDataRevision } from '@/src/features/sync/revision';

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const newForm = (): LabourerInput => ({ fullName: '', mobileNumber: '', joiningDate: today(), photoUri: '', notes: '', rateOverride: undefined });

export default function LabourersScreen() {
  const { t } = useTranslation();
  const syncRevision = useSyncedDataRevision();
  const router = useRouter();
  const { farms, activeFarmId, refresh: refreshFarms } = useFarmStore();
  const activeFarm = farms.find((farm) => farm.id === activeFarmId);
  const [labourers, setLabourers] = useState<Labourer[]>([]);
  const [unassigned, setUnassigned] = useState<Pick<Labourer, 'id' | 'full_name' | 'mobile_number'>[]>([]);
  const [form, setForm] = useState<LabourerInput>(newForm());
  const [editing, setEditing] = useState<Labourer | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [showAssign, setShowAssign] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    await refreshFarms();
    if (!activeFarmId) { setLabourers([]); setUnassigned([]); return; }
    const [rows, candidates] = await Promise.all([listLabourers(activeFarmId), listUnassignedLabourers(activeFarmId)]);
    setLabourers(rows);
    setUnassigned(candidates);
  }, [activeFarmId, refreshFarms]);
  useFocusEffect(useCallback(() => { void load(); }, [load,syncRevision]));

  const submit = async () => {
    if (!activeFarmId) return;
    try {
      setError('');
      if (editing) {
        await updateLabourer(activeFarmId, editing.id, form);
      } else {
        await createLabourer(activeFarmId, form);
      }
      setShowForm(false); setEditing(null); setForm(newForm()); await load();
    } catch { setError(t('worker.error')); }
  };

  const choosePhoto = async () => {
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) { Alert.alert(t('worker.photo'), t('worker.photoPermission')); return; }
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.82 });
      const asset = result.assets?.[0];
      if (result.canceled || !asset) return;
      const documentDirectory = FileSystem.documentDirectory;
      if (!documentDirectory) throw new Error('Device storage is not available');
      const photoDirectory = `${documentDirectory}labourer-photos/`;
      await FileSystem.makeDirectoryAsync(photoDirectory, { intermediates: true });
      const extension = asset.fileName?.split('.').pop() || asset.uri.split('.').pop()?.split(/[?#]/)[0] || 'jpg';
      const photoUri = `${photoDirectory}${Crypto.randomUUID()}.${extension}`;
      await FileSystem.copyAsync({ from: asset.uri, to: photoUri });
      setForm({ ...form, photoUri });
    } catch {
      Alert.alert(t('worker.photo'), t('worker.photoError'));
    }
  };

  const beginEdit = (worker: Labourer) => {
    setEditing(worker);
    setForm({ fullName: worker.full_name, mobileNumber: worker.mobile_number ?? '', joiningDate: worker.joining_date, photoUri: worker.photo_uri ?? '', notes: worker.notes ?? '', rateOverride: worker.rate_override_paise == null ? undefined : worker.rate_override_paise / 100 });
    setShowForm(true); setError('');
  };

  const toggleActive = (worker: Labourer) => Alert.alert(
    worker.farm_active ? t('worker.pauseTitle') : t('worker.resumeTitle'),
    `${worker.full_name} ${t(worker.farm_active ? 'worker.pauseBody' : 'worker.resumeBody')}`,
    [{ text: t('common.cancel'), style: 'cancel' }, { text: worker.farm_active ? t('worker.pauseAction') : t('worker.resume'), onPress: () => { void setLabourerFarmActive(activeFarmId!, worker.id, !worker.farm_active).then(load); } }],
  );

  const assign = async (worker: Pick<Labourer, 'id' | 'full_name'>) => {
    await assignLabourer(activeFarmId!, worker.id);
    await load();
  };

  return <ScrollView style={styles.page} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
    <Text style={styles.eyebrow}>{t('worker.eyebrow')}</Text>
    <Text style={styles.title}>{t('worker.title')}</Text>
    <Text style={styles.subtitle}>{activeFarm ? t('worker.forFarm', { farm: activeFarm.name }) : t('worker.noFarm')}</Text>
    {!activeFarm ? <PrimaryButton title={t('common.manageFarms')} onPress={() => router.push('/farms')} /> : <>
      <View style={styles.topActions}>
        <Pressable style={styles.actionButton} onPress={() => { setEditing(null); setForm(newForm()); setShowForm(!showForm); }}><UserRoundPlus color={colors.primary} size={18} /><Text style={styles.actionButtonText}>{t('worker.add')}</Text></Pressable>
        <Pressable style={styles.actionButton} onPress={() => setShowAssign(!showAssign)}><UsersRound color={colors.primary} size={18} /><Text style={styles.actionButtonText}>{t('worker.assign')}</Text></Pressable>
      </View>
      {showAssign ? <View style={styles.sectionCard}>
        <Text style={styles.cardHeading}>{t('worker.available')}</Text>
        {unassigned.length ? unassigned.map((worker) => <Pressable key={worker.id} style={styles.assignRow} onPress={() => void assign(worker)}>
          <Text style={styles.workerName}>{worker.full_name}</Text><Text style={styles.link}>{t('worker.assignAction')}</Text>
        </Pressable>) : <Text style={styles.muted}>{t('worker.allAssigned')}</Text>}
      </View> : null}
      {showForm ? <View style={styles.sectionCard}>
        <Text style={styles.cardHeading}>{editing ? t('worker.edit') : t('worker.register')}</Text>
        <Field label={t('worker.name')} value={form.fullName} onChangeText={(fullName) => setForm({ ...form, fullName })} placeholder={t('worker.namePlaceholder')} autoCapitalize="words" />
        <Field label={t('worker.mobile')} value={form.mobileNumber} onChangeText={(mobileNumber) => setForm({ ...form, mobileNumber })} placeholder={t('worker.mobilePlaceholder')} keyboardType="phone-pad" />
        <DateField label={t('worker.joining')} value={form.joiningDate} onChange={(joiningDate) => setForm({ ...form, joiningDate })} />
        <Text style={styles.photoLabel}>{t('worker.photo')}</Text>
        <View style={styles.photoRow}>
          {form.photoUri ? <Image source={{ uri: form.photoUri }} style={styles.photoPreview} /> : <View style={styles.photoPreview}><UsersRound color={colors.muted} size={22} /></View>}
          <PrimaryButton title={t('worker.choosePhoto')} onPress={() => void choosePhoto()} secondary />
        </View>
        <Field label={t('worker.override')} value={form.rateOverride == null ? '' : String(form.rateOverride)} onChangeText={(value) => setForm({ ...form, rateOverride: value ? Number(value) : undefined })} placeholder={t('worker.useDefault')} keyboardType="decimal-pad" />
        <Field label={t('worker.notes')} value={form.notes} onChangeText={(notes) => setForm({ ...form, notes })} placeholder={t('worker.notesPlaceholder')} multiline />
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <PrimaryButton title={editing ? t('worker.update') : t('worker.save')} onPress={() => void submit()} disabled={!form.fullName.trim()} />
        <PrimaryButton title={t('common.cancel')} secondary onPress={() => { setShowForm(false); setEditing(null); setForm(newForm()); }} />
      </View> : null}
      <View style={styles.listHeading}><Text style={styles.sectionTitle}>{t('worker.roster')}</Text><Text style={styles.count}>{labourers.length}</Text></View>
      {labourers.length ? <View style={styles.sectionCard}>{labourers.map((worker, index) => <View key={worker.id} style={[styles.workerRow, index > 0 && styles.divider]}>
        {worker.photo_uri ? <Image source={{ uri: worker.photo_uri }} style={styles.avatar} /> : <View style={styles.avatar}><Text style={styles.initial}>{worker.full_name.slice(0, 1).toUpperCase()}</Text></View>}
        <Pressable accessibilityRole="button" accessibilityLabel={`${worker.full_name} ${t('worker.profile')}`} style={{ flex: 1 }} onPress={() => router.push({ pathname: '/labourer-profile', params: { labourerId: worker.id, farmId: activeFarmId } })}><Text style={styles.workerName}>{worker.full_name}</Text><Text style={styles.muted}>{worker.mobile_number || t('worker.noMobile')} · {worker.farm_active ? t('worker.active') : t('worker.inactive')} · {t('worker.profile')}</Text></Pressable>
        <Pressable style={styles.smallAction} onPress={() => beginEdit(worker)}><Text style={styles.link}>{t('common.edit')}</Text></Pressable>
        <Pressable style={styles.smallAction} onPress={() => toggleActive(worker)}><Text style={[styles.link, !worker.farm_active && styles.green]}>{worker.farm_active ? t('worker.pause') : t('worker.resume')}</Text></Pressable>
      </View>)}</View> : <View style={styles.empty}><UsersRound color={colors.muted} size={24} /><Text style={styles.emptyText}>{t('worker.noWorkers')}</Text></View>}
    </>}
  </ScrollView>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background }, content: { padding: 20, paddingTop: 58, paddingBottom: 36 },
  eyebrow: { color: colors.primary, fontSize: 11, fontWeight: '800', letterSpacing: 1.2 }, title: { color: colors.text, fontSize: 27, fontWeight: '800', marginTop: 5 }, subtitle: { color: colors.muted, fontSize: 14, marginTop: 6, marginBottom: 18 },
  topActions: { flexDirection: 'row', gap: 10 }, actionButton: { flex: 1, minHeight: 46, backgroundColor: colors.primarySoft, borderRadius: 13, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 7 }, actionButtonText: { color: colors.primaryDark, fontWeight: '700', fontSize: 12 },
  sectionCard: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 16, padding: 15, marginTop: 13 }, cardHeading: { color: colors.text, fontSize: 16, fontWeight: '800', marginBottom: 14 }, listHeading: { flexDirection: 'row', alignItems: 'center', marginTop: 23, marginBottom: 2 }, sectionTitle: { color: colors.text, fontSize: 18, fontWeight: '800', flex: 1 }, count: { color: colors.primary, fontWeight: '800' },
  workerRow: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 11 }, divider: { borderTopWidth: 1, borderTopColor: colors.border }, avatar: { width: 38, height: 38, borderRadius: 13, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }, initial: { color: colors.primary, fontSize: 15, fontWeight: '800' }, photoLabel: { color: colors.text, fontSize: 13, fontWeight: '700', marginBottom: 7 }, photoRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 }, photoPreview: { width: 58, height: 58, borderRadius: 18, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center', resizeMode: 'cover' }, workerName: { color: colors.text, fontSize: 14, fontWeight: '700' }, muted: { color: colors.muted, fontSize: 11, marginTop: 4 }, smallAction: { paddingHorizontal: 4, paddingVertical: 8 }, link: { color: colors.primary, fontSize: 12, fontWeight: '700' }, green: { color: colors.danger },
  assignRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 42, borderTopWidth: 1, borderTopColor: colors.border }, empty: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 16, padding: 23, alignItems: 'center', marginTop: 12 }, emptyText: { color: colors.muted, fontSize: 13, marginTop: 9 }, error: { color: colors.danger, fontSize: 13, marginBottom: 10 },
});
