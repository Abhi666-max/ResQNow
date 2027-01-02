import assert from 'node:assert/strict';
import test from 'node:test';

type TripStatus =
  | 'requested'
  | 'assigned'
  | 'en_route'
  | 'arrived'
  | 'in_transit'
  | 'completed'
  | 'cancelled';

interface Coord {
  lat: number;
  lng: number;
}

const VALID_TRANSITIONS: Record<TripStatus, TripStatus[]> = {
  requested: ['assigned', 'cancelled'],
  assigned: ['en_route', 'cancelled'],
  en_route: ['arrived', 'cancelled'],
  arrived: ['in_transit', 'cancelled'],
  in_transit: ['completed'],
  completed: [],
  cancelled: [],
};

function canTransition(from: TripStatus, to: TripStatus): boolean {
  return VALID_TRANSITIONS[from].includes(to);
}

function haversineMeters(a: Coord, b: Coord): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const x =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

function validateArrival(params: {
  ambulance: Coord;
  pickup: Coord;
  accuracyMeters: number;
  locationAgeSeconds: number;
  maxDistanceMeters?: number;
  maxAgeSeconds?: number;
  maxAccuracyMeters?: number;
}): { ok: boolean; reason?: string } {
  const maxDist = params.maxDistanceMeters ?? 250;
  const maxAge = params.maxAgeSeconds ?? 30;
  const maxAcc = params.maxAccuracyMeters ?? 100;

  if (!Number.isFinite(params.locationAgeSeconds) || params.locationAgeSeconds > maxAge) {
    return { ok: false, reason: 'STALE_GPS' };
  }
  if (!Number.isFinite(params.accuracyMeters) || params.accuracyMeters > maxAcc) {
    return { ok: false, reason: 'POOR_GPS_ACCURACY' };
  }
  const dist = haversineMeters(params.ambulance, params.pickup);
  if (dist > maxDist) {
    return { ok: false, reason: 'TOO_FAR_FROM_PICKUP' };
  }
  return { ok: true };
}

function isRoadPolylineValid(
  coords: Array<[number, number]>,
  source: 'ors' | 'osrm' | 'fallback'
): boolean {
  if (source === 'fallback') return false;
  if (!Array.isArray(coords) || coords.length < 2) return false;
  return coords.every(
    ([lng, lat]) =>
      Number.isFinite(lng) &&
      Number.isFinite(lat) &&
      lng >= -180 &&
      lng <= 180 &&
      lat >= -90 &&
      lat <= 90
  );
}

function shouldApplyGpsUpdate(currentTs: number, incomingTs: number): boolean {
  return Number.isFinite(incomingTs) && incomingTs > currentTs;
}

const PICKUP: Coord = { lat: 18.4555, lng: 73.9329 };
const FAR_AMBULANCE: Coord = { lat: 18.4722, lng: 73.9358 }; // ~1.88 km away
const NEAR_AMBULANCE: Coord = { lat: 18.456, lng: 73.9331 }; // ~60 m away

test('A. Lifecycle transitions enforce strict sequential progression', () => {
  assert.equal(canTransition('requested', 'assigned'), true);
  assert.equal(canTransition('assigned', 'en_route'), true);
  assert.equal(canTransition('en_route', 'arrived'), true);
  assert.equal(canTransition('arrived', 'in_transit'), true);
  assert.equal(canTransition('in_transit', 'completed'), true);
  assert.equal(canTransition('assigned', 'arrived'), false);
  assert.equal(canTransition('en_route', 'completed'), false);
  assert.equal(canTransition('completed', 'en_route'), false);
  assert.equal(canTransition('in_transit', 'cancelled'), false);
});

test('B. Early arrival is rejected when ambulance is too far from pickup', () => {
  const result = validateArrival({
    ambulance: FAR_AMBULANCE,
    pickup: PICKUP,
    accuracyMeters: 15,
    locationAgeSeconds: 4,
  });
  assert.deepEqual(result, { ok: false, reason: 'TOO_FAR_FROM_PICKUP' });
});

test('C. Valid arrival is accepted within geofence with fresh accurate GPS', () => {
  const result = validateArrival({
    ambulance: NEAR_AMBULANCE,
    pickup: PICKUP,
    accuracyMeters: 20,
    locationAgeSeconds: 5,
  });
  assert.deepEqual(result, { ok: true });
});

test('D. Stale or inaccurate GPS is rejected on arrival', () => {
  assert.deepEqual(
    validateArrival({
      ambulance: NEAR_AMBULANCE,
      pickup: PICKUP,
      accuracyMeters: 15,
      locationAgeSeconds: 90,
    }),
    { ok: false, reason: 'STALE_GPS' }
  );
  assert.deepEqual(
    validateArrival({
      ambulance: NEAR_AMBULANCE,
      pickup: PICKUP,
      accuracyMeters: 250,
      locationAgeSeconds: 5,
    }),
    { ok: false, reason: 'POOR_GPS_ACCURACY' }
  );
});

test('F & G & H. Road polyline rejects fallback straight lines and invalid coordinates', () => {
  assert.equal(
    isRoadPolylineValid(
      [
        [73.9329, 18.4555],
        [73.934, 18.46],
      ],
      'fallback'
    ),
    false
  );
  assert.equal(
    isRoadPolylineValid(
      [
        [73.9329, 18.4555],
        [73.9335, 18.458],
        [73.9342, 18.461],
      ],
      'osrm'
    ),
    true
  );
  assert.equal(isRoadPolylineValid([[200, 18.45], [73.93, 18.46]], 'ors'), false);
});

test('I & K. Out-of-order and duplicate GPS events are ignored', () => {
  assert.equal(shouldApplyGpsUpdate(1000, 999), false);
  assert.equal(shouldApplyGpsUpdate(1000, 1000), false);
  assert.equal(shouldApplyGpsUpdate(1000, 1004), true);
});

function validateArrivalBackendPolicy(params: {
  currentStatus: TripStatus;
  role: 'patient' | 'driver' | 'admin';
  isOwner: boolean;
  isRequestSimulated: boolean;
  isAmbulanceSimulated: boolean;
  ambulance: Coord | null;
  pickup: Coord | null;
  locationAgeSeconds: number | null;
}): { ok: boolean; error?: string } {
  if (params.currentStatus !== 'en_route') {
    return { ok: false, error: 'INVALID_TRANSITION' };
  }
  if (params.role !== 'admin' && !params.isOwner) {
    return { ok: false, error: 'UNAUTHORIZED' };
  }
  if (params.isRequestSimulated && params.isAmbulanceSimulated) {
    return { ok: true };
  }
  if (!params.ambulance || !params.pickup) {
    return { ok: false, error: 'INVALID_LOCATION' };
  }
  if (params.locationAgeSeconds === null || params.locationAgeSeconds > 60) {
    return { ok: false, error: 'STALE_LOCATION' };
  }
  if (haversineMeters(params.ambulance, params.pickup) > 150) {
    return { ok: false, error: 'TOO_FAR_FROM_PICKUP' };
  }
  return { ok: true };
}

test('Backend policy: missing GPS, unauthorized driver, and duplicate arrival are rejected', () => {
  assert.deepEqual(
    validateArrivalBackendPolicy({
      currentStatus: 'en_route',
      role: 'driver',
      isOwner: true,
      isRequestSimulated: false,
      isAmbulanceSimulated: false,
      ambulance: null,
      pickup: PICKUP,
      locationAgeSeconds: 5,
    }),
    { ok: false, error: 'INVALID_LOCATION' }
  );
  assert.deepEqual(
    validateArrivalBackendPolicy({
      currentStatus: 'en_route',
      role: 'driver',
      isOwner: false,
      isRequestSimulated: false,
      isAmbulanceSimulated: false,
      ambulance: NEAR_AMBULANCE,
      pickup: PICKUP,
      locationAgeSeconds: 5,
    }),
    { ok: false, error: 'UNAUTHORIZED' }
  );
  assert.deepEqual(
    validateArrivalBackendPolicy({
      currentStatus: 'arrived',
      role: 'driver',
      isOwner: true,
      isRequestSimulated: false,
      isAmbulanceSimulated: false,
      ambulance: NEAR_AMBULANCE,
      pickup: PICKUP,
      locationAgeSeconds: 5,
    }),
    { ok: false, error: 'INVALID_TRANSITION' }
  );
});

test('Backend policy: simulated exemption requires BOTH request and ambulance to be simulated', () => {
  assert.deepEqual(
    validateArrivalBackendPolicy({
      currentStatus: 'en_route',
      role: 'driver',
      isOwner: true,
      isRequestSimulated: true,
      isAmbulanceSimulated: true,
      ambulance: FAR_AMBULANCE,
      pickup: PICKUP,
      locationAgeSeconds: 5,
    }),
    { ok: true }
  );
  assert.deepEqual(
    validateArrivalBackendPolicy({
      currentStatus: 'en_route',
      role: 'driver',
      isOwner: true,
      isRequestSimulated: true,
      isAmbulanceSimulated: false,
      ambulance: FAR_AMBULANCE,
      pickup: PICKUP,
      locationAgeSeconds: 5,
    }),
    { ok: false, error: 'TOO_FAR_FROM_PICKUP' }
  );
});

test('Backend policy: 150 m geofence and 60 s freshness boundaries', () => {
  assert.deepEqual(
    validateArrivalBackendPolicy({
      currentStatus: 'en_route',
      role: 'driver',
      isOwner: true,
      isRequestSimulated: false,
      isAmbulanceSimulated: false,
      ambulance: NEAR_AMBULANCE,
      pickup: PICKUP,
      locationAgeSeconds: 60,
    }),
    { ok: true }
  );
  assert.deepEqual(
    validateArrivalBackendPolicy({
      currentStatus: 'en_route',
      role: 'driver',
      isOwner: true,
      isRequestSimulated: false,
      isAmbulanceSimulated: false,
      ambulance: NEAR_AMBULANCE,
      pickup: PICKUP,
      locationAgeSeconds: 61,
    }),
    { ok: false, error: 'STALE_LOCATION' }
  );
});

function isTimestampFresh(locationAgeSeconds: number | null): boolean {
  if (locationAgeSeconds === null || !Number.isFinite(locationAgeSeconds)) {
    return false;
  }
  return locationAgeSeconds <= 60 && locationAgeSeconds >= -5;
}

test('Freshness guard: rejects NULL, >60s old, and >5s future timestamps', () => {
  assert.equal(isTimestampFresh(null), false);
  assert.equal(isTimestampFresh(61), false);
  assert.equal(isTimestampFresh(-5), true);
  assert.equal(isTimestampFresh(-6), false);
  assert.equal(isTimestampFresh(4), true);
});

function isDisplayableRoute(route: {
  source: 'ors' | 'osrm' | 'fallback';
  route_points: Array<[number, number]>;
  distance_meters: number;
  duration_seconds: number;
} | null): boolean {
  if (!route) return false;
  if (route.source === 'fallback') return false;
  if (!Array.isArray(route.route_points) || route.route_points.length < 2) return false;
  return true;
}

test('Display guard: fallback or empty routes never display 0 m / 0 min as valid', () => {
  assert.equal(isDisplayableRoute(null), false);
  assert.equal(
    isDisplayableRoute({
      source: 'fallback',
      route_points: [],
      distance_meters: 0,
      duration_seconds: 0,
    }),
    false
  );
  assert.equal(
    isDisplayableRoute({
      source: 'osrm',
      route_points: [[73.9329, 18.4555]],
      distance_meters: 100,
      duration_seconds: 20,
    }),
    false
  );
  assert.equal(
    isDisplayableRoute({
      source: 'ors',
      route_points: [
        [73.9329, 18.4555],
        [73.934, 18.46],
      ],
      distance_meters: 520,
      duration_seconds: 95,
    }),
    true
  );
});

function formatDriverTripError(raw: string): string {
  if (raw.includes('TOO_FAR_FROM_PICKUP')) {
    const distMatch = raw.match(/(\d+(?:\.\d+)?)\s*m\s+from/i);
    return distMatch
      ? `You are ${distMatch[1]} m from the pickup. Move within 150 m before marking Arrived.`
      : 'Move within 150 m of the patient pickup location before marking Arrived.';
  }
  if (raw.includes('STALE_LOCATION')) {
    return 'Your GPS location is outdated. Refresh GPS and try again.';
  }
  if (raw.includes('INVALID_LOCATION')) {
    return 'A valid GPS location is required. Check location permission and GPS settings, then retry.';
  }
  if (raw.includes('ROUTE_UNAVAILABLE')) {
    return 'Road route is currently unavailable. Please retry when connectivity improves.';
  }
  if (/network|fetch|timeout/i.test(raw)) {
    return 'Network issue while updating trip status. Please check your connection and try again.';
  }
  return 'Unable to update trip status. Please try again.';
}

test('Driver error mapping hides raw DB prefixes and preserves helpful distance', () => {
  const tooFar = formatDriverTripError(
    'TOO_FAR_FROM_PICKUP: You are 420 m from the patient pickup (must be within 150 m).'
  );
  assert.equal(tooFar.includes('TOO_FAR_FROM_PICKUP'), false);
  assert.equal(tooFar.includes('420 m'), true);
  assert.equal(tooFar.includes('150 m'), true);

  const stale = formatDriverTripError('STALE_LOCATION: Ambulance GPS location is stale.');
  assert.equal(stale.includes('STALE_LOCATION'), false);
  assert.equal(stale.includes('outdated'), true);

  const invalid = formatDriverTripError('INVALID_LOCATION: Missing coordinates.');
  assert.equal(invalid.includes('INVALID_LOCATION'), false);
  assert.equal(invalid.includes('permission'), true);

  const route = formatDriverTripError('ROUTE_UNAVAILABLE');
  assert.equal(route.includes('ROUTE_UNAVAILABLE'), false);
  assert.equal(route.includes('unavailable'), true);

  const net = formatDriverTripError('TypeError: Network request failed');
  assert.equal(net.includes('Network issue'), true);

  const unknown = formatDriverTripError('PGRST999: unexpected internal error');
  assert.equal(unknown.includes('PGRST999'), false);
  assert.equal(unknown, 'Unable to update trip status. Please try again.');
});

const DISPATCH_WAVES_M = [3000, 5000, 10000, 25000] as const;

interface SimCandidate {
  id: string;
  distMeters: number;
  isActive: boolean;
  isOnline: boolean;
  isAvailable: boolean;
  isSimulated: boolean;
  locationAgeSeconds: number;
}

function selectNextWaveCandidate(
  candidates: SimCandidate[],
  alreadyOfferedIds: Set<string>,
  hasPendingOffer: boolean
): { candidateId: string; waveRadiusMeters: number } | { status: 'pending' | 'no_ambulance' } {
  if (hasPendingOffer) return { status: 'pending' };

  for (const radius of DISPATCH_WAVES_M) {
    const eligible = candidates
      .filter(
        (c) =>
          c.isActive &&
          c.isOnline &&
          c.isAvailable &&
          (c.isSimulated || c.locationAgeSeconds <= 60) &&
          c.distMeters <= radius &&
          !alreadyOfferedIds.has(c.id)
      )
      .sort((a, b) => a.distMeters - b.distMeters);

    if (eligible.length > 0) {
      return { candidateId: eligible[0].id, waveRadiusMeters: radius };
    }
  }
  return { status: 'no_ambulance' };
}

test('Dispatch V2: waves expand 3km -> 5km -> 10km -> 25km and avoid duplicate offers', () => {
  const candidates: SimCandidate[] = [
    { id: 'a1', distMeters: 2000, isActive: true, isOnline: true, isAvailable: true, isSimulated: false, locationAgeSeconds: 5 },
    { id: 'a2', distMeters: 4500, isActive: true, isOnline: true, isAvailable: true, isSimulated: false, locationAgeSeconds: 5 },
    { id: 'a3', distMeters: 9000, isActive: true, isOnline: true, isAvailable: true, isSimulated: false, locationAgeSeconds: 5 },
    { id: 'a4', distMeters: 18000, isActive: true, isOnline: true, isAvailable: true, isSimulated: false, locationAgeSeconds: 5 },
    { id: 'inactive', distMeters: 500, isActive: false, isOnline: true, isAvailable: true, isSimulated: false, locationAgeSeconds: 5 },
    { id: 'stale', distMeters: 600, isActive: true, isOnline: true, isAvailable: true, isSimulated: false, locationAgeSeconds: 120 },
  ];

  const offered = new Set<string>();
  // Pending offer prevents duplicate dispatch and premature no_ambulance
  assert.deepEqual(selectNextWaveCandidate(candidates, offered, true), { status: 'pending' });

  const w1 = selectNextWaveCandidate(candidates, offered, false);
  assert.deepEqual(w1, { candidateId: 'a1', waveRadiusMeters: 3000 });
  offered.add('a1');

  const w2 = selectNextWaveCandidate(candidates, offered, false);
  assert.deepEqual(w2, { candidateId: 'a2', waveRadiusMeters: 5000 });
  offered.add('a2');

  const w3 = selectNextWaveCandidate(candidates, offered, false);
  assert.deepEqual(w3, { candidateId: 'a3', waveRadiusMeters: 10000 });
  offered.add('a3');

  const w4 = selectNextWaveCandidate(candidates, offered, false);
  assert.deepEqual(w4, { candidateId: 'a4', waveRadiusMeters: 25000 });
  offered.add('a4');

  assert.deepEqual(selectNextWaveCandidate(candidates, offered, false), { status: 'no_ambulance' });
});
