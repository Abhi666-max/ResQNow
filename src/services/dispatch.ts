import { supabase } from '@/services/supabase';
import type { Database } from '@/types/database.types';
import type { EmergencyRequestStatus, EmergencyType } from '@/types/domain';

export type EmergencyRequestRow = Database['public']['Tables']['emergency_requests']['Row'];
export type AmbulanceRow = Database['public']['Tables']['ambulances']['Row'];

export interface DispatchResponse {
  success: boolean;
  assigned: boolean;
  request_id: string | null;
  ambulance_id: string | null;
  offer_id?: string | null;
  offer_count?: number;
  status: EmergencyRequestStatus | string;
  distance_meters: number | null;
  is_simulated: boolean;
  reason: string | null;
}

export interface RequestSimulatedAmbulanceParams {
  lat: number;
  lng: number;
  emergencyType: EmergencyType;
  notes?: string | null;
  pickupAddress?: string | null;
}

export async function requestSimulatedAmbulance(
  params: RequestSimulatedAmbulanceParams
): Promise<DispatchResponse> {
  const { data, error } = await supabase.rpc('create_and_dispatch_request', {
    p_lat: params.lat,
    p_lng: params.lng,
    p_emergency_type: params.emergencyType,
    p_notes: params.notes ?? null,
    p_pickup_address: params.pickupAddress ?? null,
    p_prefer_simulated: true,
  });

  if (error) {
    throw new Error(`Dispatch failed: ${error.message}`);
  }

  const result = data as unknown as DispatchResponse | null;
  if (!result || typeof result !== 'object') {
    throw new Error('Invalid dispatch response from server.');
  }

  if (result.assigned && result.is_simulated !== true) {
    throw new Error('Safety check failed: non-simulated ambulance was returned.');
  }

  return result;
}

export async function cancelEmergencyRequest(requestId: string): Promise<void> {
  const { error } = await supabase.rpc('advance_trip_status', {
    p_request_id: requestId,
    p_next_status: 'cancelled',
  });

  if (error) {
    throw new Error(`Unable to cancel request: ${error.message}`);
  }
}

export async function fetchActivePatientRequest(
  patientId: string
): Promise<EmergencyRequestRow | null> {
  const { data, error } = await supabase
    .from('emergency_requests')
    .select('*')
    .eq('patient_id', patientId)
    .in('status', ['requested', 'assigned', 'en_route', 'in_transit'])
    .order('requested_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    throw new Error(`Unable to check active request: ${error.message}`);
  }

  return data;
}

export async function fetchRequestWithAmbulance(requestId: string): Promise<{
  request: EmergencyRequestRow;
  ambulance: AmbulanceRow | null;
}> {
  const { data: request, error: reqError } = await supabase
    .from('emergency_requests')
    .select('*')
    .eq('id', requestId)
    .single();

  if (reqError || !request) {
    throw new Error(reqError?.message ?? 'Emergency request not found.');
  }

  let ambulance: AmbulanceRow | null = null;
  if (request.ambulance_id) {
    const { data: ambData } = await supabase
      .from('ambulances')
      .select('*')
      .eq('id', request.ambulance_id)
      .maybeSingle();
    ambulance = ambData ?? null;
  }

  return { request, ambulance };
}

export async function fetchPatientRequestHistory(
  patientId: string
): Promise<EmergencyRequestRow[]> {
  const { data, error } = await supabase
    .from('emergency_requests')
    .select('*')
    .eq('patient_id', patientId)
    .in('status', ['completed', 'cancelled', 'no_ambulance'])
    .order('requested_at', { ascending: false })
    .limit(5);

  if (error) {
    throw new Error(`Unable to load request history: ${error.message}`);
  }

  return data ?? [];
}

export async function expireStaleOfferForRequest(requestId: string): Promise<void> {
  const { data, error: queryError } = await supabase
    .from('dispatch_offers')
    .select('id, expires_at')
    .eq('request_id', requestId)
    .eq('status', 'pending')
    .lte('expires_at', new Date().toISOString());

  if (queryError) {
    throw new Error(`Unable to fetch expired offers: ${queryError.message}`);
  }

  const rows = data ?? [];
  for (const row of rows) {
    if (!row?.id) continue;
    const { error: rpcError } = await supabase.rpc('reject_or_expire_dispatch_offer', {
      p_offer_id: row.id,
      p_reason: 'OFFER_EXPIRED',
    });

    if (rpcError) {
      throw new Error(`Unable to expire offer ${row.id}: ${rpcError.message}`);
    }
  }
}

export interface SelectedHospital {
  id: string;
  name: string;
  branch_address?: string;
  lat: number;
  lng: number;
  distance_meters?: number;
}

export async function selectHospitalForRequest(
  requestId: string
): Promise<SelectedHospital | null> {
  const { data, error } = await supabase.rpc('select_hospital_for_request', {
    p_request_id: requestId,
  });

  if (error) {
    throw new Error(`Unable to select hospital: ${error.message}`);
  }

  const res = data as {
    success?: boolean;
    found?: boolean;
    hospital?: SelectedHospital;
    reason?: string;
  } | null;

  if (!res?.found || !res.hospital) {
    return null;
  }

  return res.hospital;
}

export async function startSimulatedHospitalTransit(
  requestId: string,
  hospitalId: string,
  routePoints: Array<[number, number]>
): Promise<void> {
  const { error } = await supabase.rpc('start_simulated_hospital_transit', {
    p_request_id: requestId,
    p_hospital_id: hospitalId,
    p_route_points: routePoints,
  });

  if (error) {
    throw new Error(`Unable to start hospital transit: ${error.message}`);
  }
}
