import assert from 'node:assert/strict';
import test from 'node:test';

// Re-implement pure helpers identically to src/components/TripMap.tsx so Node can
// execute tests without pulling in React Native / MapLibre native modules.
interface TripMapCoord {
  lat: number;
  lng: number;
}

function isValidCoord(c: TripMapCoord | null | undefined): c is TripMapCoord {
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

function selectTripDestination(params: {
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

const PICKUP = { lat: 18.4555, lng: 73.9329 };
const HOSPITAL = { lat: 18.474, lng: 73.937 };

test('isValidCoord rejects null, NaN, and out-of-range coordinates', () => {
  assert.equal(isValidCoord(null), false);
  assert.equal(isValidCoord(undefined), false);
  assert.equal(isValidCoord({ lat: Number.NaN, lng: 73.93 }), false);
  assert.equal(isValidCoord({ lat: 91, lng: 73.93 }), false);
  assert.equal(isValidCoord({ lat: 18.45, lng: 181 }), false);
  assert.equal(isValidCoord(PICKUP), true);
});

test('selectTripDestination chooses pickup during assigned and en_route', () => {
  assert.deepEqual(
    selectTripDestination({ status: 'assigned', pickup: PICKUP, hospital: HOSPITAL }),
    { kind: 'pickup', coord: PICKUP }
  );
  assert.deepEqual(
    selectTripDestination({ status: 'en_route', pickup: PICKUP, hospital: HOSPITAL }),
    { kind: 'pickup', coord: PICKUP }
  );
});

test('selectTripDestination keeps pickup during arrived and switches to hospital only on in_transit', () => {
  assert.deepEqual(
    selectTripDestination({ status: 'arrived', pickup: PICKUP, hospital: HOSPITAL }),
    { kind: 'pickup', coord: PICKUP }
  );
  assert.deepEqual(
    selectTripDestination({ status: 'in_transit', pickup: PICKUP, hospital: HOSPITAL }),
    { kind: 'hospital', coord: HOSPITAL }
  );
  assert.equal(
    selectTripDestination({ status: 'completed', pickup: PICKUP, hospital: HOSPITAL }),
    null
  );
  assert.equal(
    selectTripDestination({ status: 'cancelled', pickup: PICKUP, hospital: HOSPITAL }),
    null
  );
});

test('selectTripDestination returns null when both pickup and hospital are invalid', () => {
  assert.equal(
    selectTripDestination({ status: 'en_route', pickup: null, hospital: null }),
    null
  );
});

function calculateBearingDegrees(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const toDeg = (rad: number) => (rad * 180) / Math.PI;
  const dLng = toRad(lng2 - lng1);
  const y = Math.sin(dLng) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

function computeRouteBearing(
  ambulance: TripMapCoord | null,
  routeCoords?: [number, number][] | null,
  fallbackBearing = 0
): number {
  if (!isValidCoord(ambulance) || !Array.isArray(routeCoords) || routeCoords.length < 2) {
    return fallbackBearing;
  }
  let closestIdx = 0;
  let closestDistSq = Number.POSITIVE_INFINITY;
  for (let i = 0; i < routeCoords.length; i++) {
    const [lng, lat] = routeCoords[i];
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
    const distSq = (lat - ambulance.lat) ** 2 + (lng - ambulance.lng) ** 2;
    if (distSq < closestDistSq) {
      closestDistSq = distSq;
      closestIdx = i;
    }
  }
  for (let i = closestIdx + 1; i < routeCoords.length; i++) {
    const [nextLng, nextLat] = routeCoords[i];
    if (Math.abs(nextLat - ambulance.lat) > 1e-6 || Math.abs(nextLng - ambulance.lng) > 1e-6) {
      return calculateBearingDegrees(ambulance.lat, ambulance.lng, nextLat, nextLng);
    }
  }
  for (let i = closestIdx - 1; i >= 0; i--) {
    const [prevLng, prevLat] = routeCoords[i];
    const [curLng, curLat] = routeCoords[closestIdx];
    if (Math.abs(curLat - prevLat) > 1e-6 || Math.abs(curLng - prevLng) > 1e-6) {
      return calculateBearingDegrees(prevLat, prevLng, curLat, curLng);
    }
  }
  return fallbackBearing;
}

test('computeRouteBearing handles North, South, East, West, duplicate points, and endpoint', () => {
  const north = computeRouteBearing({ lat: 18.4, lng: 73.9 }, [[73.9, 18.4], [73.9, 18.5]]);
  assert.ok(north < 1 || north > 359);

  const south = computeRouteBearing({ lat: 18.5, lng: 73.9 }, [[73.9, 18.5], [73.9, 18.4]]);
  assert.ok(Math.abs(south - 180) < 1);

  const east = computeRouteBearing({ lat: 18.4, lng: 73.9 }, [[73.9, 18.4], [74.0, 18.4]]);
  assert.ok(Math.abs(east - 90) < 1);

  const west = computeRouteBearing({ lat: 18.4, lng: 74.0 }, [[74.0, 18.4], [73.9, 18.4]]);
  assert.ok(Math.abs(west - 270) < 1);

  // Duplicate consecutive point skipped cleanly
  const dup = computeRouteBearing({ lat: 18.4, lng: 73.9 }, [[73.9, 18.4], [73.9, 18.4], [73.9, 18.5]]);
  assert.ok(dup < 1 || dup > 359);

  // Endpoint uses previous segment direction instead of resetting to 0
  const endpoint = computeRouteBearing({ lat: 18.4, lng: 73.9 }, [[73.9, 18.5], [73.9, 18.4]]);
  assert.ok(Math.abs(endpoint - 180) < 1);
});
