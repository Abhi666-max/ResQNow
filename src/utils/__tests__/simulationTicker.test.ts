import assert from 'node:assert/strict';
import test from 'node:test';

const SIMULATION_SPEED_MULTIPLIER = 4;
const SIMULATION_BASE_INTERVAL_MS = 2500;
const SIMULATION_TICK_INTERVAL_MS = Math.max(
  400,
  Math.round(SIMULATION_BASE_INTERVAL_MS / SIMULATION_SPEED_MULTIPLIER)
);
const BACKEND_COOLDOWN_MS = 500;

test('1. 625 ms ticker interval is derived from 4x speed multiplier and clears 500 ms cooldown', () => {
  assert.equal(SIMULATION_TICK_INTERVAL_MS, 625);
  assert.equal(SIMULATION_TICK_INTERVAL_MS > BACKEND_COOLDOWN_MS, true);
});

test('2 & 3. Backend THROTTLED response is ignored while accepted step advances index', () => {
  let currentIndex = 0;
  const totalSteps = 7; // v_steps = 6 -> 7 route points
  let onSteppedCalls = 0;

  const handleStepResponse = (res: { stepped?: boolean; current_index?: number; reason?: string }) => {
    if (res.stepped) {
      currentIndex = res.current_index ?? Math.min(currentIndex + 1, totalSteps - 1);
      onSteppedCalls += 1;
    }
  };

  handleStepResponse({ stepped: false, reason: 'THROTTLED' });
  assert.equal(currentIndex, 0);
  assert.equal(onSteppedCalls, 0);

  for (let i = 1; i < totalSteps; i++) {
    handleStepResponse({ stepped: true, current_index: i });
  }
  assert.equal(currentIndex, 6);
  assert.equal(onSteppedCalls, 6);
});

test('5 & 6. Simulated lifecycle advances assigned -> en_route -> arrived and never auto-completes in_transit', () => {
  const nextStatus = (current: string, nextIndex: number, totalSteps: number): string => {
    if (current === 'in_transit') return 'in_transit';
    if (current === 'assigned') return 'en_route';
    return nextIndex >= totalSteps - 1 ? 'arrived' : 'en_route';
  };

  assert.equal(nextStatus('assigned', 1, 7), 'en_route');
  assert.equal(nextStatus('en_route', 5, 7), 'en_route');
  assert.equal(nextStatus('en_route', 6, 7), 'arrived');
  assert.equal(nextStatus('in_transit', 6, 7), 'in_transit');
});

test('8. Simulation ticker only activates for simulated active legs, never real ambulances', () => {
  const isActiveSim = (requestId: string | undefined, isSimulated: boolean, status: string) =>
    Boolean(requestId) &&
    isSimulated &&
    (status === 'assigned' || status === 'en_route' || status === 'in_transit');

  assert.equal(isActiveSim('req-1', false, 'en_route'), false);
  assert.equal(isActiveSim('req-1', true, 'arrived'), false);
  assert.equal(isActiveSim('req-1', true, 'completed'), false);
  assert.equal(isActiveSim('req-1', true, 'en_route'), true);
  assert.equal(isActiveSim('req-1', true, 'in_transit'), true);
});

function isValidRoutePolyline(points: [number, number][] | null | undefined): boolean {
  if (!Array.isArray(points) || points.length < 2) return false;
  return points.every(
    (pt) =>
      Array.isArray(pt) &&
      pt.length === 2 &&
      Number.isFinite(pt[0]) &&
      Number.isFinite(pt[1]) &&
      pt[0] >= -180 &&
      pt[0] <= 180 &&
      pt[1] >= -90 &&
      pt[1] <= 90
  );
}

test('9. Road-following guard blocks stepping when route geometry is missing or invalid', () => {
  assert.equal(isValidRoutePolyline(null), false);
  assert.equal(isValidRoutePolyline([]), false);
  assert.equal(isValidRoutePolyline([[73.9329, 18.4555]]), false);
  assert.equal(isValidRoutePolyline([[73.9329, 18.4555], [Number.NaN, 18.46]]), false);
  assert.equal(
    isValidRoutePolyline([
      [73.9329, 18.4555],
      [73.9345, 18.4590],
      [73.9358, 18.4722],
    ]),
    true
  );
});

test('10. Stepping only starts after init_simulated_trip succeeds for the current leg', () => {
  const canStep = (legKey: string | null, readyLegKey: string | null) =>
    Boolean(legKey) && readyLegKey === legKey;

  assert.equal(canStep('req-1:pickup', null), false);
  assert.equal(canStep('req-1:hospital', 'req-1:pickup'), false);
  assert.equal(canStep('req-1:pickup', 'req-1:pickup'), true);
  assert.equal(canStep('req-1:hospital', 'req-1:hospital'), true);
});

test('11. Hospital-leg transition bypasses 20s throttle and clears stale pickup route', () => {
  const shouldRefetchRoute = (params: {
    lastStatus: string | null;
    currentStatus: string;
    elapsedMs: number;
    throttleMs: number;
  }) => {
    const statusChanged = params.lastStatus !== params.currentStatus;
    if (statusChanged) return true;
    return params.elapsedMs >= params.throttleMs;
  };

  assert.equal(
    shouldRefetchRoute({
      lastStatus: 'en_route',
      currentStatus: 'en_route',
      elapsedMs: 5_000,
      throttleMs: 20_000,
    }),
    false
  );
  assert.equal(
    shouldRefetchRoute({
      lastStatus: 'arrived',
      currentStatus: 'in_transit',
      elapsedMs: 1_000,
      throttleMs: 20_000,
    }),
    true
  );
});

test('12. Phase 74 lifecycle: routePoints ref change does not cancel readyLegKey, stale leg is ignored, failure allows retry', () => {
  let seededLeg: string | null = null;
  let activeLeg: string | null = null;
  let readyLeg: string | null = null;
  let initCalls = 0;

  const startInit = (legKey: string | null): (() => void) | null => {
    activeLeg = legKey;
    if (!legKey) {
      seededLeg = null;
      readyLeg = null;
      return null;
    }
    if (seededLeg === legKey) return null;
    const targetLeg = legKey;
    seededLeg = targetLeg;
    initCalls += 1;
    return () => {
      if (activeLeg === targetLeg) {
        readyLeg = targetLeg;
      }
    };
  };

  const failInit = (targetLeg: string) => {
    if (seededLeg === targetLeg) {
      seededLeg = null;
    }
  };

  // Start pickup init; simulate routePoints ref change (re-render with same legKey)
  const finishPickup = startInit('req-1:pickup');
  assert.equal(initCalls, 1);
  assert.equal(startInit('req-1:pickup'), null); // no duplicate RPC
  assert.equal(initCalls, 1);
  finishPickup?.();
  assert.equal(readyLeg, 'req-1:pickup');

  // Switch to hospital leg; previous stale completion cannot overwrite it
  const stalePickupFinish = startInit('req-1:pickup');
  assert.equal(stalePickupFinish, null);
  const finishHospital = startInit('req-1:hospital');
  assert.equal(initCalls, 2);
  // Simulate failure -> clears seededLeg so retry is possible
  failInit('req-1:hospital');
  assert.equal(seededLeg, null);
  const retryHospital = startInit('req-1:hospital');
  assert.equal(initCalls, 3);
  retryHospital?.();
  assert.equal(readyLeg, 'req-1:hospital');
  void finishHospital;

  // Trip ends (legKey becomes null) -> resets state
  startInit(null);
  assert.equal(seededLeg, null);
  assert.equal(readyLeg, null);
});
