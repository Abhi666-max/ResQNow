import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { supabase } from '@/services/supabase';
import type { EmergencyRequestStatus } from '@/types/domain';

/** Configurable demo simulation speed multiplier (1x = 2500 ms, 4x = 625 ms). */
export const SIMULATION_SPEED_MULTIPLIER = 4;
export const SIMULATION_BASE_INTERVAL_MS = 2500;
export const SIMULATION_TICK_INTERVAL_MS = Math.max(
  400,
  Math.round(SIMULATION_BASE_INTERVAL_MS / SIMULATION_SPEED_MULTIPLIER)
);

/** Preserve full road-following geometry (matches get-route-eta maxPoints = 60). */
export const SIMULATION_MAX_ROUTE_POINTS = 60;

export function isValidRoutePolyline(points: [number, number][] | null | undefined): points is [number, number][] {
  if (!Array.isArray(points) || points.length < 2) return false;
  return points.every(
    (pt) =>
      Array.isArray(pt) &&
      pt.length === 2 &&
      Number.isFinite(pt[0]) &&
      Number.isFinite(pt[1]) &&
      pt[0] >= -180 &&
      pt[0] <= 180 &&
      pt[1] >= -90 &&
      pt[1] <= 90
  );
}

interface UseSimulationTickerParams {
  requestId?: string;
  isSimulated: boolean;
  status?: EmergencyRequestStatus | string;
  routePoints?: [number, number][] | null;
  onStepped?: () => void;
}

function downsampleRoute(
  points: [number, number][],
  maxPoints = SIMULATION_MAX_ROUTE_POINTS
): [number, number][] {
  if (points.length <= maxPoints) return points;
  const result: [number, number][] = [points[0]];
  const step = (points.length - 1) / (maxPoints - 1);
  for (let i = 1; i < maxPoints - 1; i++) {
    result.push(points[Math.round(i * step)]);
  }
  result.push(points[points.length - 1]);
  return result;
}

export function useSimulationTicker({
  requestId,
  isSimulated,
  status,
  routePoints,
  onStepped,
}: UseSimulationTickerParams) {
  const inFlightRef = useRef(false);
  const appStateRef = useRef<string>(AppState.currentState ?? 'active');
  const seededLegRef = useRef<string | null>(null);
  const activeLegKeyRef = useRef<string | null>(null);
  const mountedRef = useRef(true);
  const [readyLegKey, setReadyLegKey] = useState<string | null>(null);

  const isActiveSim =
    Boolean(requestId) &&
    isSimulated &&
    (status === 'en_route' || status === 'in_transit');

  const legKey = isActiveSim && requestId
    ? `${requestId}:${status === 'in_transit' ? 'hospital' : 'pickup'}`
    : null;

  activeLegKeyRef.current = legKey;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      appStateRef.current = next;
    });
    return () => sub.remove();
  }, []);

  // Reset initialization state when the trip ends or leaves active simulated legs.
  useEffect(() => {
    if (!legKey) {
      seededLegRef.current = null;
      setReadyLegKey(null);
    }
  }, [legKey]);

  // Seed actual road-following route geometry into simulation_trips once per active leg.
  // Lifecycle-safe: a new routePoints array reference for the SAME legKey does NOT
  // cancel setReadyLegKey when init_simulated_trip resolves.
  useEffect(() => {
    if (!isActiveSim || !requestId || !legKey || !isValidRoutePolyline(routePoints)) {
      return;
    }
    if (seededLegRef.current === legKey) return;

    const targetLegKey = legKey;
    seededLegRef.current = targetLegKey;

    const roadRoute = downsampleRoute(routePoints, SIMULATION_MAX_ROUTE_POINTS);
    void (async () => {
      try {
        const { error } = await supabase.rpc('init_simulated_trip', {
          p_request_id: requestId,
          p_route_points: roadRoute,
        });
        if (error) {
          if (seededLegRef.current === targetLegKey) {
            seededLegRef.current = null;
          }
          return;
        }
        if (mountedRef.current && activeLegKeyRef.current === targetLegKey) {
          setReadyLegKey(targetLegKey);
        }
      } catch {
        if (seededLegRef.current === targetLegKey) {
          seededLegRef.current = null;
        }
      }
    })();
  }, [isActiveSim, requestId, legKey, routePoints]);

  useEffect(() => {
    if (!isActiveSim || !requestId || !legKey || readyLegKey !== legKey) return;

    const tick = async () => {
      if (inFlightRef.current || appStateRef.current !== 'active') return;
      inFlightRef.current = true;
      try {
        const { data } = await supabase.rpc('step_simulated_trip', {
          p_request_id: requestId,
        });
        const res = data as { stepped?: boolean } | null;
        if (res?.stepped && onStepped) {
          onStepped();
        }
      } catch {
        // Non-fatal: next interval or Realtime update will recover
      } finally {
        inFlightRef.current = false;
      }
    };

    const intervalId = setInterval(() => {
      void tick();
    }, SIMULATION_TICK_INTERVAL_MS);

    return () => {
      clearInterval(intervalId);
    };
  }, [isActiveSim, requestId, legKey, readyLegKey, onStepped]);
}
