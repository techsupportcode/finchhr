import { Feather } from '@expo/vector-icons';
import { useEffect } from 'react';
import { Pressable, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Hero, Logo } from '../components/Brand';
import { Button, ErrorNote, T } from '../components/ui';
import { useAuth } from '../providers/AuthProvider';
import { space, useColors } from '../theme/tokens';

export default function Lock() {
  const { unlock, lockReason, signOut } = useAuth();
  const c = useColors();

  useEffect(() => {
    unlock();
  }, [unlock]);

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Hero>
        <Logo size={52} />
        <View style={{ gap: space.xs, marginTop: space.lg }}>
          <T v="hero" color="#FFFFFF">
            FinchHR is locked
          </T>
          <T color="rgba(255,255,255,0.8)">Unlock with Face ID, fingerprint or your phone passcode.</T>
        </View>
      </Hero>
      <SafeAreaView edges={['bottom']} style={{ flex: 1, padding: space.lg, gap: space.lg }}>
        {lockReason ? <ErrorNote message={lockReason} /> : null}
        <Button title="Unlock" icon="unlock" onPress={unlock} />
        <Pressable onPress={signOut} style={{ marginTop: 'auto', alignSelf: 'center', flexDirection: 'row', gap: space.sm, padding: space.md }}>
          <Feather name="log-out" size={16} color={c.textMuted} />
          <T v="label" muted>
            Sign out
          </T>
        </Pressable>
      </SafeAreaView>
    </View>
  );
}
