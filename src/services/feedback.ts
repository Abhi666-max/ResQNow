import { supabase } from '@/services/supabase';

export interface TripFeedbackRow {
  id: string;
  request_id: string;
  rating: number;
  comment: string | null;
  is_anonymous: boolean;
  created_at: string;
}

export interface DriverFeedbackSummary {
  averageRating: number | null;
  totalRatings: number;
  items: TripFeedbackRow[];
}

export async function fetchTripFeedbackForRequest(
  requestId: string
): Promise<TripFeedbackRow | null> {
  const { data, error } = await supabase
    .from('trip_feedback' as never)
    .select('id, request_id, rating, comment, is_anonymous, created_at')
    .eq('request_id', requestId)
    .maybeSingle();

  if (error) {
    throw new Error(`Unable to load feedback: ${error.message}`);
  }
  return (data as unknown as TripFeedbackRow | null) ?? null;
}

export async function submitTripFeedback(params: {
  requestId: string;
  patientId: string;
  driverId: string;
  rating: number;
  comment?: string;
  isAnonymous: boolean;
}): Promise<TripFeedbackRow> {
  const { data, error } = await supabase
    .from('trip_feedback' as never)
    .insert({
      request_id: params.requestId,
      patient_id: params.patientId,
      driver_id: params.driverId,
      rating: params.rating,
      comment: params.comment?.trim() || null,
      is_anonymous: params.isAnonymous,
    } as never)
    .select('id, request_id, rating, comment, is_anonymous, created_at')
    .single();

  if (error) {
    throw new Error(`Unable to submit feedback: ${error.message}`);
  }
  return data as unknown as TripFeedbackRow;
}

export async function fetchDriverFeedbackSummary(
  driverId: string
): Promise<DriverFeedbackSummary> {
  const { data, error } = await supabase
    .from('trip_feedback' as never)
    .select('id, request_id, rating, comment, is_anonymous, created_at')
    .eq('driver_id', driverId)
    .order('created_at', { ascending: false })
    .limit(10);

  if (error) {
    throw new Error(`Unable to load driver ratings: ${error.message}`);
  }

  const items = (data as unknown as TripFeedbackRow[]) ?? [];
  const totalRatings = items.length;
  const averageRating =
    totalRatings > 0
      ? Math.round((items.reduce((sum, item) => sum + item.rating, 0) / totalRatings) * 10) / 10
      : null;

  return { averageRating, totalRatings, items };
}
