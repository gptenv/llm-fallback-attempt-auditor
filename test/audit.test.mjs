import assert from 'node:assert/strict';
import test from 'node:test';
import { auditLlmAttempts, example } from '../audit.mjs';

test('example groups retry attempts and exposes actual provider fallback and billable timeout', () => {
  const result = auditLlmAttempts(example);
  assert.equal(result.logical_request_count, 2);
  assert.equal(result.reported_cost_usd_micros, 5400);
  const request = result.requests.find(row => row.logical_request_id === 'run-41');
  assert.equal(request.billable_failed_attempt_count, 1);
  assert.deepEqual(request.served_providers, ['anthropic', 'openai']);
  assert.ok(request.findings.some(row => row.code === 'requested_vs_served_mismatch'));
});

test('missing costs remain unknown and are not made into zero-cost evidence', () => {
  const result = auditLlmAttempts({ attempts: [{ logical_request_id: 'r', attempt_number: 1, status: 'success' }] });
  assert.equal(result.reported_cost_usd_micros, 0);
  assert.equal(result.attempts_with_reported_cost, 0);
  assert.equal(result.requests[0].attempts_with_reported_cost, 0);
});

test('duplicate IDs are reported while supplied cost rows remain unchanged', () => {
  const result = auditLlmAttempts({ attempts: [
    { logical_request_id: 'r1', attempt_id: 'a', attempt_number: 1, status: 'success', provider_request_id: 'p', cost_usd_micros: 10 },
    { logical_request_id: 'r2', attempt_id: 'a', attempt_number: 1, status: 'error', provider_request_id: 'p', cost_usd_micros: 20 },
  ] });
  assert.equal(result.reported_cost_usd_micros, 30);
  assert.equal(result.findings.filter(row => row.code === 'duplicate_attempt_id').length, 1);
  assert.equal(result.findings.filter(row => row.code === 'duplicate_provider_request_id').length, 3);
});

test('gaps, repeated attempt numbers, multiple successes and billed failures are identified', () => {
  const result = auditLlmAttempts({ attempts: [
    { logical_request_id: 'r', attempt_number: 1, status: 'timeout', cost_usd_micros: 1 },
    { logical_request_id: 'r', attempt_number: 1, status: 'success', cost_usd_micros: 1 },
    { logical_request_id: 'r', attempt_number: 3, status: 'success', cost_usd_micros: 1 },
  ] });
  const codes = result.requests[0].findings.map(row => row.code);
  assert.ok(codes.includes('duplicate_attempt_number'));
  assert.ok(codes.includes('attempt_number_gap'));
  assert.ok(codes.includes('billable_failed_attempt'));
  assert.ok(codes.includes('multiple_successful_attempts'));
});

test('invalid statuses, timestamps and oversized batches fail closed', () => {
  assert.throws(() => auditLlmAttempts({ attempts: [{ logical_request_id: 'r', attempt_number: 1, status: 'unknown' }] }), /status/);
  assert.throws(() => auditLlmAttempts({ attempts: [{ logical_request_id: 'r', attempt_number: 1, status: 'success', started_at: 'tomorrow' }] }), /ISO 8601/);
  assert.throws(() => auditLlmAttempts({ attempts: new Array(1001).fill({ logical_request_id: 'r', attempt_number: 1, status: 'success' }) }), /at most 1000/);
});
