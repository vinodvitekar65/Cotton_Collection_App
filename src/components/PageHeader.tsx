import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Link } from 'expo-router';
import { Settings2 } from 'lucide-react-native';
import { colors } from '@/src/theme/colors';

export function PageHeader({ eyebrow, title, action }: { eyebrow: string; title: string; action?: '/settings' }) {
  return <View style={styles.row}>
    <View style={{ flex: 1 }}>
      <Text style={styles.eyebrow}>{eyebrow}</Text>
      <Text style={styles.title}>{title}</Text>
    </View>
    {action ? <Link href={action} asChild><Pressable accessibilityRole="button" accessibilityLabel="Settings" style={styles.button}><Settings2 size={21} color={colors.text} /></Pressable></Link> : null}
  </View>;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  eyebrow: { color: colors.primary, fontSize: 11, fontWeight: '700', letterSpacing: 1.3, textTransform: 'uppercase', marginBottom: 5 },
  title: { color: colors.text, fontSize: 27, fontWeight: '800', letterSpacing: -0.6 },
  button: { width: 42, height: 42, borderRadius: 14, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
});
