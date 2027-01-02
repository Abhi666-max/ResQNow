import { supabase } from '@/services/supabase';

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

    if (
      !error &&
      data &&
      data.source !== 'fallback' &&
      Array.isArray(data.route_points) &&
      data.route_points.length >= 2
    ) {
      return data;
    }
  } catch {
    // Fall through to unavailable road-route response (never fabricate a straight line)
  }

  return {
    distance_meters: 0,
    duration_seconds: 0,
    route_points: [],
    source: 'fallback',
  };
}
