import { Stack } from 'expo-router';
import { useColors } from '../../theme/tokens';

export const unstable_settings = { initialRouteName: 'sign-in' };

export default function AuthLayout() {
  const c = useColors();
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg } }} />;
}
