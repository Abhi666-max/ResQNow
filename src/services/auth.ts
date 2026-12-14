import type { Session } from '@supabase/supabase-js';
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
  // Never pass a role from the client; DB trigger handle_new_user() forces role = 'patient'.
  const { data, error } = await supabase.auth.signUp({
    email: params.email.trim().toLowerCase(),
    password: params.password,
    options: {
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
