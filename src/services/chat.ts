import { supabase } from '@/services/supabase';

export interface TripMessage {
  id: string;
  request_id: string;
  sender_id: string;
  sender_role: 'patient' | 'driver';
  message_type: 'text' | 'voice';
  body: string | null;
  audio_path: string | null;
  audio_duration_ms: number | null;
  created_at: string;
}

export async function fetchTripMessages(requestId: string): Promise<TripMessage[]> {
  const { data, error } = await supabase
    .from('trip_messages' as never)
    .select('*')
    .eq('request_id', requestId)
    .order('created_at', { ascending: true });

  if (error) {
    throw new Error(`Unable to load messages: ${error.message}`);
  }

  return (data as unknown as TripMessage[]) ?? [];
}

export async function sendTripTextMessage(params: {
  requestId: string;
  senderId: string;
  senderRole: 'patient' | 'driver';
  body: string;
}): Promise<void> {
  const trimmed = params.body.trim();
  if (!trimmed) return;

  const { error } = await supabase.from('trip_messages' as never).insert({
    request_id: params.requestId,
    sender_id: params.senderId,
    sender_role: params.senderRole,
    message_type: 'text',
    body: trimmed,
  } as never);

  if (error) {
    throw new Error(`Unable to send message: ${error.message}`);
  }
}

export async function uploadAndSendVoiceNote(params: {
  requestId: string;
  senderId: string;
  senderRole: 'patient' | 'driver';
  fileUri: string;
  durationMs: number;
}): Promise<void> {
  const response = await fetch(params.fileUri);
  const arrayBuffer = await response.arrayBuffer();
  const path = `${params.requestId}/${Date.now()}-${params.senderId.slice(0, 8)}.m4a`;

  const { error: uploadError } = await supabase.storage
    .from('trip-voice-notes')
    .upload(path, arrayBuffer, {
      contentType: 'audio/m4a',
      upsert: false,
    });

  if (uploadError) {
    throw new Error(`Unable to upload voice note: ${uploadError.message}`);
  }

  const { error: insertError } = await supabase.from('trip_messages' as never).insert({
    request_id: params.requestId,
    sender_id: params.senderId,
    sender_role: params.senderRole,
    message_type: 'voice',
    audio_path: path,
    audio_duration_ms: Math.max(500, Math.round(params.durationMs)),
  } as never);

  if (insertError) {
    throw new Error(`Unable to save voice note: ${insertError.message}`);
  }
}

export async function getVoiceNoteSignedUrl(audioPath: string): Promise<string> {
  const { data, error } = await supabase.storage
    .from('trip-voice-notes')
    .createSignedUrl(audioPath, 120);

  if (error || !data?.signedUrl) {
    throw new Error(`Unable to load voice note: ${error?.message ?? 'Missing URL'}`);
  }

  return data.signedUrl;
}
