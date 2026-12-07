import { Feather } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { radius, space, useColors } from '../theme/tokens';
import { T } from './ui';

const DOW = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

const iso = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/** Month calendar for picking a date range. Weekends and holidays are dimmed, past days disabled. */
export function RangeCalendar({
  start,
  end,
  minDate,
  holidays = [],
  onChange,
}: {
  start: string | null;
  end: string | null;
  minDate: string;
  holidays?: string[];
  onChange: (start: string | null, end: string | null) => void;
}) {
  const c = useColors();
  const [cursor, setCursor] = useState(() => {
    const [y, m] = (start ?? minDate).split('-').map(Number);
    return { y, m: m - 1 };
  });

  const cells = useMemo(() => {
    const first = new Date(Date.UTC(cursor.y, cursor.m, 1));
    const lead = (first.getUTCDay() + 6) % 7; // Monday first
    const days = new Date(Date.UTC(cursor.y, cursor.m + 1, 0)).getUTCDate();
    const out: (string | null)[] = Array(lead).fill(null);
    for (let d = 1; d <= days; d++) out.push(iso(cursor.y, cursor.m, d));
    while (out.length % 7) out.push(null);
    return out;
  }, [cursor]);

  const title = new Date(Date.UTC(cursor.y, cursor.m, 1)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const canGoBack = iso(cursor.y, cursor.m, 1).slice(0, 7) > minDate.slice(0, 7);

  const pick = (day: string) => {
    if (!start || end || day < start) onChange(day, null);
    else onChange(start, day);
  };

  const move = (delta: number) =>
    setCursor(({ y, m }) => {
      const n = m + delta;
      return { y: y + Math.floor(n / 12), m: ((n % 12) + 12) % 12 };
    });

  return (
    <View style={{ gap: space.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Pressable onPress={() => canGoBack && move(-1)} hitSlop={10} style={{ opacity: canGoBack ? 1 : 0.3, padding: 4 }}>
          <Feather name="chevron-left" size={22} color={c.text} />
        </Pressable>
        <T v="heading">{title}</T>
        <Pressable onPress={() => move(1)} hitSlop={10} style={{ padding: 4 }}>
          <Feather name="chevron-right" size={22} color={c.text} />
        </Pressable>
      </View>
      <View style={{ flexDirection: 'row' }}>
        {DOW.map((d, i) => (
          <T key={i} v="caption" faint center style={{ flex: 1 }}>
            {d}
          </T>
        ))}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {cells.map((day, i) => {
          if (!day) return <View key={i} style={{ width: `${100 / 7}%`, aspectRatio: 1 }} />;
          const past = day < minDate;
          const weekend = i % 7 >= 5;
          const holiday = holidays.includes(day);
          const isStart = day === start;
          const isEnd = day === end;
          const inRange = !!start && !!end && day > start && day < end;
          const selected = isStart || isEnd;
          return (
            <Pressable key={i} disabled={past} onPress={() => pick(day)} style={{ width: `${100 / 7}%`, aspectRatio: 1, padding: 2 }}>
              <View
                style={{
                  flex: 1,
                  borderRadius: radius.sm,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: selected ? c.primary : inRange ? c.primarySoft : 'transparent',
                }}
              >
                <T
                  v="body"
                  color={selected ? c.onPrimary : past ? c.textFaint : weekend || holiday ? c.textMuted : c.text}
                  style={{ fontWeight: selected ? '700' : '500', textDecorationLine: holiday && !selected ? 'underline' : 'none', opacity: past ? 0.4 : 1 }}
                >
                  {String(Number(day.slice(8)))}
                </T>
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
