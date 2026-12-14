import * as Location from 'expo-location';
import { useCallback, useEffect, useState } from 'react';

export type LocationStatus =
  | 'loading'
  | 'granted'
  | 'manual'
  | 'denied'
  | 'permanently_denied'
  | 'unavailable';

export interface Coordinates {
  lat: number;
  lng: number;
}

// Default map center: Keystone School of Engineering, Pune
export const DEFAULT_FALLBACK_COORDS: Coordinates = {
  lat: 18.458,
  lng: 73.896,
};

export function useLocation() {
  const [status, setStatus] = useState<LocationStatus>('loading');
  const [coords, setCoords] = useState<Coordinates>(DEFAULT_FALLBACK_COORDS);
  const [hasFix, setHasFix] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshLocation = useCallback(async () => {
    setStatus('loading');
    setError(null);

    try {
      let perm = await Location.getForegroundPermissionsAsync();
      if (perm.status !== Location.PermissionStatus.GRANTED) {
        if (!perm.canAskAgain) {
          setStatus('permanently_denied');
          setError(
            'Location permission is permanently denied. Enable Location for ResQNow in Android Settings, or tap the map to set a manual pin.'
          );
          return;
        }
        perm = await Location.requestForegroundPermissionsAsync();
      }

      if (perm.status !== Location.PermissionStatus.GRANTED) {
        setStatus(perm.canAskAgain ? 'denied' : 'permanently_denied');
        setError(
          perm.canAskAgain
            ? 'Location permission denied. Tap Refresh to allow, or tap the map to set a manual pin.'
            : 'Location permission is permanently denied. Enable Location in Android Settings, or tap the map to set a manual pin.'
        );
        return;
      }

      const servicesEnabled = await Location.hasServicesEnabledAsync();
      if (!servicesEnabled) {
        setStatus('unavailable');
        setError('Device GPS is turned off. Turn on Location in Android quick settings, or tap the map to set a manual pin.');
        return;
      }

      const position = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });

      setCoords({
        lat: position.coords.latitude,
        lng: position.coords.longitude,
      });
      setHasFix(true);
      setStatus('granted');
    } catch (err) {
      setStatus('unavailable');
      setError(
        err instanceof Error
          ? `${err.message}. Tap the map to set a manual pin.`
          : 'Unable to fetch GPS location. Tap the map to set a manual pin.'
      );
    }
  }, []);

  const setManualLocation = useCallback((customCoords: Coordinates) => {
    setCoords(customCoords);
    setHasFix(true);
    setStatus('manual');
    setError(null);
  }, []);

  useEffect(() => {
    void refreshLocation();
  }, [refreshLocation]);

  return {
    status,
    coords,
    hasFix,
    error,
    refreshLocation,
    setManualLocation,
  };
}
