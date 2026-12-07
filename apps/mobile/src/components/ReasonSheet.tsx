import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, View } from 'react-native';
import { radius, space, useColors } from '../theme/tokens';
import { Button, Field, T } from './ui';

/** Bottom sheet that asks for a short reason (different building, early departure, declining leave). */
export function ReasonSheet({
  visible,
  title,
  body,
  placeholder,
  confirmLabel = 'Submit',
  onCancel,
  onSubmit,
}: {
  visible: boolean;
  title: string;
  body?: string;
  placeholder?: string;
  confirmLabel?: string;
  onCancel: () => void;
  onSubmit: (reason: string) => Promise<void> | void;
}) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onCancel}>
      {visible ? (
        <ReasonForm title={title} body={body} placeholder={placeholder} confirmLabel={confirmLabel} onCancel={onCancel} onSubmit={onSubmit} />
      ) : null}
    </Modal>
  );
}

// Mounted fresh each time the sheet opens, so the text starts empty.
function ReasonForm({
  title,
  body,
  placeholder,
  confirmLabel,
  onCancel,
  onSubmit,
}: {
  title: string;
  body?: string;
  placeholder?: string;
  confirmLabel: string;
  onCancel: () => void;
  onSubmit: (reason: string) => Promise<void> | void;
}) {
  const c = useColors();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const tooShort = reason.trim().length < 3;

  return (
    <>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.35)' }} onPress={onCancel} />
        <View
          style={{
            backgroundColor: c.bg,
            borderTopLeftRadius: radius.xl,
            borderTopRightRadius: radius.xl,
            padding: space.lg,
            paddingBottom: space.xxl,
            gap: space.md,
          }}
        >
          <View style={{ alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: c.border }} />
          <T v="heading">{title}</T>
          {body ? <T muted>{body}</T> : null}
          <Field
            label="Reason"
            placeholder={placeholder}
            value={reason}
            onChangeText={setReason}
            multiline
            maxLength={300}
            autoFocus
            hint={`${reason.trim().length}/300`}
          />
          <View style={{ flexDirection: 'row', gap: space.md }}>
            <Button title="Cancel" variant="secondary" onPress={onCancel} style={{ flex: 1 }} />
            <Button
              title={confirmLabel}
              loading={busy}
              disabled={tooShort}
              onPress={async () => {
                setBusy(true);
                try {
                  await onSubmit(reason.trim());
                } finally {
                  setBusy(false);
                }
              }}
              style={{ flex: 1 }}
            />
          </View>
        </View>
      </KeyboardAvoidingView>
    </>
  );
}
