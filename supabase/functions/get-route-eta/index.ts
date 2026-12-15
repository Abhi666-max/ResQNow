import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

interface RouteRequest {
  originLat: number;
  originLng: number;
  destLat: number;
  destLng: number;
  requestId?: string;
  initSimulation?: boolean;
}

interface RouteResponse {
  distance_meters: number;
  duration_seconds: number;
  route_points: Array<[number, number]>;
  source: 'ors' | 'osrm' | 'fallback';
}

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function interpolatePoints(
  startLng: number,
  startLat: number,
  endLng: number,
  endLat: number,
  steps = 16
): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    pts.push([
      Number((startLng + (endLng - startLng) * t).toFixed(6)),
      Number((startLat + (endLat - startLat) * t).toFixed(6)),
    ]);
  }
  return pts;
}

function downsamplePoints(points: Array<[number, number]>, maxPoints = 60): Array<[number, number]> {
  if (points.length <= maxPoints) return points;
  const step = (points.length - 1) / (maxPoints - 1);
  const result: Array<[number, number]> = [];
  for (let i = 0; i < maxPoints - 1; i++) {
    result.push(points[Math.round(i * step)]);
  }
  result.push(points[points.length - 1]);
  return result;
}

async function fetchFromORS(
  body: RouteRequest,
  apiKey: string
): Promise<RouteResponse | null> {
  try {
    const res = await fetch(
      'https://api.openrouteservice.org/v2/directions/driving-car/geojson',
      {
        method: 'POST',
        headers: {
          Authorization: apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          coordinates: [
            [body.originLng, body.originLat],
            [body.destLng, body.destLat],
          ],
        }),
      }
    );
    if (!res.ok) return null;
    const json = await res.json();
    const feature = json?.features?.[0];
    const coords = feature?.geometry?.coordinates as Array<[number, number]> | undefined;
    const summary = feature?.properties?.summary;
    if (!coords || coords.length < 2 || !summary) return null;

    return {
      distance_meters: Math.round(summary.distance),
      duration_seconds: Math.max(30, Math.round(summary.duration)),
      route_points: downsamplePoints(coords),
      source: 'ors',
    };
  } catch {
    return null;
  }
}

async function fetchFromOSRM(body: RouteRequest): Promise<RouteResponse | null> {
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${body.originLng},${body.originLat};${body.destLng},${body.destLat}?overview=full&geometries=geojson`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const json = await res.json();
    const route = json?.routes?.[0];
    const coords = route?.geometry?.coordinates as Array<[number, number]> | undefined;
    if (!coords || coords.length < 2) return null;

    return {
      distance_meters: Math.round(route.distance),
      duration_seconds: Math.max(30, Math.round(route.duration)),
      route_points: downsamplePoints(coords),
      source: 'osrm',
    };
  } catch {
    return null;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405 });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const authHeader = req.headers.get('Authorization') ?? '';

  if (!authHeader) {
    return new Response(JSON.stringify({ error: 'Missing Authorization header' }), { status: 401 });
  }

  const userClient = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: authHeader } },
  });

  const {
    data: { user },
    error: authError,
  } = await userClient.auth.getUser();

  if (authError || !user) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
  }

  const body = (await req.json()) as RouteRequest;
  if (
    typeof body.originLat !== 'number' ||
    typeof body.originLng !== 'number' ||
    typeof body.destLat !== 'number' ||
    typeof body.destLng !== 'number'
  ) {
    return new Response(JSON.stringify({ error: 'Invalid coordinates' }), { status: 400 });
  }

  let route: RouteResponse | null = null;
  const orsKey = Deno.env.get('ORS_API_KEY');
  if (orsKey) {
    route = await fetchFromORS(body, orsKey);
  }
  if (!route) {
    route = await fetchFromOSRM(body);
  }
  if (!route) {
    const dist = haversineMeters(body.originLat, body.originLng, body.destLat, body.destLng);
    const duration = Math.max(60, Math.round((dist / 1000 / 30) * 3600));
    route = {
      distance_meters: dist,
      duration_seconds: duration,
      route_points: interpolatePoints(body.originLng, body.originLat, body.destLng, body.destLat),
      source: 'fallback',
    };
  }

  if (body.requestId && body.initSimulation && serviceRoleKey) {
    const { data: reqRow } = await userClient
      .from('emergency_requests')
      .select('id, is_simulated, status')
      .eq('id', body.requestId)
      .maybeSingle();

    if (reqRow && reqRow.is_simulated && (reqRow.status === 'assigned' || reqRow.status === 'en_route')) {
      const adminClient = createClient(supabaseUrl, serviceRoleKey);
      await adminClient.rpc('init_simulated_trip', {
        p_request_id: body.requestId,
        p_route_points: route.route_points,
      });
    }
  }

  return new Response(JSON.stringify(route), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
});
