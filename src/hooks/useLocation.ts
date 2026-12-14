import * as Location from 'expo-location';
import { useCallback, useEffect, useRef, useState } from 'react';

export type LocationStatus =
  | 'loading'
  | 'granted'
  | 'manual'
  | 'demo'
  | 'denied'
  | 'permanently_denied'
  | 'unavailable';

export interface Coordinates {
  lat: number;
  lng: number;
}

// Keystone School of Engineering, Pune (Demo Location)
export const KEYSTONE_CAMPUS_COORDS: Coordinates = {
  lat: 18.447,
  lng: 73.9374,
};

export function useLocation() {
  const [status, setStatus] = useState<LocationStatus>('loading');
  const [coords, setCoords] = useState<Coordinates>(KEYSTONE_CAMPUS_COORDS);
  const [hasFix, setHasFix] = useState(false);
  const [locationLabel, setLocationLabel] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const manualOverrideRef = useRef(false);

  const refreshLocation = useCallback(async (forceGps = true) => {
    if (forceGps) {
      manualOverrideRef.current = false;
    }
    setStatus('loading');
    setLocationLabel(null);
    setError(null);

    try {
      let perm = await Location.getForegroundPermissionsAsync();
      if (perm.status !== Location.PermissionStatus.GRANTED) {
        if (!perm.canAskAgain) {
          setStatus('permanently_denied');
          setError(
            'Location permission is permanently denied. Enable Location in Android Settings, or choose Keystone Campus / Manual Coordinates.'
          );
          return;
        }
        perm = await Location.requestForegroundPermissionsAsync();
      }

      if (perm.status !== Location.PermissionStatus.GRANTED) {
        setStatus(perm.canAskAgain ? 'denied' : 'permanently_denied');
        setError(
          perm.canAskAgain
            ? 'Location permission denied. Use Set Pickup Location to pick Keystone Campus or enter coordinates.'
            : 'Location permission is permanently denied. Use Set Pickup Location or enable Location in Android Settings.'
        );
        return;
      }

      const servicesEnabled = await Location.hasServicesEnabledAsync();
      if (!servicesEnabled) {
        setStatus('unavailable');
        setError('Device GPS is turned off. Turn on Location or use Set Pickup Location.');
        return;
      }

      const position = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });

      if (manualOverrideRef.current) return;

      setCoords({
        lat: position.coords.latitude,
        lng: position.coords.longitude,
      });
      setHasFix(true);
      setLocationLabel(null);
      setStatus('granted');
    } catch (err) {
      if (manualOverrideRef.current) return;
      setStatus('unavailable');
      setError(
        err instanceof Error
          ? `${err.message}. Use Set Pickup Location for manual or demo coordinates.`
          : 'Unable to fetch GPS location. Use Set Pickup Location.'
      );
    }
  }, []);

  const setManualLocation = useCallback((customCoords: Coordinates) => {
    manualOverrideRef.current = true;
    setCoords(customCoords);
    setHasFix(true);
    setLocationLabel(null);
    setStatus('manual');
    setError(null);
  }, []);

  const setDemoLocation = useCallback(() => {
    manualOverrideRef.current = true;
    setCoords(KEYSTONE_CAMPUS_COORDS);
    setHasFix(true);
    setLocationLabel('Keystone School of Engineering (Demo)');
    setStatus('demo');
    setError(null);
  }, []);

  useEffect(() => {
    void refreshLocation(false);
  }, [refreshLocation]);

  return {
    status,
    coords,
    hasFix,
    locationLabel,
    error,
    refreshLocation: () => refreshLocation(true),
    setManualLocation,
    setDemoLocation,
  };
}
