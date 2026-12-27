import type { Session } from '@supabase/supabase-js';
import { Platform } from 'react-native';
import { supabase } from '@/services/supabase';
import type { Database } from '@/types/database.types';
import type { UserRole } from '@/types/domain';

export type UserProfile = Database['public']['Tables']['profiles']['Row'];

const VALID_ROLES: ReadonlySet<string> = new Set<UserRole>(['patient', 'driver', 'admin']);

export function isValidRole(role: unknown): role is UserRole {
  return typeof role === 'string' && VALID_ROLES.has(role);
}

export async function signInWithEmail(email: string, password: string): Promise<Session> {
  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });

  if (error) {
    throw error;
  }
  if (!data.session) {
    throw new Error('Authentication succeeded but no active session was returned.');
  }
  return data.session;
}

export interface SignUpPatientParams {
  fullName: string;
  email: string;
  phone: string;
  password: string;
}

export interface SignUpResult {
  session: Session | null;
  requiresEmailConfirmation: boolean;
}

export async function signUpPatient(params: SignUpPatientParams): Promise<SignUpResult> {
  const emailRedirectTo =
    Platform.OS === 'web' && typeof window !== 'undefined' && window.location?.origin
      ? `${window.location.origin}/auth/callback`
      : 'resqnow://auth/callback';

  // Never pass a role from the client; DB trigger handle_new_user() forces role = 'patient'.
  const { data, error } = await supabase.auth.signUp({
    email: params.email.trim().toLowerCase(),
    password: params.password,
    options: {
      emailRedirectTo,
      data: {
        full_name: params.fullName.trim(),
        phone: params.phone.trim(),
      },
    },
  });

  if (error) {
    throw error;
  }

  return {
    session: data.session,
    requiresEmailConfirmation: !data.session,
  };
}

export async function signOutSession(): Promise<void> {
  const { error } = await supabase.auth.signOut();
  if (error) {
    throw error;
  }
}

export async function requestPasswordReset(email: string): Promise<void> {
  const redirectTo =
    Platform.OS === 'web' && typeof window !== 'undefined' && window.location?.origin
      ? `${window.location.origin}/auth/callback?type=recovery`
      : 'resqnow://auth/callback?type=recovery';

  const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
    redirectTo,
  });

  if (error) {
    throw error;
  }
}

export async function updateUserPassword(newPassword: string): Promise<void> {
  const { error } = await supabase.auth.updateUser({
    password: newPassword,
  });

  if (error) {
    throw error;
  }
}

export async function fetchVerifiedRoleAndProfile(
  userId: string
): Promise<{ role: UserRole; profile: UserProfile }> {
  const { data: rpcRole, error: roleError } = await supabase.rpc('get_my_role');

  if (roleError) {
    throw new Error(`Role verification failed: ${roleError.message}`);
  }

  if (!isValidRole(rpcRole)) {
    throw new Error('Your account does not have a valid assigned role.');
  }

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('id, role, full_name, phone, created_at, updated_at')
    .eq('id', userId)
    .maybeSingle();

  if (profileError) {
    throw new Error(`Unable to load profile: ${profileError.message}`);
  }

  if (!profile) {
    throw new Error('User profile record was not found.');
  }

  return {
    role: rpcRole,
    profile,
  };
}

export interface MedicalProfileUpdate {
  full_name: string;
  phone: string;
  blood_group: string | null;
  allergies: string | null;
  medical_conditions: string | null;
  current_medications: string | null;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
  height_cm: number | null;
  weight_kg: number | null;
}

export async function updateMyMedicalProfile(
  userId: string,
  payload: MedicalProfileUpdate
): Promise<UserProfile> {
  const { data, error } = await supabase
    .from('profiles')
    .update({
      full_name: payload.full_name.trim(),
      phone: payload.phone.trim(),
      blood_group: payload.blood_group,
      allergies: payload.allergies?.trim() || null,
      medical_conditions: payload.medical_conditions?.trim() || null,
      current_medications: payload.current_medications?.trim() || null,
      emergency_contact_name: payload.emergency_contact_name?.trim() || null,
      emergency_contact_phone: payload.emergency_contact_phone?.trim() || null,
      height_cm: payload.height_cm,
      weight_kg: payload.weight_kg,
    })
    .eq('id', userId)
    .select(
      'id, role, full_name, phone, blood_group, allergies, medical_conditions, current_medications, emergency_contact_name, emergency_contact_phone, height_cm, weight_kg, created_at, updated_at'
    )
    .single();

  if (error) {
    throw new Error(`Unable to update profile: ${error.message}`);
  }

  return data;
}

export async function updateMyProfile(
  userId: string,
  fullName: string,
  phone: string
): Promise<UserProfile> {
  const { data, error } = await supabase
    .from('profiles')
    .update({
      full_name: fullName.trim(),
      phone: phone.trim(),
    })
    .eq('id', userId)
    .select('id, role, full_name, phone, created_at, updated_at')
    .single();

  if (error) {
    throw new Error(`Unable to update profile: ${error.message}`);
  }

  return data;
}
