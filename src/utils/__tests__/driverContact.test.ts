import assert from 'node:assert/strict';
import test from 'node:test';

const ACTIVE_STATUSES = new Set(['assigned', 'en_route', 'arrived', 'in_transit']);

interface ContactPolicyInput {
  callerUid: string | null;
  callerRole: 'patient' | 'driver' | 'admin';
  requestPatientId: string;
  requestStatus: string;
  ambulanceDriverId: string | null;
  driverPhone: string | null;
}

function resolveAssignedDriverContact(input: ContactPolicyInput): { ok: boolean; phone: string | null; telUri: string | null; error?: string } {
  if (!input.callerUid) {
    return { ok: false, phone: null, telUri: null, error: 'UNAUTHORIZED' };
  }
  if (input.callerRole !== 'admin' && input.requestPatientId !== input.callerUid) {
    return { ok: false, phone: null, telUri: null, error: 'UNAUTHORIZED' };
  }
  if (!ACTIVE_STATUSES.has(input.requestStatus) || !input.ambulanceDriverId) {
    return { ok: true, phone: null, telUri: null };
  }
  const phone = input.driverPhone?.trim() || null;
  return { ok: true, phone, telUri: phone ? `tel:${phone}` : null };
}

test('returns contact and tel: URI for own active request', () => {
  assert.deepEqual(
    resolveAssignedDriverContact({
      callerUid: 'p1',
      callerRole: 'patient',
      requestPatientId: 'p1',
      requestStatus: 'en_route',
      ambulanceDriverId: 'd1',
      driverPhone: ' +919876543210 ',
    }),
    { ok: true, phone: '+919876543210', telUri: 'tel:+919876543210' }
  );
});

test('rejects other patient request', () => {
  assert.deepEqual(
    resolveAssignedDriverContact({
      callerUid: 'p2',
      callerRole: 'patient',
      requestPatientId: 'p1',
      requestStatus: 'en_route',
      ambulanceDriverId: 'd1',
      driverPhone: '+919876543210',
    }),
    { ok: false, phone: null, telUri: null, error: 'UNAUTHORIZED' }
  );
});

test('returns null phone for null/empty phone, unassigned, completed, or cancelled', () => {
  assert.equal(
    resolveAssignedDriverContact({
      callerUid: 'p1',
      callerRole: 'patient',
      requestPatientId: 'p1',
      requestStatus: 'en_route',
      ambulanceDriverId: 'd1',
      driverPhone: '   ',
    }).phone,
    null
  );
  assert.equal(
    resolveAssignedDriverContact({
      callerUid: 'p1',
      callerRole: 'patient',
      requestPatientId: 'p1',
      requestStatus: 'assigned',
      ambulanceDriverId: null,
      driverPhone: '+919876543210',
    }).phone,
    null
  );
  assert.equal(
    resolveAssignedDriverContact({
      callerUid: 'p1',
      callerRole: 'patient',
      requestPatientId: 'p1',
      requestStatus: 'completed',
      ambulanceDriverId: 'd1',
      driverPhone: '+919876543210',
    }).phone,
    null
  );
  assert.equal(
    resolveAssignedDriverContact({
      callerUid: 'p1',
      callerRole: 'patient',
      requestPatientId: 'p1',
      requestStatus: 'cancelled',
      ambulanceDriverId: 'd1',
      driverPhone: '+919876543210',
    }).phone,
    null
  );
});
