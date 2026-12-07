import * as Location from 'expo-location';

export type Fix = { lat: number; lng: number; accuracy: number | null; mocked: boolean };

export class LocationError extends Error {
  constructor(public code: 'permission_denied' | 'services_off' | 'timeout') {
    super(code);
  }
}

/** One accurate position for clock in/out. Rejects with a LocationError code. */
export async function getFix(timeoutMs = 15000): Promise<Fix> {
  const { status } = await Location.requestForegroundPermissionsAsync();
  if (status !== 'granted') throw new LocationError('permission_denied');
  if (!(await Location.hasServicesEnabledAsync())) throw new LocationError('services_off');

  const position = await Promise.race([
    Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
    new Promise<never>((_, reject) => setTimeout(() => reject(new LocationError('timeout')), timeoutMs)),
  ]);
  return {
    lat: position.coords.latitude,
    lng: position.coords.longitude,
    accuracy: position.coords.accuracy ?? null,
    mocked: position.mocked === true,
  };
}

export const locationMessages: Record<LocationError['code'], string> = {
  permission_denied: 'Allow location access for FinchHR in Settings to clock in.',
  services_off: 'Turn on Location Services to clock in.',
  timeout: "Couldn't get your location. Move closer to a window and try again.",
};
