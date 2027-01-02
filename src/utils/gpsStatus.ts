export type FleetGpsStatusKind = 'live' | 'idle_demo' | 'stale' | 'none';

export interface FleetGpsStatus {
  kind: FleetGpsStatusKind;
  label: string | null;
}

export interface FleetGpsStatusInput {
  isActive: boolean;
  isSimulated: boolean;
  driverAvailability: string;
  operationalStatus: string;
  lastLocationAt: string | null | undefined;
  nowMs?: number;
}

const ACTIVE_TRIP_STATUSES = new Set(['assigned', 'en_route', 'arrived', 'in_transit']);

export function getFleetGpsStatus(input: FleetGpsStatusInput): FleetGpsStatus {
  if (!input.isActive || input.driverAvailability !== 'online') {
    return { kind: 'none', label: null };
  }

  const nowMs = input.nowMs ?? Date.now();
  const parsedMs = input.lastLocationAt ? Date.parse(input.lastLocationAt) : Number.NaN;
  const ageSeconds = Number.isFinite(parsedMs) ? (nowMs - parsedMs) / 1000 : Number.POSITIVE_INFINITY;
  const isFresh = Number.isFinite(ageSeconds) && ageSeconds <= 60;

  if (isFresh) {
    return { kind: 'live', label: 'GPS Live' };
  }

  const isIdle = !ACTIVE_TRIP_STATUSES.has(input.operationalStatus);
  if (input.isSimulated && isIdle) {
    return { kind: 'idle_demo', label: 'Idle Demo Base' };
  }

  return { kind: 'stale', label: 'GPS Stale' };
}
