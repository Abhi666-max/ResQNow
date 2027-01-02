import { useCallback, useEffect, useMemo, useRef } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { CameraRef } from '@maplibre/maplibre-react-native';
import { calculateBearingDegrees, trimRouteFromPosition } from '@/utils/geo';
import MapLibre from '@/utils/maplibre';

/** Default facing direction of assets/images/ambulance-top.png (0 = North / up). */
export const AMBULANCE_ICON_OFFSET_DEGREES = 0;

/** Minimum segment delta (~11 m) to avoid noisy bearing flips on dense vertices. */
const MIN_BEARING_DELTA_DEG = 0.0001;

export function computeRouteBearing(
  ambulance: TripMapCoord | null,
  routeCoords?: [number, number][] | null,
  fallbackBearing = 0
): number {
  if (!isValidCoord(ambulance) || !Array.isArray(routeCoords) || routeCoords.length < 2) {
    return fallbackBearing;
  }

  // Find the closest vertex on the route to the ambulance's current position
  let closestIdx = 0;
  let closestDistSq = Number.POSITIVE_INFINITY;
  for (let i = 0; i < routeCoords.length; i++) {
    const [lng, lat] = routeCoords[i];
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
    const dLat = lat - ambulance.lat;
    const dLng = lng - ambulance.lng;
    const distSq = dLat * dLat + dLng * dLng;
    if (distSq < closestDistSq) {
      closestDistSq = distSq;
      closestIdx = i;
    }
  }

  const [baseLng, baseLat] = routeCoords[closestIdx];
  if (Number.isFinite(baseLng) && Number.isFinite(baseLat)) {
    // Look forward along the route polyline for a vertex far enough ahead to give a stable road heading
    for (let i = closestIdx + 1; i < routeCoords.length; i++) {
      const [nextLng, nextLat] = routeCoords[i];
      if (!Number.isFinite(nextLng) || !Number.isFinite(nextLat)) continue;
      if (
        Math.abs(nextLat - baseLat) >= MIN_BEARING_DELTA_DEG ||
        Math.abs(nextLng - baseLng) >= MIN_BEARING_DELTA_DEG
      ) {
        return (calculateBearingDegrees(baseLat, baseLng, nextLat, nextLng) + AMBULANCE_ICON_OFFSET_DEGREES) % 360;
      }
    }
  }

  // At the endpoint, look backward from the previous distinct vertex to the last point
  for (let i = closestIdx - 1; i >= 0; i--) {
    const [prevLng, prevLat] = routeCoords[i];
    const [curLng, curLat] = routeCoords[closestIdx];
    if (!Number.isFinite(prevLng) || !Number.isFinite(prevLat)) continue;
    if (
      Math.abs(curLat - prevLat) >= MIN_BEARING_DELTA_DEG ||
      Math.abs(curLng - prevLng) >= MIN_BEARING_DELTA_DEG
    ) {
      return (calculateBearingDegrees(prevLat, prevLng, curLat, curLng) + AMBULANCE_ICON_OFFSET_DEGREES) % 360;
    }
  }

  return fallbackBearing;
}

export const OPENFREEMAP_LIBERTY_STYLE = 'https://tiles.openfreemap.org/styles/liberty';

export interface TripMapCoord {
  lat: number;
  lng: number;
}

export interface TripMapProps {
  ambulance: TripMapCoord | null;
  pickup: TripMapCoord | null;
  hospital?: TripMapCoord | null;
  status?: string | null;
  routeCoords?: [number, number][] | null; // [lng, lat][]
  label?: string;
}

export function isValidCoord(c: TripMapCoord | null | undefined): c is TripMapCoord {
  if (!c) return false;
  return (
    Number.isFinite(c.lat) &&
    Number.isFinite(c.lng) &&
    c.lat >= -90 &&
    c.lat <= 90 &&
    c.lng >= -180 &&
    c.lng <= 180
  );
}

export function selectTripDestination(params: {
  status?: string | null;
  pickup: TripMapCoord | null;
  hospital?: TripMapCoord | null;
}): { kind: 'pickup' | 'hospital'; coord: TripMapCoord } | null {
  const { status, pickup, hospital } = params;
  if (status === 'completed' || status === 'cancelled') {
    return null;
  }
  if (status === 'in_transit' && isValidCoord(hospital)) {
    return { kind: 'hospital', coord: hospital };
  }
  if (isValidCoord(pickup)) {
    return { kind: 'pickup', coord: pickup };
  }
  if (status === 'in_transit' && isValidCoord(hospital)) {
    return { kind: 'hospital', coord: hospital };
  }
  return null;
}

export function TripMap({
  ambulance,
  pickup,
  hospital,
  status,
  routeCoords,
}: TripMapProps) {
  const validAmb = isValidCoord(ambulance) ? ambulance : null;
  const destination = selectTripDestination({ status, pickup, hospital });
  const cameraRef = useRef<CameraRef | null>(null);
  const lastBearingRef = useRef<number>(0);
  const lastFramedLegRef = useRef<string | null>(null);

  const initialCenter = useMemo<[number, number]>(() => {
    if (validAmb && destination) {
      return [
        (validAmb.lng + destination.coord.lng) / 2,
        (validAmb.lat + destination.coord.lat) / 2,
      ];
    }
    if (validAmb) return [validAmb.lng, validAmb.lat];
    if (destination) return [destination.coord.lng, destination.coord.lat];
    return [73.9329, 18.4555];
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const recenterTo = useCallback((target: [number, number], zoom = 14.5) => {
    cameraRef.current?.easeTo({ center: target, zoom, duration: 500 });
  }, []);

  const handleRecenter = useCallback(() => {
    if (validAmb) {
      recenterTo([validAmb.lng, validAmb.lat], 15);
    } else if (destination) {
      recenterTo([destination.coord.lng, destination.coord.lat], 14.5);
    }
  }, [validAmb, destination, recenterTo]);

  // Frame the map once on initial valid coords and once when switching between pickup and hospital legs.
  // Uses fitBounds so both ambulance and destination stay visible even on long hospital routes.
  // Never re-center on every 625 ms ambulance tick so the user always retains smooth map control.
  useEffect(() => {
    const legKey = destination ? destination.kind : validAmb ? 'amb-only' : null;
    if (!legKey) return;
    if (lastFramedLegRef.current === legKey) return;
    if (!validAmb && !destination) return;

    lastFramedLegRef.current = legKey;
    const cam = cameraRef.current;
    if (validAmb && destination && cam && typeof cam.fitBounds === 'function') {
      const sw: [number, number] = [
        Math.min(validAmb.lng, destination.coord.lng),
        Math.min(validAmb.lat, destination.coord.lat),
      ];
      const ne: [number, number] = [
        Math.max(validAmb.lng, destination.coord.lng),
        Math.max(validAmb.lat, destination.coord.lat),
      ];
      // Avoid degenerate zero-area bounds when ambulance is right at the destination
      if (Math.abs(ne[0] - sw[0]) > 0.0005 || Math.abs(ne[1] - sw[1]) > 0.0005) {
        cam.fitBounds([sw[0], sw[1], ne[0], ne[1]], {
          padding: { top: 72, right: 56, bottom: 72, left: 56 },
          duration: 600,
        });
        return;
      }
    }
    if (validAmb) {
      recenterTo([validAmb.lng, validAmb.lat], 14.5);
    } else if (destination) {
      recenterTo([destination.coord.lng, destination.coord.lat], 14.5);
    }
  }, [validAmb, destination, recenterTo]);

  const ambBearing = useMemo(() => {
    const next = computeRouteBearing(validAmb, routeCoords, lastBearingRef.current);
    lastBearingRef.current = next;
    return next;
  }, [validAmb, routeCoords]);

  const ambGeoJson = useMemo(
    () => ({
      type: 'FeatureCollection' as const,
      features: validAmb
        ? [
            {
              type: 'Feature' as const,
              id: 'active-ambulance',
              geometry: { type: 'Point' as const, coordinates: [validAmb.lng, validAmb.lat] },
              properties: { bearing: ambBearing },
            },
          ]
        : [],
    }),
    [validAmb, ambBearing]
  );

  const destGeoJson = useMemo(
    () => ({
      type: 'FeatureCollection' as const,
      features: destination
        ? [
            {
              type: 'Feature' as const,
              id: `dest-${destination.kind}`,
              geometry: {
                type: 'Point' as const,
                coordinates: [destination.coord.lng, destination.coord.lat],
              },
              properties: { kind: destination.kind },
            },
          ]
        : [],
    }),
    [destination]
  );

  const showActiveRoute =
    status !== 'arrived' && status !== 'completed' && status !== 'cancelled';

  const trimmedRouteCoords = useMemo(() => {
    if (!showActiveRoute || !routeCoords || routeCoords.length < 2) {
      return null;
    }
    if (!validAmb) {
      return routeCoords;
    }
    const trimmed = trimRouteFromPosition(routeCoords, validAmb.lng, validAmb.lat);
    return trimmed.length >= 2 ? trimmed : routeCoords;
  }, [routeCoords, showActiveRoute, validAmb]);

  const routeGeoJson = useMemo(
    () => ({
      type: 'FeatureCollection' as const,
      features:
        trimmedRouteCoords && trimmedRouteCoords.length >= 2
          ? [
              {
                type: 'Feature' as const,
                geometry: { type: 'LineString' as const, coordinates: trimmedRouteCoords },
                properties: {},
              },
            ]
          : [],
    }),
    [trimmedRouteCoords]
  );

  if (!MapLibre) {
    return (
      <View className="flex-1 items-center justify-center bg-slate-100">
        <Text className="text-xs text-slate-600">
          Interactive map is available on the ResQNow mobile app.
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <MapLibre.Map
        style={{ flex: 1 }}
        mapStyle={OPENFREEMAP_LIBERTY_STYLE}
        logo={false}
        attribution={false}
      >
        <MapLibre.Camera
          ref={cameraRef}
          initialViewState={{
            center: initialCenter,
            zoom: 13.5,
          }}
        />

        <MapLibre.GeoJSONSource id="shared-trip-route" data={routeGeoJson}>
          <MapLibre.Layer
            id="shared-trip-route-line"
            type="line"
            paint={{
              'line-color': destination?.kind === 'hospital' ? '#0D9488' : '#4F46E5',
              'line-width': 4,
              'line-opacity': 0.9,
            }}
          />
        </MapLibre.GeoJSONSource>

        <MapLibre.GeoJSONSource id="shared-trip-dest" data={destGeoJson}>
          <MapLibre.Layer
            id="shared-trip-dest-dot"
            type="circle"
            paint={{
              'circle-radius': 8,
              'circle-color': destination?.kind === 'hospital' ? '#0D9488' : '#E11D48',
              'circle-stroke-width': 2.5,
              'circle-stroke-color': '#FFFFFF',
            }}
          />
        </MapLibre.GeoJSONSource>

        <MapLibre.Images images={{ ambulance: require('../../assets/images/ambulance-top.png') }} />

        <MapLibre.GeoJSONSource id="shared-trip-ambulance" data={ambGeoJson}>
          <MapLibre.Layer
            id="shared-trip-ambulance-icon"
            type="symbol"
            layout={{
              'icon-image': 'ambulance',
              'icon-size': 0.16,
              'icon-anchor': 'center',
              'icon-rotate': ['get', 'bearing'],
              'icon-rotation-alignment': 'map',
              'icon-allow-overlap': true,
              'icon-ignore-placement': true,
            }}
          />
        </MapLibre.GeoJSONSource>
      </MapLibre.Map>

      {(validAmb || destination) && (
        <Pressable
          onPress={handleRecenter}
          accessibilityRole="button"
          accessibilityLabel="Recenter map on ambulance"
          style={({ pressed }) => [styles.recenterButton, pressed && styles.recenterButtonPressed]}
        >
          <View style={styles.locateOuter}>
            <View style={styles.locateInner} />
          </View>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    position: 'relative',
  },
  recenterButton: {
    position: 'absolute',
    right: 12,
    bottom: 12,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 4,
    elevation: 4,
  },
  recenterButtonPressed: {
    backgroundColor: '#F1F5F9',
    transform: [{ scale: 0.96 }],
  },
  locateOuter: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: '#0F172A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  locateInner: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#4F46E5',
  },
});
