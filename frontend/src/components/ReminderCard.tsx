import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';

import { api } from '@/api/client';
import { useColors } from '@/hooks/useColors';
import { currentEndpoint, remindersSupported, subscribe, timezone, unsubscribe } from '@/lib/reminders';

/** A notification each morning with what to wear. */
export function ReminderCard() {
  const colors = useColors();
  const [on, setOn] = useState<string | null>(null);
  const [time, setTime] = useState('07:30');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);

  useEffect(() => {
    void (async () => {
      const endpoint = await currentEndpoint();
      if (!endpoint) return;
      const r = await api.post<{ time: string | null }>('/api/reminders/find', { endpoint });
      if (r.time) {
        setOn(r.time);
        setTime(r.time);
      }
    })().catch(() => {});
  }, []);

  const run = async (work: () => Promise<string>) => {
    setBusy(true);
    setNote(null);
    try {
      setNote({ text: await work() });
    } catch (err) {
      setNote({ text: err instanceof Error ? err.message : "That didn't work.", bad: true });
    } finally {
      setBusy(false);
    }
  };

  const save = () =>
    run(async () => {
      const clock = /^(\d{1,2}):?(\d{2})$/.exec(time.trim());
      if (!clock || Number(clock[1]) > 23 || Number(clock[2]) > 59) throw new Error('Enter a time like 07:30.');
      const at = `${clock[1].padStart(2, '0')}:${clock[2]}`;
      const { publicKey } = await api.get<{ publicKey: string }>('/api/reminders/key');
      await api.put('/api/reminders', { subscription: await subscribe(publicKey), time: at, timezone: timezone() });
      setTime(at);
      setOn(at);
      return `On. You'll hear from ZORA around ${at} each day.`;
    });

  const off = () =>
    run(async () => {
      const endpoint = await currentEndpoint();
      if (endpoint) await api.delete('/api/reminders', { endpoint });
      await unsubscribe();
      setOn(null);
      return 'Reminders are off.';
    });

  const test = () =>
    run(async () => {
      await api.post('/api/reminders/test', { endpoint: await currentEndpoint() });
      return 'Sent. It should appear in a moment.';
    });

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.hairline }]}>
      <Text style={[styles.text, { color: colors.mutedForeground }]}>
        {remindersSupported ? 'Today’s look as a notification, even with ZORA closed. Uses 24-hour time.' : 'Morning reminders work in the web app on Android and desktop browsers.'}
      </Text>
      {remindersSupported && (
        <View style={styles.row}>
          <TextInput value={time} onChangeText={(v) => setTime(v.slice(0, 5))} keyboardType="numbers-and-punctuation" accessibilityLabel="Reminder time" style={[styles.input, { color: colors.text, borderColor: colors.hairline, backgroundColor: colors.background }]} />
          <Button label={busy ? 'Working…' : on ? 'Save time' : 'Turn on'} onPress={save} disabled={busy} filled />
          {on ? <Button label="Send a test" onPress={test} disabled={busy} /> : null}
          {on ? <Button label="Turn off" onPress={off} disabled={busy} /> : null}
        </View>
      )}
      {note && <Text style={[styles.text, { color: note.bad ? colors.danger : colors.success }]}>{note.text}</Text>}
    </View>
  );
}

function Button({ label, onPress, filled, disabled }: { label: string; onPress: () => void; filled?: boolean; disabled?: boolean }) {
  const colors = useColors();
  return (
    <TouchableOpacity onPress={onPress} disabled={disabled} accessibilityRole="button" style={[styles.button, filled ? { backgroundColor: colors.brass, borderColor: colors.brass } : { borderColor: colors.hairline }, disabled && { opacity: 0.5 }]}>
      <Text style={[styles.buttonText, { color: filled ? colors.onBrass : colors.text }]}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 20, padding: 16, gap: 12 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  input: { width: 80, height: 40, borderRadius: 14, borderWidth: 1, textAlign: 'center', fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 15 },
  button: { height: 40, paddingHorizontal: 14, borderRadius: 20, borderWidth: 1, justifyContent: 'center' },
  text: { fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 13, lineHeight: 19 },
  buttonText: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 13 },
});
