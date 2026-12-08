import { useQuery } from '@tanstack/react-query';
import { LinearGradient } from 'expo-linear-gradient';
import { Animated, Easing, useWindowDimensions, View } from 'react-native';
import Svg, { Circle, Defs, G, Path, RadialGradient, Stop } from 'react-native-svg';
import { useEffect } from 'react';
import { useLook } from './look';
import { useAnimatedValue, useLoop } from './motion';

type Kind = 'sunny' | 'cloudy' | 'rainy' | 'storm' | 'night';

// Lagos; live weather from Open-Meteo (no key), as in FinchTrack.
const LAT = 6.5244;
const LNG = 3.3792;

function classify(code: number, isDay: number, precip: number, cloud: number): Kind {
  if (code >= 95 && precip >= 1) return 'storm';
  if (precip >= 1 && ((code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95)) return 'rainy';
  if (!isDay) return 'night';
  if (cloud >= 70 || code >= 45) return 'cloudy';
  return 'sunny';
}

async function fetchWeather(): Promise<Kind> {
  const res = await fetch(
    `https://api.open-meteo.com/v1/forecast?latitude=${LAT}&longitude=${LNG}&current=weather_code,is_day,precipitation,cloud_cover&timezone=Africa%2FLagos`,
  );
  const cur = (await res.json())?.current;
  if (!cur) throw new Error('weather unavailable');
  return classify(Number(cur.weather_code ?? 0), Number(cur.is_day ?? 1), Number(cur.precipitation ?? 0), Number(cur.cloud_cover ?? 0));
}

function fallback(): Kind {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Africa/Lagos' }).format(new Date()));
  return hour >= 6 && hour < 19 ? 'sunny' : 'night';
}

const TINT: Record<Kind, { color: string; end: number }> = {
  sunny: { color: 'rgba(255,214,120,0.35)', end: 0.55 },
  cloudy: { color: 'rgba(150,165,185,0.35)', end: 0.6 },
  rainy: { color: 'rgba(90,115,150,0.38)', end: 0.65 },
  storm: { color: 'rgba(55,65,95,0.5)', end: 0.7 },
  night: { color: 'rgba(30,40,90,0.45)', end: 0.65 },
};

/** FinchTrack's live weather behind the attendance screen: sun, clouds, rain, storm or night sky. */
export function WeatherBackdrop({ height }: { height: number }) {
  const { data } = useQuery({ queryKey: ['weather-backdrop'], queryFn: fetchWeather, refetchInterval: 15 * 60_000, staleTime: 10 * 60_000, retry: 1 });
  const kind: Kind = data ?? fallback();
  const look = useLook();
  const { width } = useWindowDimensions();
  const tint = TINT[kind];
  const cloudColor = kind === 'rainy' || kind === 'storm' ? 'rgba(140,150,170,0.6)' : look.dark ? 'rgba(180,190,210,0.18)' : 'rgba(255,255,255,0.85)';

  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height, overflow: 'hidden' }}>
      <LinearGradient colors={[tint.color, 'rgba(255,255,255,0)']} locations={[0, tint.end]} style={{ position: 'absolute', top: 0, left: 0, right: 0, height }} />
      {kind === 'sunny' ? <Sun /> : null}
      {kind === 'night' ? <NightSky width={width} /> : null}
      {kind !== 'night' ? (
        <>
          <Cloud top={60} width={110} duration={55000} offset={0} color={cloudColor} opacity={kind === 'sunny' ? 0.55 : 1} screen={width} />
          <Cloud top={150} width={90} duration={75000} offset={0.4} color={cloudColor} opacity={kind === 'sunny' ? 0.4 : 0.7} screen={width} />
          {kind !== 'sunny' ? <Cloud top={20} width={130} duration={65000} offset={0.23} color={cloudColor} opacity={0.8} screen={width} /> : null}
        </>
      ) : null}
      {kind === 'rainy' || kind === 'storm' ? Array.from({ length: 40 }).map((_, i) => <Drop key={i} i={i} width={width} height={height} />) : null}
      {kind === 'storm' ? <Flash /> : null}
    </View>
  );
}

function Sun() {
  const pulse = useLoop(true, 5000, { yoyo: true });
  const spin = useLoop(true, 60000, { curve: 'linear' });
  const rays = Array.from({ length: 20 }, (_, i) => i * 18);
  return (
    <>
      <Animated.View style={{ position: 'absolute', top: -170, right: -160, width: 420, height: 420, opacity: 0.35, transform: [{ rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }}>
        <Svg width={420} height={420} viewBox="-210 -210 420 420">
          <Defs>
            <RadialGradient id="rayfade" cx="0" cy="0" r="210" gradientUnits="userSpaceOnUse">
              <Stop offset="0.2" stopColor="rgb(255,200,80)" stopOpacity={0.5} />
              <Stop offset="0.65" stopColor="rgb(255,200,80)" stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <G>
            {rays.map((deg) => {
              const a1 = (deg * Math.PI) / 180;
              const a2 = ((deg + 6) * Math.PI) / 180;
              return <Path key={deg} d={`M0 0 L${210 * Math.cos(a1)} ${210 * Math.sin(a1)} L${210 * Math.cos(a2)} ${210 * Math.sin(a2)} Z`} fill="url(#rayfade)" />;
            })}
          </G>
        </Svg>
      </Animated.View>
      <Animated.View
        style={{
          position: 'absolute',
          top: -50,
          right: -40,
          width: 180,
          height: 180,
          opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 0.85] }),
          transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.08] }) }],
        }}
      >
        <Svg width={180} height={180}>
          <Defs>
            <RadialGradient id="sun" cx="90" cy="90" r="90" gradientUnits="userSpaceOnUse">
              <Stop offset="0" stopColor="#FFD76A" />
              <Stop offset="0.45" stopColor="#FFB833" />
              <Stop offset="0.7" stopColor="#FFB833" stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Circle cx={90} cy={90} r={90} fill="url(#sun)" />
        </Svg>
      </Animated.View>
    </>
  );
}

function Cloud({ top, width, duration, offset, color, opacity, screen }: { top: number; width: number; duration: number; offset: number; color: string; opacity: number; screen: number }) {
  const t = useAnimatedValue(offset);
  useEffect(() => {
    // Start part-way across (like a negative CSS delay), then loop the full trip.
    const first = Animated.timing(t, { toValue: 1, duration: duration * (1 - offset), easing: Easing.linear, useNativeDriver: true });
    const loop = Animated.loop(Animated.timing(t, { toValue: 1, duration, easing: Easing.linear, useNativeDriver: true }), { iterations: -1, resetBeforeIteration: true });
    t.setValue(offset);
    const run = Animated.sequence([first, Animated.timing(t, { toValue: 0, duration: 0, useNativeDriver: true }), loop]);
    run.start();
    return () => run.stop();
  }, [t, duration, offset]);
  const h = 44;
  return (
    <Animated.View
      style={{
        position: 'absolute',
        top: top - 18,
        left: 0,
        width: width + 80,
        height: h + 24,
        opacity,
        transform: [{ translateX: t.interpolate({ inputRange: [0, 1], outputRange: [-160 - width, screen * 1.1] }) }],
      }}
    >
      <View style={{ position: 'absolute', top: 18, left: 0, width, height: h, borderRadius: h, backgroundColor: color }} />
      <View style={{ position: 'absolute', top: 0, left: 24, width: 56, height: 56, borderRadius: 28, backgroundColor: color }} />
      <View style={{ position: 'absolute', top: 12, left: 66, width: 48, height: 48, borderRadius: 24, backgroundColor: color }} />
    </Animated.View>
  );
}

function Drop({ i, width, height }: { i: number; width: number; height: number }) {
  const duration = 700 + ((i * 7) % 5) * 100;
  const t = useLoop(true, duration, { curve: 'linear', delay: ((i * 0.13) % 1.2) * 1000 });
  return (
    <Animated.View
      style={{
        position: 'absolute',
        top: -20,
        left: ((i * 37) % 100) * (width / 100),
        width: 1.5,
        height: 18,
        transform: [{ translateY: t.interpolate({ inputRange: [0, 1], outputRange: [0, height * 1.1] }) }],
      }}
    >
      <LinearGradient colors={['rgba(110,150,210,0)', 'rgba(110,150,210,0.75)']} style={{ flex: 1 }} />
    </Animated.View>
  );
}

function Flash() {
  const t = useLoop(true, 7000, { curve: 'linear' });
  return (
    <Animated.View
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: '#FFFFFF',
        opacity: t.interpolate({ inputRange: [0, 0.92, 0.94, 0.96, 0.98, 1], outputRange: [0, 0, 0.35, 0, 0.2, 0] }),
      }}
    />
  );
}

function NightSky({ width }: { width: number }) {
  const moon = useLoop(true, 6000, { yoyo: true });
  return (
    <>
      <Animated.View style={{ position: 'absolute', top: 30, right: 30, width: 60, height: 60, transform: [{ scale: moon.interpolate({ inputRange: [0, 1], outputRange: [1, 1.08] }) }] }}>
        {/* Crescent, like FinchTrack's box-shadow moon. */}
        <Svg width={60} height={60} viewBox="-20 0 80 66">
          <Path d="M16 6 A30 30 0 0 0 16 66 A40 40 0 0 1 16 6 Z" fill="#F3F0D8" />
        </Svg>
      </Animated.View>
      {Array.from({ length: 24 }).map((_, i) => (
        <Star key={i} left={((i * 41) % 100) * (width / 100)} top={((i * 23) % 55) * 3.2} delay={(i % 6) * 500} />
      ))}
    </>
  );
}

function Star({ left, top, delay }: { left: number; top: number; delay: number }) {
  const t = useLoop(true, 3000, { yoyo: true, delay });
  return <Animated.View style={{ position: 'absolute', left, top, width: 2, height: 2, borderRadius: 1, backgroundColor: '#FFFFFF', opacity: t.interpolate({ inputRange: [0, 1], outputRange: [1, 0.15] }) }} />;
}
