import { supabase } from '@/services/supabase';
import {
  estimateEtaSeconds,
  haversineDistanceMeters,
  interpolateRoutePoints,
} from '@/utils/geo';

export interface RouteEtaResult {
  distance_meters: number;
  duration_seconds: number;
  route_points: Array<[number, number]>;
  source: 'ors' | 'osrm' | 'fallback';
}

export interface FetchRouteEtaParams {
  originLat: number;
  originLng: number;
  destLat: number;
  destLng: number;
  requestId?: string;
  initSimulation?: boolean;
}

export async function fetchRouteEta(
  params: FetchRouteEtaParams
): Promise<RouteEtaResult> {
  try {
    const { data, error } = await supabase.functions.invoke<RouteEtaResult>(
      'get-route-eta',
      {
        body: params,
      }
    );

    if (!error && data && Array.isArray(data.route_points) && data.route_points.length >= 2) {
      return data;
    }
  } catch {
    // Fall through to Haversine fallback
  }

  const dist = haversineDistanceMeters(
    params.originLat,
    params.originLng,
    params.destLat,
    params.destLng
  );
  return {
    distance_meters: dist,
    duration_seconds: estimateEtaSeconds(dist),
    route_points: interpolateRoutePoints(
      params.originLng,
      params.originLat,
      params.destLng,
      params.destLat
    ),
    source: 'fallback',
  };
}
