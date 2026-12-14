import { supabase } from '@/services/supabase';
import type { VehicleType } from '@/types/domain';

export interface NearbyAmbulanceSummary {
  approx_lat: number;
  approx_lng: number;
  vehicle_type: VehicleType;
  is_simulated: boolean;
  distance_meters: number;
}

export async function fetchNearbyAmbulanceSummary(
  lat: number,
  lng: number,
  radiusMeters = 25000
): Promise<NearbyAmbulanceSummary[]> {
  const { data, error } = await supabase.rpc('get_nearby_ambulance_summary', {
    p_lat: lat,
    p_lng: lng,
    p_radius_meters: radiusMeters,
  });

  if (error) {
    throw new Error(`Unable to load nearby ambulances: ${error.message}`);
  }

  return data ?? [];
}
