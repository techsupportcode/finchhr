import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { radius, space } from '../theme/tokens';

export function Logo({ size = 44 }: { size?: number }) {
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.28,
        backgroundColor: 'rgba(255,255,255,0.16)',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.35)',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: size * 0.48, letterSpacing: -1 }}>F</Text>
    </View>
  );
}

/** Blue gradient header used on sign-in, lock and Home. */
export function Hero({ children, compact }: { children: ReactNode; compact?: boolean }) {
  const insets = useSafeAreaInsets();
  return (
    <LinearGradient
      colors={['#0B7FC1', '#0A5F95']}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={{
        paddingTop: insets.top + (compact ? space.md : space.xl),
        paddingBottom: compact ? space.xl : space.xxl * 1.5,
        paddingHorizontal: space.lg,
        borderBottomLeftRadius: radius.xl + 6,
        borderBottomRightRadius: radius.xl + 6,
        gap: space.md,
      }}
    >
      {children}
    </LinearGradient>
  );
}
