import { StyleSheet, Text, View } from 'react-native';
import { colors } from '@/src/theme/colors';

export function StatCard({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return <View style={styles.card}>
    <Text style={styles.label}>{label}</Text>
    <View style={styles.valueRow}><Text style={styles.value}>{value}</Text>{unit ? <Text style={styles.unit}>{unit}</Text> : null}</View>
  </View>;
}

const styles = StyleSheet.create({
  card: { width: '48%', flexGrow: 1, minHeight: 94, backgroundColor: colors.surface, borderRadius: 16, padding: 15, borderWidth: 1, borderColor: colors.border },
  label: { color: colors.muted, fontSize: 12, fontWeight: '500' },
  valueRow: { flexDirection: 'row', alignItems: 'baseline', gap: 5, marginTop: 11 },
  value: { color: colors.text, fontSize: 22, fontWeight: '800' },
  unit: { color: colors.muted, fontSize: 12 },
});
