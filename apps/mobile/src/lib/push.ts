import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

// Show notifications as banners even while the app is open.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

/**
 * Asks for permission and returns this phone's Expo push token, or null when
 * push isn't possible (simulator, permission refused, or no EAS project yet).
 */
export async function registerForPush(): Promise<string | null> {
  if (!Device.isDevice) return null;
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'FinchHR',
      // eslint-disable-next-line import/namespace -- exported via a nested `export *` the lint rule can't follow
      importance: Notifications.AndroidImportance.HIGH,
    });
  }
  const projectId: string | undefined = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  if (!projectId) return null;

  let { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted') ({ status } = await Notifications.requestPermissionsAsync());
  if (status !== 'granted') return null;

  const token = await Notifications.getExpoPushTokenAsync({ projectId });
  return token.data;
}

/** Where a tapped notification should take the user. */
export function routeForNotification(data: Record<string, unknown> | undefined): string | null {
  switch (data?.kind) {
    case 'leave_request':
      return '/approvals';
    case 'leave_update':
      return '/leave';
    case 'profile_change':
      return '/my-details';
    case 'attendance_update':
      return '/attendance';
    case 'announcement':
    case 'device_reset':
      return '/notifications';
    default:
      return data ? '/notifications' : null;
  }
}
