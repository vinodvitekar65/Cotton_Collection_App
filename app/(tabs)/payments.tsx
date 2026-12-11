import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { FileText, Undo2 } from 'lucide-react-native';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';

import { PageHeader } from '@/src/components/PageHeader';
import { PrimaryButton } from '@/src/components/PrimaryButton';
import { getPaymentOverview, getPaymentReceiptData, listPaymentHistory, listPaymentWorkers, reversePayment } from '@/src/features/payments/repository';
import type { PaymentOverview, PaymentRecord, PaymentWorkerBalance } from '@/src/features/payments/types';
import { useFarmStore } from '@/src/features/farms/store';
import { paymentState } from '@/src/domain/payments';
import { colors } from '@/src/theme/colors';
import { useSyncedDataRevision } from '@/src/features/sync/revision';

const zeroOverview: PaymentOverview = { totalEarningsPaise: 0, totalPaidPaise: 0, totalPendingPaise: 0, fullyPaidLabourers: 0, partiallyPaidLabourers: 0, unpaidLabourers: 0 };
function money(paise: number) { return `₹${(paise / 100).toFixed(2)}`; }
function todayIso() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function escapeHtml(value: string) { return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!); }

export default function PaymentsScreen() {
  const { t } = useTranslation();
  const syncRevision = useSyncedDataRevision();
  const router = useRouter();
  const { farms, activeFarmId, refresh: refreshFarms } = useFarmStore();
  const farm = farms.find((item) => item.id === activeFarmId);
  const [workers, setWorkers] = useState<PaymentWorkerBalance[]>([]);
  const [history, setHistory] = useState<PaymentRecord[]>([]);
  const [overview, setOverview] = useState(zeroOverview);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      await refreshFarms();
      if (!activeFarmId) { setWorkers([]); setHistory([]); setOverview(zeroOverview); return; }
      const [workerRows, paymentRows, summary] = await Promise.all([
        listPaymentWorkers(activeFarmId), listPaymentHistory(activeFarmId), getPaymentOverview(activeFarmId),
      ]);
      setWorkers(workerRows); setHistory(paymentRows); setOverview(summary);
    } finally { setLoading(false); }
  }, [activeFarmId, refreshFarms]);
  useFocusEffect(useCallback(() => { void load(); }, [load,syncRevision]));

  const confirmReverse = (payment: PaymentRecord) => Alert.alert(t('payment.reverseConfirm'), `${payment.labourer_name} · ${money(payment.amount_paise)}. ${t('payment.reverseBody')}`, [
    { text: t('common.cancel'), style: 'cancel' },
    { text: t('payment.reverseAction'), style: 'destructive', onPress: () => {
      if (!activeFarmId) return;
      setBusyId(payment.id);
      void reversePayment(activeFarmId, payment.id, todayIso()).then(load)
        .catch(() => Alert.alert(t('payment.reverse'), t('payment.saveError')))
        .finally(() => setBusyId(null));
    } },
  ]);

  const shareReceipt = async (payment: PaymentRecord) => {
    if (!activeFarmId) return;
    setBusyId(payment.id);
    try {
      const receipt = await getPaymentReceiptData(activeFarmId, payment.id);
      if (!receipt) throw new Error('Receipt not found');
      const allocationRows = receipt.allocations.map((row) => `<tr><td>${escapeHtml(row.collection_date)}</td><td>${(row.weight_grams / 1000).toFixed(3)} kg</td><td>₹${(row.rate_per_kg_paise / 100).toFixed(2)}</td><td>₹${(row.amount_paise / 100).toFixed(2)}</td></tr>`).join('');
      const html = `<!doctype html><html><head><meta charset="utf-8"><style>
        body{font-family:Arial,sans-serif;color:#17231B;padding:28px} h1{color:#286849;font-size:22px;margin-bottom:4px} .muted{color:#748078;font-size:12px} .grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:22px 0} .item{border:1px solid #E5EAE6;border-radius:8px;padding:10px} .label{font-size:10px;color:#748078;text-transform:uppercase;margin-bottom:5px} .value{font-size:14px;font-weight:bold} table{width:100%;border-collapse:collapse;margin-top:10px} th,td{text-align:left;border-bottom:1px solid #E5EAE6;padding:9px 5px;font-size:11px} th{color:#748078} .total{font-weight:bold;font-size:18px;text-align:right;margin-top:20px} .note{margin-top:18px;font-size:12px} footer{margin-top:45px;color:#748078;font-size:10px}
        </style></head><body><h1>${escapeHtml(t('receipt.title'))}</h1><div class="muted">${escapeHtml(t('receipt.number'))} ${escapeHtml(receipt.id.slice(0, 8).toUpperCase())}</div>
        ${receipt.reverses_payment_id ? `<p><strong>${escapeHtml(t('receipt.reversal'))} ${escapeHtml(receipt.reverses_payment_id.slice(0, 8).toUpperCase())}</strong></p>` : ''}
        <div class="grid"><div class="item"><div class="label">${escapeHtml(t('receipt.farm'))}</div><div class="value">${escapeHtml(receipt.farm_name)}</div></div><div class="item"><div class="label">${escapeHtml(t('receipt.worker'))}</div><div class="value">${escapeHtml(receipt.labourer_name)}</div></div><div class="item"><div class="label">${escapeHtml(t('receipt.date'))}</div><div class="value">${escapeHtml(receipt.payment_date)}</div></div><div class="item"><div class="label">${escapeHtml(t('receipt.method'))}</div><div class="value">${escapeHtml(t(`payment.method${receipt.method[0].toUpperCase()}${receipt.method.slice(1)}`))}</div></div></div>
        ${receipt.transaction_reference ? `<p><strong>${escapeHtml(t('receipt.reference'))}:</strong> ${escapeHtml(receipt.transaction_reference)}</p>` : ''}
        <h3>${escapeHtml(t('receipt.allocations'))}</h3><table><thead><tr><th>${escapeHtml(t('receipt.collectionDate'))}</th><th>${escapeHtml(t('receipt.weight'))}</th><th>${escapeHtml(t('receipt.rate'))}</th><th>${escapeHtml(t('receipt.amount'))}</th></tr></thead><tbody>${allocationRows}</tbody></table>
        <div class="total">${escapeHtml(t('receipt.total'))}: ₹${(receipt.amount_paise / 100).toFixed(2)}</div>
        ${receipt.notes ? `<p class="note"><strong>${escapeHtml(t('receipt.note'))}:</strong> ${escapeHtml(receipt.notes)}</p>` : ''}<footer>${escapeHtml(t('receipt.footer'))}</footer></body></html>`;
      const file = await Print.printToFileAsync({ html });
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(file.uri, { mimeType: 'application/pdf', dialogTitle: t('payment.receipt') });
      else Alert.alert(t('payment.receipt'), t('payment.receiptError'));
    } catch { Alert.alert(t('payment.receipt'), t('payment.receiptError')); }
    finally { setBusyId(null); }
  };

  const statusLabel = (worker: PaymentWorkerBalance) => {
    if (worker.total_earnings_paise <= 0) return '—';
    const status = paymentState(worker.total_earnings_paise, worker.total_paid_paise);
    return t(status === 'fully_paid' ? 'payment.fullyStatus' : status === 'partially_paid' ? 'payment.partialStatus' : 'payment.unpaidStatus');
  };

  return <ScrollView style={styles.page} contentContainerStyle={styles.content}>
    <PageHeader eyebrow={t('payment.eyebrow')} title={t('payment.title')} action="/settings" />
    <Text style={styles.subtitle}>{t('payment.subtitle')}</Text>
    {farm ? <>
      <View style={styles.farmBadge}><Text style={styles.farmLabel}>{t('home.activeFarm')}</Text><Text style={styles.farmName}>{farm.name}</Text></View>
      {loading ? <ActivityIndicator color={colors.primary} style={{ marginVertical: 24 }} /> : <>
        <View style={styles.summaryGrid}>
          <SummaryCard label={t('payment.earnings')} value={money(overview.totalEarningsPaise)} />
          <SummaryCard label={t('payment.paid')} value={money(overview.totalPaidPaise)} />
          <SummaryCard label={t('payment.pending')} value={money(overview.totalPendingPaise)} emphasis />
        </View>
        <View style={styles.counts}>
          <Count label={t('payment.fullyPaid')} value={overview.fullyPaidLabourers} />
          <Count label={t('payment.partiallyPaid')} value={overview.partiallyPaidLabourers} />
          <Count label={t('payment.unpaid')} value={overview.unpaidLabourers} />
        </View>
        <Text style={styles.sectionTitle}>{t('payment.workers')}</Text>
        {workers.length ? workers.map((worker) => <View key={worker.id} style={styles.workerCard}>
          <View style={styles.workerTop}><View style={{ flex: 1 }}><Text style={styles.workerName}>{worker.full_name}</Text><Text style={styles.workerStatus}>{statusLabel(worker)}</Text></View><Text style={styles.pendingValue}>{money(worker.pending_paise)}</Text></View>
          <View style={styles.workerNumbers}><Text style={styles.small}>{t('payment.earnings')}: {money(worker.total_earnings_paise)}</Text><Text style={styles.small}>{t('payment.paid')}: {money(worker.total_paid_paise)}</Text></View>
          {worker.pending_paise > 0 ? <View style={styles.workerActions}>
            <PrimaryButton title={t('payment.pay')} onPress={() => router.push({ pathname: '/payment-entry', params: { workerId: worker.id } })} />
            <PrimaryButton title={t('payment.markPaid')} onPress={() => router.push({ pathname: '/payment-entry', params: { workerId: worker.id, full: 'true' } })} secondary />
          </View> : worker.total_earnings_paise > 0 ? <Text style={styles.noPending}>{t('payment.noPending')}</Text> : null}
        </View>) : <Text style={styles.empty}>{t('payment.noWorkers')}</Text>}

        <Text style={styles.sectionTitle}>{t('payment.history')}</Text>
        {history.length ? history.map((payment) => <View key={payment.id} style={styles.historyCard}>
          <View style={styles.historyLine}>
            <View style={{ flex: 1 }}><Text style={styles.workerName}>{payment.labourer_name}</Text><Text style={styles.small}>{payment.payment_date} · {t(`payment.method${payment.method[0].toUpperCase()}${payment.method.slice(1)}`)}{payment.reverses_payment_id ? ` · ${t('payment.reverse')}` : ''}</Text>{payment.transaction_reference ? <Text style={styles.reference}>{payment.transaction_reference}</Text> : null}</View>
            <Text style={[styles.historyAmount, payment.reverses_payment_id ? styles.reversedAmount : null]}>{payment.reverses_payment_id ? '−' : ''}{money(payment.amount_paise)}</Text>
          </View>
          <View style={styles.historyActions}>
            <Pressable style={styles.historyButton} onPress={() => void shareReceipt(payment)} disabled={busyId === payment.id}><FileText color={colors.primary} size={15} /><Text style={styles.historyButtonText}>{busyId === payment.id ? '…' : t('payment.receipt')}</Text></Pressable>
            {!payment.reverses_payment_id && !payment.has_reversal ? <Pressable style={styles.historyButton} onPress={() => confirmReverse(payment)} disabled={busyId === payment.id}><Undo2 color={colors.danger} size={15} /><Text style={[styles.historyButtonText, { color: colors.danger }]}>{t('payment.reverse')}</Text></Pressable> : null}
          </View>
        </View>) : <Text style={styles.empty}>{t('payment.noHistory')}</Text>}
      </>}
    </> : <PrimaryButton title={t('payment.noFarm')} onPress={() => router.push('/farms')} />}
  </ScrollView>;
}

function SummaryCard({ label, value, emphasis = false }: { label: string; value: string; emphasis?: boolean }) {
  return <View style={[styles.summaryCard, emphasis && styles.pendingCard]}><Text style={styles.summaryLabel}>{label}</Text><Text style={[styles.summaryValue, emphasis && styles.pendingText]}>{value}</Text></View>;
}
function Count({ label, value }: { label: string; value: number }) {
  return <View style={styles.count}><Text style={styles.countValue}>{value}</Text><Text style={styles.countLabel}>{label}</Text></View>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background }, content: { padding: 20, paddingTop: 58, paddingBottom: 36 }, subtitle: { color: colors.muted, fontSize: 13, lineHeight: 19, marginTop: 7 },
  farmBadge: { backgroundColor: colors.primarySoft, borderRadius: 13, paddingHorizontal: 13, paddingVertical: 10, marginTop: 17 }, farmLabel: { color: colors.primary, fontWeight: '800', fontSize: 9, letterSpacing: 0.8 }, farmName: { color: colors.primaryDark, fontWeight: '700', fontSize: 14, marginTop: 3 },
  summaryGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 9, marginTop: 15 }, summaryCard: { flex: 1, minWidth: '30%', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: 11 }, pendingCard: { backgroundColor: colors.primarySoft, borderColor: colors.primarySoft }, summaryLabel: { color: colors.muted, fontSize: 10, minHeight: 24 }, summaryValue: { color: colors.text, fontSize: 15, fontWeight: '800', marginTop: 7 }, pendingText: { color: colors.primaryDark },
  counts: { flexDirection: 'row', gap: 8, marginTop: 10 }, count: { flex: 1, alignItems: 'center', backgroundColor: colors.surface, borderRadius: 12, paddingVertical: 9, borderColor: colors.border, borderWidth: 1 }, countValue: { color: colors.text, fontSize: 15, fontWeight: '800' }, countLabel: { color: colors.muted, fontSize: 9, textAlign: 'center', marginTop: 4 },
  sectionTitle: { color: colors.text, fontSize: 18, fontWeight: '800', marginTop: 23, marginBottom: 9 }, workerCard: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 15, padding: 14, marginBottom: 9 }, workerTop: { flexDirection: 'row', alignItems: 'center' }, workerName: { color: colors.text, fontSize: 14, fontWeight: '700' }, workerStatus: { color: colors.muted, fontSize: 10, marginTop: 4 }, pendingValue: { color: colors.primaryDark, fontSize: 17, fontWeight: '800' }, workerNumbers: { flexDirection: 'row', gap: 15, marginTop: 10 }, small: { color: colors.muted, fontSize: 10 }, workerActions: { flexDirection: 'row', gap: 9, marginTop: 12 }, noPending: { color: colors.primary, fontSize: 11, fontWeight: '700', marginTop: 9 }, empty: { color: colors.muted, fontSize: 13, paddingVertical: 9 },
  historyCard: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 15, padding: 13, marginBottom: 9 }, historyLine: { flexDirection: 'row', alignItems: 'center' }, historyAmount: { color: colors.text, fontSize: 15, fontWeight: '800' }, reversedAmount: { color: colors.danger }, reference: { color: colors.muted, fontSize: 9, marginTop: 4 }, historyActions: { flexDirection: 'row', gap: 17, marginTop: 11, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 9 }, historyButton: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 3 }, historyButtonText: { color: colors.primary, fontSize: 11, fontWeight: '700' },
});
