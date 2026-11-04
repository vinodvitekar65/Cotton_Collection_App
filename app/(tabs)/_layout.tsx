import { Tabs } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Home, Layers3, UsersRound, Wallet, MoreHorizontal } from 'lucide-react-native';
import { colors } from '@/src/theme/colors';

export default function TabLayout() {
  const { t } = useTranslation();
  return (
    <Tabs screenOptions={{
      headerShown: false,
      tabBarActiveTintColor: colors.primary,
      tabBarInactiveTintColor: colors.muted,
      tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border, height: 64, paddingTop: 7, paddingBottom: 7 },
      tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
    }}>
      <Tabs.Screen name="index" options={{ title: t('tabs.home'), tabBarIcon: ({ color, size }) => <Home color={color} size={size} /> }} />
      <Tabs.Screen name="collection" options={{ title: t('tabs.collection'), tabBarIcon: ({ color, size }) => <Layers3 color={color} size={size} /> }} />
      <Tabs.Screen name="labourers" options={{ title: t('tabs.labourers'), tabBarIcon: ({ color, size }) => <UsersRound color={color} size={size} /> }} />
      <Tabs.Screen name="payments" options={{ title: t('tabs.payments'), tabBarIcon: ({ color, size }) => <Wallet color={color} size={size} /> }} />
      <Tabs.Screen name="more" options={{ title: t('tabs.more'), tabBarIcon: ({ color, size }) => <MoreHorizontal color={color} size={size} /> }} />
    </Tabs>
  );
}
