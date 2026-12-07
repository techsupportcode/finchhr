import { QueryClientProvider } from '@tanstack/react-query';
import * as Notifications from 'expo-notifications';
import { router, Stack, type Href } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from '../providers/AuthProvider';
import { routeForNotification } from '../lib/push';
import { keys, queryClient } from '../providers/queries';
import { useColors } from '../theme/tokens';

SplashScreen.preventAutoHideAsync().catch(() => undefined);

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <RootNavigator />
        </AuthProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

function RootNavigator() {
  const { status } = useAuth();
  const c = useColors();

  useEffect(() => {
    if (status !== 'loading') SplashScreen.hideAsync().catch(() => undefined);
    // Nothing from a previous person's session should survive a sign-out.
    if (status === 'signed_out') queryClient.clear();
  }, [status]);

  if (status === 'loading') return null;

  const header = {
    headerShown: true,
    headerShadowVisible: false,
    headerStyle: { backgroundColor: c.bg },
    headerTintColor: c.primary,
    headerTitleStyle: { color: c.text, fontWeight: '600' as const },
    headerBackButtonDisplayMode: 'minimal' as const,
  };

  return (
    <>
      <StatusBar style="auto" />
      {status === 'ready' ? <NotificationBridge /> : null}
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg } }}>
        <Stack.Protected guard={status === 'signed_out'}>
          <Stack.Screen name="(auth)" />
        </Stack.Protected>
        <Stack.Protected guard={status === 'locked'}>
          <Stack.Screen name="lock" options={{ animation: 'fade' }} />
        </Stack.Protected>
        <Stack.Protected guard={status === 'ready'}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="leave-request" options={{ ...header, title: 'Request leave', presentation: 'modal' }} />
          <Stack.Screen name="approvals" options={{ ...header, title: 'Approvals' }} />
          <Stack.Screen name="notifications" options={{ ...header, title: 'Notifications' }} />
          <Stack.Screen name="directory" options={{ ...header, title: 'Directory' }} />
          <Stack.Screen name="my-details" options={{ ...header, title: 'Personal details' }} />
          <Stack.Screen name="change-details" options={{ ...header, title: 'Request a change', presentation: 'modal' }} />
        </Stack.Protected>
      </Stack>
    </>
  );
}

// Opens the right screen when a notification is tapped, and refreshes data when one arrives.
function NotificationBridge() {
  const response = Notifications.useLastNotificationResponse();

  useEffect(() => {
    if (!response) return;
    const route = routeForNotification(response.notification.request.content.data as Record<string, unknown> | undefined);
    Notifications.clearLastNotificationResponse();
    if (route) router.push(route as Href);
  }, [response]);

  useEffect(() => {
    const sub = Notifications.addNotificationReceivedListener(() => {
      queryClient.invalidateQueries({ queryKey: keys.notifications });
      queryClient.invalidateQueries({ queryKey: ['leave'] });
      queryClient.invalidateQueries({ queryKey: ['me'] });
    });
    return () => sub.remove();
  }, []);

  return null;
}
