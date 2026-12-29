import { supabase } from '@/services/supabase';
import type { Database } from '@/types/database.types';

export type AdminAmbulanceRow = Database['public']['Tables']['ambulances']['Row'];
export type AdminRequestRow = Database['public']['Tables']['emergency_requests']['Row'];

export interface AdminHospitalRow {
  id: string;
  name: string;
  branch_address: string;
  lat: number;
  lng: number;
  capabilities: string[];
  is_active: boolean;
  verification_status: 'verified' | 'pending_verification';
}

export type AdminDriverProfileRow = Database['public']['Tables']['profiles']['Row'];

export interface AdminAuditLogRow {
  id: string;
  admin_id: string;
  action: string;
  target_type: string;
  target_id: string | null;
  created_at: string;
}

export interface FleetOverview {
  ambulances: AdminAmbulanceRow[];
  requests: AdminRequestRow[];
  hospitals: AdminHospitalRow[];
  drivers: AdminDriverProfileRow[];
  auditLogs: AdminAuditLogRow[];
  pendingOffersCount: number;
}

export async function fetchFleetOverview(): Promise<FleetOverview> {
  const [ambRes, reqRes, hospRes, drvRes, auditRes, offerRes] = await Promise.all([
    supabase
      .from('ambulances')
      .select('*')
      .order('vehicle_number', { ascending: true }),
    supabase
      .from('emergency_requests')
      .select('*')
      .order('requested_at', { ascending: false })
      .limit(40),
    supabase
      .from('hospitals' as never)
      .select('id, name, branch_address, lat, lng, capabilities, is_active, verification_status')
      .order('name', { ascending: true }),
    supabase
      .from('profiles')
      .select('*')
      .eq('role', 'driver')
      .order('full_name', { ascending: true }),
    supabase
      .from('admin_audit_logs' as never)
      .select('id, admin_id, action, target_type, target_id, created_at')
      .order('created_at', { ascending: false })
      .limit(20),
    supabase
      .from('dispatch_offers' as never)
      .select('id', { count: 'exact', head: true })
      .eq('status', 'pending'),
  ]);

  if (ambRes.error) {
    throw new Error(`Unable to load fleet: ${ambRes.error.message}`);
  }
  if (reqRes.error) {
    throw new Error(`Unable to load requests: ${reqRes.error.message}`);
  }

  return {
    ambulances: ambRes.data ?? [],
    requests: reqRes.data ?? [],
    hospitals: (hospRes.data as unknown as AdminHospitalRow[]) ?? [],
    drivers: drvRes.data ?? [],
    auditLogs: (auditRes.data as unknown as AdminAuditLogRow[]) ?? [],
    pendingOffersCount: offerRes.count ?? 0,
  };
}

export async function adminCancelRequest(requestId: string): Promise<void> {
  const { error } = await supabase.rpc('advance_trip_status', {
    p_request_id: requestId,
    p_next_status: 'cancelled',
  });

  if (error) {
    throw new Error(`Unable to cancel request: ${error.message}`);
  }
}

export async function toggleHospitalActive(
  hospitalId: string,
  isActive: boolean
): Promise<void> {
  const { error } = await supabase
    .from('hospitals' as never)
    .update({ is_active: isActive } as never)
    .eq('id', hospitalId);

  if (error) {
    throw new Error(`Unable to update hospital: ${error.message}`);
  }
}

export async function toggleHospitalVerification(
  hospitalId: string,
  nextStatus: 'verified' | 'pending_verification'
): Promise<void> {
  const { error } = await supabase
    .from('hospitals' as never)
    .update({
      verification_status: nextStatus,
      verified_at: new Date().toISOString(),
    } as never)
    .eq('id', hospitalId);

  if (error) {
    throw new Error(`Unable to update hospital verification: ${error.message}`);
  }
}

export async function toggleAmbulanceActive(
  ambulanceId: string,
  isActive: boolean
): Promise<void> {
  const { error } = await supabase.rpc('admin_set_ambulance_active', {
    p_ambulance_id: ambulanceId,
    p_is_active: isActive,
  });

  if (error) {
    throw new Error(`Unable to update ambulance: ${error.message}`);
  }
}

export async function adminRetryDispatch(requestId: string): Promise<void> {
  const { error } = await supabase.rpc('admin_retry_dispatch', {
    p_request_id: requestId,
  });
  if (error) {
    throw new Error(`Unable to retry dispatch: ${error.message}`);
  }
}

export async function adminResetSimulatedAmbulance(
  ambulanceId?: string
): Promise<{ reset_count: number }> {
  const { data, error } = await supabase.rpc('admin_reset_simulated_ambulance', {
    p_ambulance_id: ambulanceId ?? null,
  });
  if (error) {
    throw new Error(`Unable to reset simulated ambulance: ${error.message}`);
  }
  return (data as { reset_count: number } | null) ?? { reset_count: 0 };
}

export async function adminCreateAmbulance(params: {
  vehicleNumber: string;
  vehicleType: 'BLS' | 'ALS' | 'ICU' | 'Maternity';
  lat: number;
  lng: number;
}): Promise<void> {
  const { error } = await supabase.rpc('admin_create_ambulance', {
    p_vehicle_number: params.vehicleNumber,
    p_vehicle_type: params.vehicleType,
    p_lat: params.lat,
    p_lng: params.lng,
  });
  if (error) {
    throw new Error(`Unable to create ambulance: ${error.message}`);
  }
}

export async function adminUpdateAmbulance(params: {
  ambulanceId: string;
  vehicleNumber: string;
  vehicleType: 'BLS' | 'ALS' | 'ICU';
  lat: number;
  lng: number;
}): Promise<void> {
  const { error } = await supabase.rpc('admin_update_ambulance', {
    p_ambulance_id: params.ambulanceId,
    p_vehicle_number: params.vehicleNumber,
    p_vehicle_type: params.vehicleType,
    p_lat: params.lat,
    p_lng: params.lng,
  });
  if (error) {
    throw new Error(`Unable to update ambulance: ${error.message}`);
  }
}

export async function adminCreateHospital(params: {
  name: string;
  branchAddress: string;
  lat: number;
  lng: number;
  capabilities: string[];
}): Promise<void> {
  const { error } = await supabase.rpc('admin_create_hospital', {
    p_name: params.name,
    p_branch_address: params.branchAddress,
    p_lat: params.lat,
    p_lng: params.lng,
    p_capabilities: params.capabilities,
  });
  if (error) {
    throw new Error(`Unable to create hospital: ${error.message}`);
  }
}

export async function adminUpdateHospital(params: {
  hospitalId: string;
  name: string;
  branchAddress: string;
  lat: number;
  lng: number;
  capabilities: string[];
}): Promise<void> {
  const { error } = await supabase.rpc('admin_update_hospital', {
    p_hospital_id: params.hospitalId,
    p_name: params.name,
    p_branch_address: params.branchAddress,
    p_lat: params.lat,
    p_lng: params.lng,
    p_capabilities: params.capabilities,
  });
  if (error) {
    throw new Error(`Unable to update hospital: ${error.message}`);
  }
}

export async function adminSetDriverAvailability(
  ambulanceId: string,
  availability: 'online' | 'offline'
): Promise<void> {
  const { error } = await supabase.rpc('admin_set_driver_availability', {
    p_ambulance_id: ambulanceId,
    p_availability: availability,
  });
  if (error) {
    throw new Error(`Unable to update driver availability: ${error.message}`);
  }
}

export async function adminAssignDriverToAmbulance(
  ambulanceId: string,
  driverId: string | null
): Promise<void> {
  const { error } = await supabase.rpc('admin_assign_driver_to_ambulance', {
    p_ambulance_id: ambulanceId,
    p_driver_id: driverId,
  });
  if (error) {
    throw new Error(`Unable to assign driver: ${error.message}`);
  }
}

export async function adminProvisionDriver(params: {
  email: string;
  password: string;
  fullName: string;
  phone?: string;
}): Promise<string> {
  const { data, error } = await supabase.functions.invoke('admin-provision-driver', {
    body: params,
  });
  if (error) {
    throw new Error(`Unable to provision driver: ${error.message}`);
  }
  const res = data as { success?: boolean; driver_id?: string; error?: string } | null;
  if (!res?.success || !res.driver_id) {
    throw new Error(res?.error ?? 'Failed to provision driver.');
  }
  return res.driver_id;
}

export async function seedSimulatedFleet(
  centerLat = 18.447,
  centerLng = 73.9374
): Promise<void> {
  const { error } = await supabase.rpc('seed_simulated_fleet', {
    p_center_lat: centerLat,
    p_center_lng: centerLng,
  });

  if (error) {
    throw new Error(`Unable to seed simulated fleet: ${error.message}`);
  }
}
