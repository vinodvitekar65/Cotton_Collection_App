import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Check } from 'lucide-react-native';

import { DateField } from '@/src/components/DateField';
import { Field } from '@/src/components/Field';
import { PrimaryButton } from '@/src/components/PrimaryButton';
import { listPaymentWorkers, recordPayment } from '@/src/features/payments/repository';
import type { PaymentMethod, PaymentWorkerBalance } from '@/src/features/payments/types';
import { useFarmStore } from '@/src/features/farms/store';
import { rupeesToPaise } from '@/src/domain/collection';
import { colors } from '@/src/theme/colors';

function todayIso() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
function money(paise: number) { return `₹${(paise / 100).toFixed(2)}`; }

export default function PaymentEntryScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { workerId, full } = useLocalSearchParams<{ workerId: string; full?: string }>();
  const { farms, activeFarmId, refresh: refreshFarms } = useFarmStore();
  const farm = farms.find((item) => item.id === activeFarmId);
  const [worker, setWorker] = useState<PaymentWorkerBalance | null>(null);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayIso());
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    await refreshFarms();
    if (!activeFarmId || !workerId) { setWorker(null); return; }
    const [workers] = await Promise.all([listPaymentWorkers(activeFarmId)]);
    const selected = workers.find((item) => item.id === workerId) ?? null;
    setWorker(selected);
    if (full === 'true' && selected) setAmount((selected.pending_paise / 100).toFixed(2));
  }, [activeFarmId, full, refreshFarms, workerId]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const submit = async () => {
    if (!activeFarmId || !workerId) return;
    let amountPaise: number;
    try { amountPaise = rupeesToPaise(amount); }
    catch { setError(t('payment.invalidAmount')); return; }
    if (amountPaise > (worker?.pending_paise ?? 0)) { setError(t('payment.overBalance')); return; }
    try {
      setSaving(true); setError('');
      await recordPayment({ farmId: activeFarmId, labourerId: workerId, paymentDate: date, amountPaise, method, transactionReference: reference, notes });
      router.replace('/(tabs)/payments');
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : '';
      setError(message.includes('exceeds') ? t('payment.overBalance') : t('payment.saveError'));
    } finally { setSaving(false); }
  };

  return <ScrollView style={styles.page} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
    <Pressable onPress={() => router.back()} style={styles.back}><Text style={styles.backText}>‹  {t('common.back')}</Text></Pressable>
    <Text style={styles.eyebrow}>{t('payment.eyebrow')}</Text>
    <Text style={styles.title}>{t('payment.entryTitle')}</Text>
    {worker && farm ? <>
      <Text style={styles.subtitle}>{t('payment.entrySubtitle', { worker: worker.full_name })}</Text>
      <View style={styles.balance}><Text style={styles.balanceLabel}>{t('payment.pending')}</Text><Text style={styles.balanceValue}>{money(worker.pending_paise)}</Text></View>
      <View style={styles.form}>
        <Field label={t('payment.amount')} value={amount} onChangeText={(value) => { setAmount(value); setError(''); }} placeholder="0.00" keyboardType="decimal-pad" />
        <DateField label={t('payment.date')} value={date} onChange={setDate} />
        <Text style={styles.label}>{t('payment.methodTitle')}</Text>
        <View style={styles.methods}>
          {(['cash', 'upi', 'other'] as const).map((key) => {
            const selected = method === key;
            return <Pressable key={key} accessibilityRole="radio" accessibilityState={{ selected }} onPress={() => setMethod(key)} style={[styles.method, selected && styles.methodSelected]}>
              <Text style={[styles.methodText, selected && styles.methodSelectedText]}>{t(`payment.method${key[0].toUpperCase()}${key.slice(1)}`)}</Text>
              {selected ? <Check color={colors.primary} size={16} /> : null}
            </Pressable>;
          })}
        </View>
        <Field label={t('payment.reference')} value={reference} onChangeText={setReference} placeholder={t('payment.referencePlaceholder')} autoCapitalize="characters" />
        <Field label={t('payment.notes')} value={notes} onChangeText={setNotes} placeholder={t('payment.notesPlaceholder')} multiline />
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <PrimaryButton title={saving ? '…' : t('payment.save')} onPress={() => void submit()} disabled={saving || worker.pending_paise <= 0 || !amount.trim()} />
        <PrimaryButton title={t('payment.cancel')} secondary onPress={() => router.back()} />
      </View>
    </> : <Text style={styles.subtitle}>{farm ? t('payment.noPending') : t('payment.noFarm')}</Text>}
  </ScrollView>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background }, content: { padding: 20, paddingTop: 42, paddingBottom: 34 }, back: { marginBottom: 19 }, backText: { color: colors.primary, fontWeight: '700' },
  eyebrow: { color: colors.primary, fontSize: 11, fontWeight: '800', letterSpacing: 1.2 }, title: { color: colors.text, fontSize: 27, fontWeight: '800', marginTop: 5 }, subtitle: { color: colors.muted, fontSize: 14, lineHeight: 20, marginTop: 7 }, balance: { backgroundColor: colors.primarySoft, borderRadius: 15, padding: 15, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 18 }, balanceLabel: { color: colors.primaryDark, fontSize: 13, fontWeight: '600' }, balanceValue: { color: colors.primaryDark, fontSize: 19, fontWeight: '800' },
  form: { backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 16, marginTop: 14 }, label: { color: colors.text, fontSize: 13, fontWeight: '700', marginBottom: 8 }, methods: { gap: 7, marginBottom: 14 }, method: { minHeight: 43, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderRadius: 11, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12, backgroundColor: colors.surface }, methodSelected: { borderColor: colors.primary, backgroundColor: colors.primarySoft }, methodText: { color: colors.text, fontWeight: '600', fontSize: 13 }, methodSelectedText: { color: colors.primaryDark }, error: { color: colors.danger, fontSize: 12, marginBottom: 10 },
});
