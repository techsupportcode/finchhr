import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { Hero, Logo } from '../../components/Brand';
import { Button, ErrorNote, Field, T } from '../../components/ui';
import { useAuth } from '../../providers/AuthProvider';
import { space, useColors } from '../../theme/tokens';

export default function SignIn() {
  const { startSignIn } = useAuth();
  const c = useColors();
  const [staffId, setStaffId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (staffId.trim().length < 2) {
      setError('Enter your Staff ID.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const err = await startSignIn(staffId);
      if (err) setError(err);
      else router.push('/verify');
    } catch {
      setError("Couldn't reach FinchHR. Check your internet connection.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: c.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1 }}>
        <Hero>
          <Logo size={52} />
          <View style={{ gap: space.xs, marginTop: space.lg }}>
            <T v="hero" color="#FFFFFF">
              Welcome to FinchHR
            </T>
            <T color="rgba(255,255,255,0.8)">Your attendance, leave and HR records for Finchglow Holdings, in one place.</T>
          </View>
        </Hero>

        <View style={{ padding: space.lg, gap: space.lg, flex: 1 }}>
          <Field
            label="Staff ID"
            placeholder="e.g. FGL0123"
            autoCapitalize="characters"
            autoCorrect={false}
            autoComplete="off"
            returnKeyType="go"
            value={staffId}
            onChangeText={(v) => {
              setStaffId(v);
              setError(null);
            }}
            onSubmitEditing={submit}
            hint="We'll send a code to the phone number People & Culture has for you."
          />
          {error ? <ErrorNote message={error} /> : null}
          <Button title="Continue" onPress={submit} loading={busy} />

          <View style={{ flexDirection: 'row', gap: space.sm, marginTop: 'auto', paddingTop: space.xl }}>
            <Feather name="shield" size={16} color={c.textMuted} style={{ marginTop: 2 }} />
            <T v="caption" muted style={{ flex: 1, lineHeight: 18 }}>
              No passwords. Your account is locked to your phone and opens with your Face ID or fingerprint, so nobody else can sign in as you.
            </T>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
