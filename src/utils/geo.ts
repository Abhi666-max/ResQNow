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
