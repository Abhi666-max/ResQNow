export const DEMO_HOSPITAL = {
  name: 'Keystone Demo Hospital (Simulated)',
  lat: 18.4562,
  lng: 73.9285,
} as const;

export function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

export function estimateEtaSeconds(distanceMeters: number, speedKmh = 30): number {
  if (distanceMeters <= 25) return 0;
  return Math.max(30, Math.round((distanceMeters / 1000 / speedKmh) * 3600));
}

export function interpolateRoutePoints(
  startLng: number,
  startLat: number,
  endLng: number,
  endLat: number,
  steps = 16
): Array<[number, number]> {
  const points: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    points.push([
      Number((startLng + (endLng - startLng) * t).toFixed(6)),
      Number((startLat + (endLat - startLat) * t).toFixed(6)),
    ]);
  }
  return points;
}

export function formatEta(seconds: number | null): string {
  if (seconds === null) return '-- min';
  if (seconds < 60) return '< 1 min';
  const mins = Math.ceil(seconds / 60);
  return `${mins} min`;
}

export function formatDistance(meters: number | null): string {
  if (meters === null) return '-- km';
  if (meters < 1000) return `${meters} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

export function calculateBearingDegrees(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const toDeg = (rad: number) => (rad * 180) / Math.PI;
  const lat1 = toRad(fromLat);
  const lat2 = toRad(toLat);
  const dLng = toRad(toLng - fromLng);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

export function trimRouteFromPosition(
  routePoints: Array<[number, number]>,
  currentLng: number,
  currentLat: number
): Array<[number, number]> {
  if (!Array.isArray(routePoints) || routePoints.length < 2) {
    return routePoints ?? [];
  }
  if (!Number.isFinite(currentLng) || !Number.isFinite(currentLat)) {
    return routePoints;
  }

  let bestIdx = 0;
  let bestDistSq = Infinity;

  for (let i = 0; i < routePoints.length - 1; i++) {
    const [ax, ay] = routePoints[i];
    const [bx, by] = routePoints[i + 1];
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    const t =
      lenSq > 0
        ? Math.max(0, Math.min(1, ((currentLng - ax) * dx + (currentLat - ay) * dy) / lenSq))
        : 0;
    const px = ax + t * dx;
    const py = ay + t * dy;
    const distSq = (currentLng - px) ** 2 + (currentLat - py) ** 2;
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      bestIdx = i;
    }
  }

  const remaining = routePoints.slice(bestIdx + 1);
  if (remaining.length === 0) {
    return [[currentLng, currentLat], routePoints[routePoints.length - 1]];
  }
  return [[currentLng, currentLat], ...remaining];
}

export function computeRouteRemainingMeters(
  points: Array<[number, number]>
): number {
  if (!Array.isArray(points) || points.length < 2) return 0;
  let total = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const [lng1, lat1] = points[i];
    const [lng2, lat2] = points[i + 1];
    total += haversineDistanceMeters(lat1, lng1, lat2, lng2);
  }
  return total;
}
