import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculateBearingDegrees,
  computeRouteRemainingMeters,
  estimateEtaSeconds,
  formatDistance,
  formatEta,
  haversineDistanceMeters,
  trimRouteFromPosition,
} from '../geo.ts';

test('haversineDistanceMeters returns 0 for identical coordinates', () => {
  assert.equal(haversineDistanceMeters(18.4555, 73.9329, 18.4555, 73.9329), 0);
});

test('haversineDistanceMeters computes known Pune distance within tolerance', () => {
  const dist = haversineDistanceMeters(18.4555, 73.9329, 18.472233, 73.935759);
  assert.ok(dist > 1700 && dist < 2100, `Expected ~1885m, got ${dist}`);
});

test('estimateEtaSeconds handles 0m, short distance, and normal distance', () => {
  assert.equal(estimateEtaSeconds(0), 0);
  assert.equal(estimateEtaSeconds(25), 0);
  assert.equal(estimateEtaSeconds(100), 30);
  assert.equal(estimateEtaSeconds(5000, 30), 600);
});

test('formatEta and formatDistance format values cleanly', () => {
  assert.equal(formatEta(null), '-- min');
  assert.equal(formatEta(20), '< 1 min');
  assert.equal(formatEta(120), '2 min');
  assert.equal(formatDistance(null), '-- km');
  assert.equal(formatDistance(450), '450 m');
  assert.equal(formatDistance(1500), '1.5 km');
});

test('calculateBearingDegrees returns 0 for due North and 90 for due East', () => {
  const north = calculateBearingDegrees(18.4, 73.9, 18.5, 73.9);
  const east = calculateBearingDegrees(18.4, 73.9, 18.4, 74.0);
  assert.ok(Math.abs(north - 0) < 0.1 || Math.abs(north - 360) < 0.1);
  assert.ok(Math.abs(east - 90) < 0.5);
});

test('trimRouteFromPosition trims passed segments and handles invalid inputs', () => {
  const route: Array<[number, number]> = [
    [73.9, 18.4],
    [73.91, 18.41],
    [73.92, 18.42],
  ];
  const trimmed = trimRouteFromPosition(route, 73.912, 18.412);
  assert.deepEqual(trimmed, [
    [73.912, 18.412],
    [73.92, 18.42],
  ]);
  assert.deepEqual(trimRouteFromPosition(route, Number.NaN, 18.4), route);
  assert.deepEqual(trimRouteFromPosition([], 73.9, 18.4), []);
});

test('computeRouteRemainingMeters sums multi-point route distance', () => {
  const total = computeRouteRemainingMeters([
    [73.9329, 18.4555],
    [73.935759, 18.472233],
  ]);
  assert.ok(total > 1700 && total < 2100);
  assert.equal(computeRouteRemainingMeters([]), 0);
});
