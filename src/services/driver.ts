import { supabase } from '@/services/supabase';
import type { Database } from '@/types/database.types';

export type DriverAmbulanceRow = Database['public']['Tables']['ambulances']['Row'];
export type DriverActiveRequestRow = Database['public']['Tables']['emergency_requests']['Row'];

export interface PendingDispatchOffer {
  id: string;
  request_id: string;
  ambulance_id: string;
  status: string;
  offered_at: string;
  expires_at: string;
  emergency_type?: string;
  pickup_lat?: number;
  pickup_lng?: number;
  pickup_address?: string | null;
}

export async function fetchDriverAmbulance(
  driverId: string
): Promise<DriverAmbulanceRow | null> {
  const { data, error } = await supabase
    .from('ambulances')
    .select('*')
    .eq('driver_id', driverId)
    .maybeSingle();

  if (error) {
    throw new Error(`Unable to load driver ambulance: ${error.message}`);
  }

  return data;
}

export async function setDriverAvailability(isOnline: boolean): Promise<{
  driver_availability: string;
  ambulance_status: string;
}> {
  const { data, error } = await supabase.rpc('set_driver_availability', {
    p_is_online: isOnline,
  });

  if (error) {
    throw new Error(`Unable to update availability: ${error.message}`);
  }

  return data as { driver_availability: string; ambulance_status: string };
}

export async function fetchPendingOfferForAmbulance(
  ambulanceId: string
): Promise<PendingDispatchOffer | null> {
  const { data, error } = await supabase
    .from('dispatch_offers' as never)
    .select(
      'id, request_id, ambulance_id, status, offered_at, expires_at, emergency_requests(emergency_type, pickup_lat, pickup_lng, pickup_address)'
    )
    .eq('ambulance_id', ambulanceId)
    .eq('status', 'pending')
    .order('offered_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    throw new Error(`Unable to check pending offers: ${error.message}`);
  }

  if (!data) return null;

  const row = data as unknown as {
    id: string;
    request_id: string;
    ambulance_id: string;
    status: string;
    offered_at: string;
    expires_at: string;
    emergency_requests?: {
      emergency_type?: string;
      pickup_lat?: number;
      pickup_lng?: number;
      pickup_address?: string | null;
    } | null;
  };

  return {
    id: row.id,
    request_id: row.request_id,
    ambulance_id: row.ambulance_id,
    status: row.status,
    offered_at: row.offered_at,
    expires_at: row.expires_at,
    emergency_type: row.emergency_requests?.emergency_type,
    pickup_lat: row.emergency_requests?.pickup_lat,
    pickup_lng: row.emergency_requests?.pickup_lng,
    pickup_address: row.emergency_requests?.pickup_address,
  };
}

export async function acceptDispatchOffer(offerId: string): Promise<{
  accepted: boolean;
  request_id?: string;
  reason?: string;
}> {
  const { data, error } = await supabase.rpc('accept_dispatch_offer', {
    p_offer_id: offerId,
  });

  if (error) {
    throw new Error(`Unable to accept offer: ${error.message}`);
  }

  return data as { accepted: boolean; request_id?: string; reason?: string };
}

export async function rejectOrExpireDispatchOffer(
  offerId: string,
  reason?: string
): Promise<void> {
  const { error } = await supabase.rpc('reject_or_expire_dispatch_offer', {
    p_offer_id: offerId,
    p_reason: reason ?? null,
  });

  if (error) {
    throw new Error(`Unable to resolve offer: ${error.message}`);
  }
}

export async function fetchActiveDriverRequest(
  ambulanceId: string
): Promise<DriverActiveRequestRow | null> {
  const { data, error } = await supabase
    .from('emergency_requests')
    .select('*')
    .eq('ambulance_id', ambulanceId)
    .in('status', ['assigned', 'en_route', 'arrived', 'in_transit'])
    .order('assigned_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    throw new Error(`Unable to load active trip: ${error.message}`);
  }

  return data;
}

export async function advanceDriverTripStatus(
  requestId: string,
  nextStatus: 'en_route' | 'arrived' | 'in_transit' | 'completed'
): Promise<void> {
  const { error } = await supabase.rpc('advance_trip_status', {
    p_request_id: requestId,
    p_next_status: nextStatus,
  });

  if (error) {
    throw new Error(`Unable to update trip status: ${error.message}`);
  }
}

export async function updateDriverLocation(
  ambulanceId: string,
  lat: number,
  lng: number,
  heading = 0
): Promise<void> {
  const { error } = await supabase.rpc('update_ambulance_location', {
    p_ambulance_id: ambulanceId,
    p_lat: lat,
    p_lng: lng,
    p_heading: heading,
  });

  if (error) {
    throw new Error(`Unable to broadcast driver location: ${error.message}`);
  }
}

export async function rejectAssignedDriverTrip(
  requestId: string,
  reason = 'DRIVER_UNABLE_TO_PROCEED'
): Promise<void> {
  const { error } = await supabase.rpc('reject_assigned_request', {
    p_request_id: requestId,
    p_reason: reason,
  });

  if (error) {
    throw new Error(`Unable to reject assigned trip: ${error.message}`);
  }
}

export async function fetchDriverTripHistory(
  ambulanceId: string
): Promise<DriverActiveRequestRow[]> {
  const { data, error } = await supabase
    .from('emergency_requests')
    .select('*')
    .eq('ambulance_id', ambulanceId)
    .in('status', ['completed', 'cancelled'])
    .order('requested_at', { ascending: false })
    .limit(5);

  if (error) {
    throw new Error(`Unable to load driver trip history: ${error.message}`);
  }

  return data ?? [];
}
