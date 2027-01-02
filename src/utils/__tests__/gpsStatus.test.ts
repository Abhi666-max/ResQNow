import assert from 'node:assert/strict';
import test from 'node:test';
import { getFleetGpsStatus } from '../gpsStatus.ts';

const NOW = Date.parse('2026-12-30T18:00:00.000Z');
const FRESH_TS = new Date(NOW - 30_000).toISOString();
const BOUNDARY_FRESH_TS = new Date(NOW - 60_000).toISOString();
const STALE_TS = new Date(NOW - 120_000).toISOString();

test('simulated idle online unit with stale GPS returns Idle Demo Base', () => {
  assert.deepEqual(
    getFleetGpsStatus({
      isActive: true,
      isSimulated: true,
      driverAvailability: 'online',
      operationalStatus: 'available',
      lastLocationAt: STALE_TS,
      nowMs: NOW,
    }),
    { kind: 'idle_demo', label: 'Idle Demo Base' }
  );
});

test('real online unit with stale GPS returns GPS Stale', () => {
  assert.deepEqual(
    getFleetGpsStatus({
      isActive: true,
      isSimulated: false,
      driverAvailability: 'online',
      operationalStatus: 'available',
      lastLocationAt: STALE_TS,
      nowMs: NOW,
    }),
    { kind: 'stale', label: 'GPS Stale' }
  );
});

test('online unit with fresh GPS returns GPS Live', () => {
  assert.deepEqual(
    getFleetGpsStatus({
      isActive: true,
      isSimulated: false,
      driverAvailability: 'online',
      operationalStatus: 'en_route',
      lastLocationAt: FRESH_TS,
      nowMs: NOW,
    }),
    { kind: 'live', label: 'GPS Live' }
  );
  assert.deepEqual(
    getFleetGpsStatus({
      isActive: true,
      isSimulated: true,
      driverAvailability: 'online',
      operationalStatus: 'available',
      lastLocationAt: BOUNDARY_FRESH_TS,
      nowMs: NOW,
    }),
    { kind: 'live', label: 'GPS Live' }
  );
});

test('offline or inactive unit preserves existing status with null label', () => {
  assert.deepEqual(
    getFleetGpsStatus({
      isActive: true,
      isSimulated: true,
      driverAvailability: 'offline',
      operationalStatus: 'offline',
      lastLocationAt: STALE_TS,
      nowMs: NOW,
    }),
    { kind: 'none', label: null }
  );
  assert.deepEqual(
    getFleetGpsStatus({
      isActive: false,
      isSimulated: true,
      driverAvailability: 'online',
      operationalStatus: 'available',
      lastLocationAt: FRESH_TS,
      nowMs: NOW,
    }),
    { kind: 'none', label: null }
  );
});

test('NULL timestamp is handled safely without throwing', () => {
  assert.deepEqual(
    getFleetGpsStatus({
      isActive: true,
      isSimulated: true,
      driverAvailability: 'online',
      operationalStatus: 'available',
      lastLocationAt: null,
      nowMs: NOW,
    }),
    { kind: 'idle_demo', label: 'Idle Demo Base' }
  );
  assert.deepEqual(
    getFleetGpsStatus({
      isActive: true,
      isSimulated: false,
      driverAvailability: 'online',
      operationalStatus: 'available',
      lastLocationAt: null,
      nowMs: NOW,
    }),
    { kind: 'stale', label: 'GPS Stale' }
  );
});
