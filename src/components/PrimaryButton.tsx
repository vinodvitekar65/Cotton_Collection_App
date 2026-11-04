import { Pressable, StyleSheet, Text } from 'react-native';
import { colors } from '@/src/theme/colors';

export function PrimaryButton({ title, onPress, secondary = false, disabled = false }: { title: string; onPress: () => void; secondary?: boolean; disabled?: boolean }) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.button, secondary && styles.secondary, disabled && styles.disabled, pressed && !disabled && styles.pressed]}>
    <Text style={[styles.text, secondary && styles.secondaryText]}>{title}</Text>
  </Pressable>;
}

const styles = StyleSheet.create({
  button: { minHeight: 48, borderRadius: 13, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18, marginBottom: 10 },
  secondary: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1 },
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.85 },
  text: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  secondaryText: { color: colors.text },
});
