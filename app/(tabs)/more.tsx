import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ChevronRight, Languages, Sprout, CalendarDays, ChartNoAxesCombined, FileText, RotateCcw, CircleUserRound } from 'lucide-react-native';
import { colors } from '@/src/theme/colors';

const items = [
  { icon: CircleUserRound, title: 'profile', route: '/account' as const },
  { icon: Sprout, title: 'farms', route: '/farms' as const },
  { icon: CalendarDays, title: 'seasons', route: '/seasons' as const },
  { icon: RotateCcw, title: 'yesni', route: '/yesnis' as const },
  { icon: ChartNoAxesCombined, title: 'analytics', route: '/analytics' as const },
  { icon: FileText, title: 'reports', route: '/reports' as const },
  { icon: Languages, title: 'settings', route: '/settings' as const },
];

export default function MoreScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  return <ScrollView style={styles.page} contentContainerStyle={styles.content}>
    <Text style={styles.eyebrow}>{t('home.eyebrow')}</Text>
    <Text style={styles.title}>{t('pages.more')}</Text>
    <Text style={styles.subtitle}>{t('pages.moreBody')}</Text>
    <View style={styles.list}>{items.map(({ icon: Icon, title, route }) => <Pressable key={title} onPress={() => router.push(route)} style={styles.row}>
      <View style={styles.icon}><Icon color={colors.primary} size={20} /></View>
      <Text style={styles.rowTitle}>{title === 'analytics' ? t('analytics.title') : title === 'reports' ? t('reports.title') : title === 'yesni' ? t('yesni.title') : t(`more.${title}`)}</Text>
      <ChevronRight color={colors.muted} size={20} />
    </Pressable>)}</View>
  </ScrollView>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background }, content: { padding: 20, paddingTop: 58 },
  eyebrow: { color: colors.primary, fontSize: 11, fontWeight: '800', letterSpacing: 1.2 }, title: { color: colors.text, fontSize: 27, fontWeight: '800', marginTop: 5 }, subtitle: { color: colors.muted, fontSize: 14, lineHeight: 20, marginTop: 7 },
  list: { marginTop: 22, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 16, paddingHorizontal: 14 }, row: { minHeight: 62, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: colors.border, gap: 11 }, icon: { width: 37, height: 37, borderRadius: 11, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }, rowTitle: { color: colors.text, flex: 1, fontSize: 14, fontWeight: '700' },
});
