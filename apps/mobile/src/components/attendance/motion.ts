import { useEffect, useState } from 'react';
import { Animated, Easing } from 'react-native';

/** An Animated.Value that lives as long as the component. */
export function useAnimatedValue(initial = 0) {
  const [value] = useState(() => new Animated.Value(initial));
  return value;
}

type Curve = 'linear' | 'out' | 'inOut';
const EASE: Record<Curve, (t: number) => number> = {
  linear: Easing.linear,
  out: Easing.out(Easing.ease),
  inOut: Easing.inOut(Easing.ease),
};

/**
 * Loops a value from 0 to 1 while `active` (and back to 0 when `yoyo`).
 * `native` false is for SVG props, which the native driver can't animate.
 */
export function useLoop(active: boolean, duration: number, { yoyo = false, curve = 'inOut' as Curve, native = true, delay = 0 } = {}) {
  const value = useAnimatedValue(0);
  useEffect(() => {
    value.setValue(0);
    if (!active) return;
    const half = yoyo ? duration / 2 : duration;
    const there = Animated.timing(value, { toValue: 1, duration: half, easing: EASE[curve], useNativeDriver: native });
    const steps = yoyo ? [there, Animated.timing(value, { toValue: 0, duration: half, easing: EASE[curve], useNativeDriver: native })] : [there];
    const anim = Animated.loop(Animated.sequence(delay ? [Animated.delay(delay), ...steps] : steps));
    anim.start();
    return () => anim.stop();
  }, [active, duration, yoyo, curve, native, delay, value]);
  return value;
}
