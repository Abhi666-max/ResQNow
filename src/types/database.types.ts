import type {
  AmbulanceStatus,
  DriverAvailability,
  EmergencyRequestStatus,
  EmergencyType,
  UserRole,
  VehicleType,
} from './domain';

export type Database = {
  public: {
    Views: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
    Tables: {
      dispatch_offers: {
        Row: {
          id: string;
          request_id: string;
          ambulance_id: string;
          status: string;
          offered_at: string;
          expires_at: string;
          responded_at: string | null;
          reason: string | null;
        };
        Insert: {
          id?: string;
          request_id: string;
          ambulance_id: string;
          status?: string;
          offered_at?: string;
          expires_at?: string;
          responded_at?: string | null;
          reason?: string | null;
        };
        Update: {
          id?: string;
          request_id?: string;
          ambulance_id?: string;
          status?: string;
          offered_at?: string;
          expires_at?: string;
          responded_at?: string | null;
          reason?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'dispatch_offers_request_id_fkey';
            columns: ['request_id'];
            isOneToOne: false;
            referencedRelation: 'emergency_requests';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'dispatch_offers_ambulance_id_fkey';
            columns: ['ambulance_id'];
            isOneToOne: false;
            referencedRelation: 'ambulances';
            referencedColumns: ['id'];
          },
        ];
      };
      profiles: {
        Row: {
          id: string;
          role: UserRole;
          full_name: string;
          phone: string | null;
          blood_group?: string | null;
          allergies?: string | null;
          medical_conditions?: string | null;
          current_medications?: string | null;
          emergency_contact_name?: string | null;
          emergency_contact_phone?: string | null;
          height_cm?: number | null;
          weight_kg?: number | null;
          created_at: string;
          updated_at: string;
        };
        Insert: Record<string, never>;
        Update: {
          full_name?: string;
          phone?: string | null;
          blood_group?: string | null;
          allergies?: string | null;
          medical_conditions?: string | null;
          current_medications?: string | null;
          emergency_contact_name?: string | null;
          emergency_contact_phone?: string | null;
          height_cm?: number | null;
          weight_kg?: number | null;
        };
        Relationships: [];
      };
      ambulances: {
        Row: {
          id: string;
          driver_id: string | null;
          vehicle_number: string;
          vehicle_type: VehicleType;
          driver_name: string;
          driver_availability: DriverAvailability;
          status: AmbulanceStatus;
          lat: number;
          lng: number;
          heading: number;
          is_simulated: boolean;
          is_active: boolean;
          last_location_at: string;
          created_at: string;
        };
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
      emergency_requests: {
        Row: {
          id: string;
          patient_id: string;
          ambulance_id: string | null;
          status: EmergencyRequestStatus;
          emergency_type: EmergencyType;
          notes: string | null;
          pickup_lat: number;
          pickup_lng: number;
          pickup_address: string | null;
          hospital_id: string | null;
          hospital_name: string | null;
          hospital_lat: number | null;
          hospital_lng: number | null;
          initial_eta_seconds: number | null;
          current_eta_seconds: number | null;
          distance_meters: number | null;
          is_simulated: boolean;
          requested_at: string;
          assigned_at: string | null;
          en_route_at: string | null;
          arrived_at: string | null;
          in_transit_at: string | null;
          completed_at: string | null;
          cancelled_at: string | null;
        };
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
    };
    Functions: {
      get_my_role: {
        Args: Record<string, never>;
        Returns: UserRole | null;
      };
      admin_create_ambulance: {
        Args: {
          p_vehicle_number: string;
          p_vehicle_type: string;
          p_lat: number;
          p_lng: number;
          p_driver_name?: string;
          p_is_simulated?: boolean;
        };
        Returns: Record<string, unknown>;
      };
      admin_update_ambulance: {
        Args: {
          p_ambulance_id: string;
          p_vehicle_number: string;
          p_vehicle_type: string;
          p_lat: number;
          p_lng: number;
        };
        Returns: Record<string, unknown>;
      };
      admin_assign_driver_to_ambulance: {
        Args: {
          p_ambulance_id: string;
          p_driver_id?: string | null;
        };
        Returns: Record<string, unknown>;
      };
      admin_create_hospital: {
        Args: {
          p_name: string;
          p_branch_address: string;
          p_lat: number;
          p_lng: number;
          p_capabilities: string[];
          p_verification_source?: string;
        };
        Returns: Record<string, unknown>;
      };
      admin_update_hospital: {
        Args: {
          p_hospital_id: string;
          p_name: string;
          p_branch_address: string;
          p_lat: number;
          p_lng: number;
          p_capabilities: string[];
        };
        Returns: Record<string, unknown>;
      };
      admin_retry_dispatch: {
        Args: {
          p_request_id: string;
        };
        Returns: Record<string, unknown>;
      };
      admin_reset_simulated_ambulance: {
        Args: {
          p_ambulance_id?: string | null;
        };
        Returns: {
          reset_count: number;
        };
      };
      reconcile_idle_simulated_ambulances: {
        Args: Record<string, never>;
        Returns: number;
      };
      create_and_dispatch_request: {
        Args: {
          p_lat: number;
          p_lng: number;
          p_emergency_type?: EmergencyType;
          p_notes?: string | null;
          p_pickup_address?: string | null;
          p_prefer_simulated?: boolean;
        };
        Returns: Record<string, unknown>;
      };
      advance_trip_status: {
        Args: {
          p_request_id: string;
          p_next_status: EmergencyRequestStatus;
        };
        Returns: Record<string, unknown>;
      };
      reject_assigned_request: {
        Args: {
          p_request_id: string;
          p_reason?: string | null;
        };
        Returns: Record<string, unknown>;
      };
      set_driver_availability: {
        Args: {
          p_is_online: boolean;
        };
        Returns: Record<string, unknown>;
      };
      update_ambulance_location: {
        Args: {
          p_ambulance_id: string;
          p_lat: number;
          p_lng: number;
          p_heading?: number;
        };
        Returns: Record<string, unknown>;
      };
      get_nearby_ambulance_summary: {
        Args: {
          p_lat: number;
          p_lng: number;
          p_radius_meters?: number;
        };
        Returns: Array<{
          approx_lat: number;
          approx_lng: number;
          vehicle_type: VehicleType;
          is_simulated: boolean;
          distance_meters: number;
        }>;
      };
      seed_simulated_fleet: {
        Args: {
          p_center_lat: number;
          p_center_lng: number;
        };
        Returns: Record<string, unknown>;
      };
      init_simulated_trip: {
        Args: {
          p_request_id: string;
          p_route_points: Array<[number, number]>;
        };
        Returns: Record<string, unknown>;
      };
      get_assigned_driver_contact: {
        Args: {
          p_request_id: string;
        };
        Returns: {
          full_name: string | null;
          phone: string | null;
        } | null;
      };
      step_simulated_trip: {
        Args: {
          p_request_id: string;
        };
        Returns: Record<string, unknown>;
      };
      select_hospital_for_request: {
        Args: {
          p_request_id: string;
        };
        Returns: Record<string, unknown>;
      };
      start_simulated_hospital_transit: {
        Args: {
          p_request_id: string;
          p_hospital_id: string;
          p_route_points: Array<[number, number]>;
        };
        Returns: Record<string, unknown>;
      };
      accept_dispatch_offer: {
        Args: {
          p_offer_id: string;
        };
        Returns: Record<string, unknown>;
      };
      admin_set_ambulance_active: {
        Args: {
          p_ambulance_id: string;
          p_is_active: boolean;
        };
        Returns: Record<string, unknown>;
      };
      admin_set_driver_availability: {
        Args: {
          p_ambulance_id: string;
          p_availability: 'online' | 'offline';
        };
        Returns: Record<string, unknown>;
      };
      reject_or_expire_dispatch_offer: {
        Args: {
          p_offer_id: string;
          p_reason?: string | null;
        };
        Returns: Record<string, unknown>;
      };
    };
  };
}
