import { useEffect, useState } from 'react';
import { supabase } from '@/services/supabase';

export type RealtimeStatus = 'connecting' | 'connected' | 'reconnecting';

interface UseRealtimeTripParams {
  requestId?: string;
  ambulanceId?: string | null;
  onUpdate: () => void;
}

export function useRealtimeTrip({
  requestId,
  ambulanceId,
  onUpdate,
}: UseRealtimeTripParams) {
  const [realtimeStatus, setRealtimeStatus] = useState<RealtimeStatus>('connecting');

  useEffect(() => {
    if (!requestId) return;

    setRealtimeStatus('connecting');
    const channelName = `patient-trip-${requestId}`;
    const channel = supabase.channel(channelName);

    channel.on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'emergency_requests',
        filter: `id=eq.${requestId}`,
      },
      () => {
        onUpdate();
      }
    );

    if (ambulanceId) {
      channel.on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'ambulances',
          filter: `id=eq.${ambulanceId}`,
        },
        () => {
          onUpdate();
        }
      );
    }

    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        setRealtimeStatus('connected');
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        setRealtimeStatus('reconnecting');
      }
    });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [requestId, ambulanceId, onUpdate]);

  return { realtimeStatus };
}
