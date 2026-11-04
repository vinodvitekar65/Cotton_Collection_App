import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import * as Crypto from 'expo-crypto';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { ArrowDownToLine, ArrowUpFromLine } from 'lucide-react-native';
import { createSQLiteBackup, restoreSQLiteBackup } from '@/src/db/database';
import { SCHEMA_VERSION } from '@/src/db/schema';
import { decodeBase64, encodeBase64, parseBackupEnvelope } from '@/src/features/backup/format';
import { colors } from '@/src/theme/colors';

export default function BackupScreen() {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const exportBackup = async () => {
    setBusy(true); setMessage('');
    try {
      const bytes = await createSQLiteBackup();
      const data = encodeBase64(bytes);
      const sha256 = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, data);
      const envelope = { format: 'kapus-sqlite-backup', schemaVersion: SCHEMA_VERSION, createdAt: new Date().toISOString(), sha256, data };
      const uri = `${FileSystem.cacheDirectory}kapus-backup-${new Date().toISOString().slice(0, 10)}.json`;
      await FileSystem.writeAsStringAsync(uri, JSON.stringify(envelope), { encoding: FileSystem.EncodingType.UTF8 });
      if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device.');
      await Sharing.shareAsync(uri, { mimeType: 'application/json', dialogTitle: t('backup.exportTitle') });
      setMessage(t('backup.exported'));
    } catch { setMessage(t('backup.failed')); }
    finally { setBusy(false); }
  };

  const importBackup = async () => {
    const picked = await DocumentPicker.getDocumentAsync({ type: ['application/json', 'text/json'], copyToCacheDirectory: true });
    if (picked.canceled) return;
    Alert.alert(t('backup.restoreConfirm'), t('backup.restoreBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('backup.restoreAction'), style: 'destructive', onPress: () => void performRestore(picked.assets[0].uri) },
    ]);
  };

  const performRestore = async (uri: string) => {
    setBusy(true); setMessage('');
    try {
      const json = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.UTF8 });
      const envelope = parseBackupEnvelope(json);
      if (envelope.schemaVersion > SCHEMA_VERSION) throw new Error('This backup was made by a newer app version.');
      const actual = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, envelope.data);
      if (actual !== envelope.sha256) throw new Error('Backup checksum failed.');
      await restoreSQLiteBackup(decodeBase64(envelope.data));
      setMessage(t('backup.restored'));
    } catch { setMessage(t('backup.restoreFailed')); }
    finally { setBusy(false); }
  };

  return <ScrollView style={styles.page} contentContainerStyle={styles.content}>
    <Text style={styles.eyebrow}>KAPUS</Text>
    <Text style={styles.title}>{t('backup.title')}</Text>
    <Text style={styles.subtitle}>{t('backup.description')}</Text>
    <Pressable disabled={busy} onPress={() => void exportBackup()} style={[styles.action, busy && styles.disabled]}><View style={styles.icon}><ArrowDownToLine color={colors.primary} size={21} /></View><View style={styles.copy}><Text style={styles.actionTitle}>{t('backup.exportTitle')}</Text><Text style={styles.actionBody}>{t('backup.exportBody')}</Text></View></Pressable>
    <Pressable disabled={busy} onPress={() => void importBackup()} style={[styles.action, busy && styles.disabled]}><View style={styles.icon}><ArrowUpFromLine color={colors.primary} size={21} /></View><View style={styles.copy}><Text style={styles.actionTitle}>{t('backup.restoreTitle')}</Text><Text style={styles.actionBody}>{t('backup.restoreDescription')}</Text></View></Pressable>
    {busy ? <Text style={styles.status}>{t('backup.working')}</Text> : null}
    {message ? <Text accessibilityLiveRegion="polite" style={styles.status}>{message}</Text> : null}
  </ScrollView>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background }, content: { padding: 20, paddingTop: 32 },
  eyebrow: { color: colors.primary, fontSize: 11, fontWeight: '800', letterSpacing: 1.4, marginBottom: 6 }, title: { color: colors.text, fontSize: 27, fontWeight: '800' }, subtitle: { color: colors.muted, fontSize: 14, lineHeight: 21, marginTop: 8, marginBottom: 22 },
  action: { minHeight: 92, padding: 15, borderRadius: 15, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, flexDirection: 'row', alignItems: 'center', gap: 13, marginBottom: 12 }, disabled: { opacity: 0.55 }, icon: { width: 43, height: 43, borderRadius: 13, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }, copy: { flex: 1 }, actionTitle: { color: colors.text, fontSize: 15, fontWeight: '700' }, actionBody: { color: colors.muted, fontSize: 12, lineHeight: 17, marginTop: 4 }, status: { color: colors.primaryDark, marginTop: 10, fontSize: 13, lineHeight: 19 },
});
