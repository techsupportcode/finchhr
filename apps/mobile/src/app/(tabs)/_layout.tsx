import { Feather } from '@expo/vector-icons';
import { Tabs } from 'expo-router/js-tabs';
import { useProfile } from '../../providers/queries';
import { useColors } from '../../theme/tokens';

export default function TabsLayout() {
  const c = useColors();
  const { data: profile } = useProfile();
  const isManager = !!profile?.is_manager;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: c.primary,
        tabBarInactiveTintColor: c.textFaint,
        tabBarStyle: { backgroundColor: c.tabBar, borderTopColor: c.border },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
      }}
    >
      <Tabs.Screen name="home" options={{ title: 'Home', tabBarIcon: ({ color, size }) => <Feather name="home" color={color as string} size={size - 2} /> }} />
      {/* Attendance is the index route, so staff open the app straight onto clock-in, as in FinchTrack. */}
      <Tabs.Screen
        name="index"
        options={{ title: 'Attendance', tabBarIcon: ({ color, size }) => <Feather name="clock" color={color as string} size={size - 2} /> }}
      />
      <Tabs.Screen name="leave" options={{ title: 'Leave', tabBarIcon: ({ color, size }) => <Feather name="sun" color={color as string} size={size - 2} /> }} />
      <Tabs.Screen
        name="team"
        options={{
          title: 'Team',
          href: isManager ? undefined : null,
          tabBarIcon: ({ color, size }) => <Feather name="users" color={color as string} size={size - 2} />,
        }}
      />
      <Tabs.Screen name="me" options={{ title: 'Me', tabBarIcon: ({ color, size }) => <Feather name="user" color={color as string} size={size - 2} /> }} />
    </Tabs>
  );
}
