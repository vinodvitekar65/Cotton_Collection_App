import { StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { colors } from '@/src/theme/colors';

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return <View style={styles.wrap}>
    <Text style={styles.label}>{label}</Text>
    <TextInput {...props} placeholderTextColor={colors.muted} style={[styles.input, props.multiline && styles.multiline, props.style]} />
  </View>;
}

const styles = StyleSheet.create({
  wrap: { marginBottom: 14 },
  label: { color: colors.text, fontSize: 13, fontWeight: '700', marginBottom: 7 },
  input: { minHeight: 48, borderRadius: 12, borderColor: colors.border, borderWidth: 1, paddingHorizontal: 13, color: colors.text, backgroundColor: colors.surface, fontSize: 15 },
  multiline: { minHeight: 86, paddingTop: 12, textAlignVertical: 'top' },
});
