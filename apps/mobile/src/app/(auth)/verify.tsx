import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, ErrorNote, Notice, T } from '../../components/ui';
import { useAuth } from '../../providers/AuthProvider';
import { radius, space, useColors } from '../../theme/tokens';

const RESEND_AFTER = 30;

export default function Verify() {
  const { challenge, verifyCode, resendCode } = useAuth();
  const c = useColors();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wait, setWait] = useState(RESEND_AFTER);
  const input = useRef<ComponentRef<typeof TextInput>>(null);

  useEffect(() => {
    const t = setInterval(() => setWait((w) => (w > 0 ? w - 1 : 0)), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!challenge) router.replace('/sign-in');
  }, [challenge]);

  const submit = async (value = code) => {
    if (value.length !== 6) return;
    setBusy(true);
    setError(null);
    try {
      const err = await verifyCode(value);
      if (err) {
        setError(err);
        setCode('');
        input.current?.focus();
      }
    } catch {
      setError("Couldn't reach FinchHR. Check your internet connection.");
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setError(null);
    setCode('');
    const err = await resendCode();
    if (err) setError(err);
    else setWait(RESEND_AFTER);
  };

  if (!challenge) return null;

  const where = challenge.channel === 'whatsapp' ? 'on WhatsApp' : 'by SMS';
  const digits = code.padEnd(6, ' ').split('');

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.lg, gap: space.lg }}>
          <Pressable onPress={() => router.back()} hitSlop={12} style={{ alignSelf: 'flex-start' }}>
            <Feather name="arrow-left" size={24} color={c.text} />
          </Pressable>

          <View style={{ gap: space.sm }}>
            <T v="title">{challenge.firstName ? `Hi ${challenge.firstName}, check your phone` : 'Check your phone'}</T>
            <T muted>
              {challenge.maskedPhone
                ? `We sent a 6-digit code ${where} to ${challenge.maskedPhone}.`
                : 'Enter the 6-digit code to continue.'}
            </T>
          </View>

          {challenge.devCode ? (
            <Notice tone="warning" icon="tool">
              Test account. Your code is {challenge.devCode}.
            </Notice>
          ) : null}

          <Pressable onPress={() => input.current?.focus()} style={{ flexDirection: 'row', gap: space.sm, justifyContent: 'space-between' }}>
            {digits.map((d, i) => {
              const active = i === code.length && !busy;
              return (
                <View
                  key={i}
                  style={{
                    flex: 1,
                    aspectRatio: 0.82,
                    borderRadius: radius.md,
                    borderWidth: active ? 2 : 1,
                    borderColor: error ? c.danger : active ? c.primary : c.border,
                    backgroundColor: c.card,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <T v="title">{d.trim()}</T>
                </View>
              );
            })}
          </Pressable>
          <TextInput
            ref={input}
            value={code}
            onChangeText={(v) => {
              const clean = v.replace(/[^0-9]/g, '').slice(0, 6);
              setCode(clean);
              setError(null);
              if (clean.length === 6) submit(clean);
            }}
            keyboardType="number-pad"
            textContentType="oneTimeCode"
            autoComplete="sms-otp"
            autoFocus
            maxLength={6}
            style={{ position: 'absolute', opacity: 0, height: 1, width: 1 }}
          />

          {error ? <ErrorNote message={error} /> : null}

          <Button title="Verify" onPress={() => submit()} loading={busy} disabled={code.length !== 6} />

          <Pressable onPress={resend} disabled={wait > 0} style={{ alignSelf: 'center', padding: space.sm }}>
            <T v="label" color={wait > 0 ? c.textFaint : c.primary}>
              {wait > 0 ? `Resend code in ${wait}s` : 'Resend code'}
            </T>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
