export type UserRole = 'patient' | 'driver' | 'admin';

export type DriverAvailability = 'online' | 'offline';

export type AmbulanceStatus =
  | 'offline'
  | 'available'
  | 'assigned'
  | 'en_route'
  | 'arrived'
  | 'in_transit';

export type EmergencyRequestStatus =
  | 'requested'
  | 'assigned'
  | 'en_route'
  | 'arrived'
  | 'in_transit'
  | 'completed'
  | 'cancelled'
  | 'no_ambulance';

export type EmergencyType = 'cardiac' | 'trauma' | 'maternity' | 'general' | 'stroke' | 'breathing';

export type VehicleType = 'BLS' | 'ALS' | 'ICU';
