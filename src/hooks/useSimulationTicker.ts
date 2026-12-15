import { useEffect, useRef } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { supabase } from '@/services/supabase';
import type { EmergencyRequestStatus } from '@/types/domain';

interface UseSimulationTickerParams {
  requestId?: string;
  isSimulated: boolean;
  status?: EmergencyRequestStatus | string;
  onStepped?: () => void;
}

export function useSimulationTicker({
  requestId,
  isSimulated,
  status,
  onStepped,
}: UseSimulationTickerParams) {
  const inFlightRef = useRef(false);
  const appStateRef = useRef<string>(AppState.currentState ?? 'active');

  const isActiveSim =
    Boolean(requestId) &&
    isSimulated &&
    (status === 'assigned' || status === 'en_route' || status === 'in_transit');

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      appStateRef.current = next;
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!isActiveSim || !requestId) return;

    const tick = async () => {
      if (inFlightRef.current || appStateRef.current !== 'active') return;
      inFlightRef.current = true;
      try {
        const { data } = await supabase.rpc('step_simulated_trip', {
          p_request_id: requestId,
        });
        const res = data as { stepped?: boolean } | null;
        if (res?.stepped && onStepped) {
          onStepped();
        }
      } catch {
        // Non-fatal: next interval or Realtime update will recover
      } finally {
        inFlightRef.current = false;
      }
    };

    const intervalId = setInterval(() => {
      void tick();
    }, 2500);

    return () => {
      clearInterval(intervalId);
    };
  }, [isActiveSim, requestId, onStepped]);
}
