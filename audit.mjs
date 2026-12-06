const MAX_ATTEMPTS = 1000;

function text(value, label, max = 160, optional = false) {
  if (value === undefined && optional) return null;
  if (typeof value !== 'string' || value.length > max || (!optional && !value.trim())) {
    throw new Error(`${label} must be a non-empty string of at most ${max} characters.`);
  }
  return value.trim();
}

function integer(value, label, min = 0, max = Number.MAX_SAFE_INTEGER, optional = false) {
  if (value === undefined && optional) return null;
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${label} must be a safe integer from ${min} to ${max}.`);
  }
  return value;
}

export function auditLlmAttempts(input = {}) {
  const attempts = input.attempts;
  if (!Array.isArray(attempts) || attempts.length > MAX_ATTEMPTS) {
    throw new Error(`attempts must contain at most ${MAX_ATTEMPTS} rows.`);
  }

  const normalized = attempts.map((row, index) => {
    const label = `attempts[${index}]`;
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error(`${label} must be an object.`);
    const status = row.status;
    if (!['success', 'error', 'timeout', 'cancelled'].includes(status)) {
      throw new Error(`${label}.status must be success, error, timeout, or cancelled.`);
    }
    if (row.started_at !== undefined && (typeof row.started_at !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(row.started_at) || Number.isNaN(Date.parse(row.started_at)))) {
      throw new Error(`${label}.started_at must be an ISO 8601 timestamp with a timezone.`);
    }
    return {
      row: index,
      logical_request_id: text(row.logical_request_id, `${label}.logical_request_id`),
      attempt_id: text(row.attempt_id, `${label}.attempt_id`, 160, true),
      attempt_number: integer(row.attempt_number, `${label}.attempt_number`, 1, 1000),
      status,
      requested_provider: text(row.requested_provider, `${label}.requested_provider`, 100, true),
      served_provider: text(row.served_provider, `${label}.served_provider`, 100, true),
      requested_model: text(row.requested_model, `${label}.requested_model`, 160, true),
      served_model: text(row.served_model, `${label}.served_model`, 160, true),
      provider_request_id: text(row.provider_request_id, `${label}.provider_request_id`, 200, true),
      cost_usd_micros: integer(row.cost_usd_micros, `${label}.cost_usd_micros`, 0, 1_000_000_000_000, true),
      input_tokens: integer(row.input_tokens, `${label}.input_tokens`, 0, 1_000_000_000, true),
      output_tokens: integer(row.output_tokens, `${label}.output_tokens`, 0, 1_000_000_000, true),
      started_at: row.started_at ?? null,
    };
  });

  const attemptIds = new Map();
  const providerRequestIds = new Map();
  for (const attempt of normalized) {
    for (const [field, map] of [['attempt_id', attemptIds], ['provider_request_id', providerRequestIds]]) {
      const value = attempt[field];
      if (value === null) continue;
      const rows = map.get(value) ?? [];
      rows.push(attempt.row);
      map.set(value, rows);
    }
  }

  const groups = new Map();
  for (const attempt of normalized) {
    const rows = groups.get(attempt.logical_request_id) ?? [];
    rows.push(attempt);
    groups.set(attempt.logical_request_id, rows);
  }

  const requests = [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([id, rows]) => {
    rows.sort((a, b) => a.attempt_number - b.attempt_number || a.row - b.row);
    const findings = [];
    const byNumber = new Map();
    for (const attempt of rows) byNumber.set(attempt.attempt_number, (byNumber.get(attempt.attempt_number) ?? 0) + 1);
    const numbers = [...byNumber.keys()].sort((a, b) => a - b);
    const gaps = [];
    for (let n = numbers[0] ?? 1; n <= (numbers.at(-1) ?? 0); n++) if (!byNumber.has(n)) gaps.push(n);
    const duplicateAttemptNumbers = numbers.filter(n => byNumber.get(n) > 1);
    if (gaps.length) findings.push({ code: 'attempt_number_gap', attempt_numbers: gaps, severity: 'review' });
    if (duplicateAttemptNumbers.length) findings.push({ code: 'duplicate_attempt_number', attempt_numbers: duplicateAttemptNumbers, severity: 'review' });

    const successful = rows.filter(a => a.status === 'success');
    const billableErrors = rows.filter(a => a.status !== 'success' && a.cost_usd_micros > 0);
    const billable = rows.filter(a => a.cost_usd_micros !== null && a.cost_usd_micros > 0);
    const servedProviders = [...new Set(rows.map(a => a.served_provider).filter(Boolean))].sort();
    const requestedProviders = [...new Set(rows.map(a => a.requested_provider).filter(Boolean))].sort();
    const hasProviderMismatch = rows.some(a => a.requested_provider && a.served_provider && a.requested_provider.toLowerCase() !== a.served_provider.toLowerCase());
    const hasModelMismatch = rows.some(a => a.requested_model && a.served_model && a.requested_model.toLowerCase() !== a.served_model.toLowerCase());
    if (hasProviderMismatch || hasModelMismatch) findings.push({ code: 'requested_vs_served_mismatch', severity: 'review' });
    if (billableErrors.length) findings.push({ code: 'billable_failed_attempt', rows: billableErrors.map(a => a.row), severity: 'review' });
    if (successful.length > 1) findings.push({ code: 'multiple_successful_attempts', rows: successful.map(a => a.row), severity: 'review' });
    if (billable.length > 1) findings.push({ code: 'multiple_billable_attempts', rows: billable.map(a => a.row), severity: 'review' });
    if (rows.some(a => a.cost_usd_micros > 0 && !a.served_provider)) findings.push({ code: 'billable_attempt_missing_served_provider', severity: 'incomplete' });
    const duplicateProviderIds = rows.filter(a => a.provider_request_id && (providerRequestIds.get(a.provider_request_id)?.length ?? 0) > 1);
    if (duplicateProviderIds.length) findings.push({ code: 'duplicate_provider_request_id', rows: [...new Set(duplicateProviderIds.map(a => a.row))], severity: 'review' });

    const reportedCost = rows.reduce((sum, a) => sum + (a.cost_usd_micros ?? 0), 0);
    if (!Number.isSafeInteger(reportedCost)) throw new Error(`Reported cost total for ${id} exceeds safe integer precision.`);
    return {
      logical_request_id: id,
      attempt_count: rows.length,
      reported_cost_usd_micros: reportedCost,
      attempts_with_reported_cost: rows.filter(a => a.cost_usd_micros !== null).length,
      successful_attempt_count: successful.length,
      billable_failed_attempt_count: billableErrors.length,
      requested_providers: requestedProviders,
      served_providers: servedProviders,
      findings,
      attempts: rows,
    };
  });

  const globalFindings = [];
  for (const [id, rows] of attemptIds) if (rows.length > 1) globalFindings.push({ code: 'duplicate_attempt_id', identifier: id, rows, severity: 'review' });
  for (const [id, rows] of providerRequestIds) if (rows.length > 1) globalFindings.push({ code: 'duplicate_provider_request_id', identifier: id, rows, severity: 'review' });
  const reportedCost = normalized.reduce((sum, a) => sum + (a.cost_usd_micros ?? 0), 0);
  if (!Number.isSafeInteger(reportedCost)) throw new Error('Reported cost total exceeds safe integer precision.');
  const flatFindings = requests.flatMap(request => request.findings.map(finding => ({ logical_request_id: request.logical_request_id, ...finding })));
  return {
    attempt_count: normalized.length,
    logical_request_count: groups.size,
    attempts_with_reported_cost: normalized.filter(a => a.cost_usd_micros !== null).length,
    reported_cost_usd_micros: reportedCost,
    requests_with_fallback_mismatch: requests.filter(r => r.findings.some(f => f.code === 'requested_vs_served_mismatch')).length,
    requests_with_billable_failures: requests.filter(r => r.billable_failed_attempt_count > 0).length,
    requests_with_multiple_successes: requests.filter(r => r.successful_attempt_count > 1).length,
    requests,
    findings: [...globalFindings, ...flatFindings],
    notes: [
      'This report analyzes only the attempt records you supplied; it does not verify provider invoices, infer missing charges, or estimate token prices.',
      'A requested-versus-served provider or model difference may be an intentional fallback. Review it against your routing policy.',
      'Reported cost fields are summed exactly in integer USD micros (1 USD = 1,000,000 micros); missing costs are treated as unknown, not zero for coverage counts.',
      'Inputs are processed in memory for this request and are not retained by this service.',
    ],
  };
}

export const example = {
  attempts: [
    { logical_request_id: 'run-41', attempt_id: 'try-1', attempt_number: 1, requested_provider: 'anthropic', served_provider: 'anthropic', requested_model: 'claude-sonnet', served_model: 'claude-sonnet', status: 'timeout', provider_request_id: 'req-an-1', cost_usd_micros: 1800, input_tokens: 1200, output_tokens: 0, started_at: '2026-12-06T10:00:00Z' },
    { logical_request_id: 'run-41', attempt_id: 'try-2', attempt_number: 2, requested_provider: 'anthropic', served_provider: 'openai', requested_model: 'claude-sonnet', served_model: 'gpt-5.6', status: 'success', provider_request_id: 'req-oa-2', cost_usd_micros: 2700, input_tokens: 1200, output_tokens: 300, started_at: '2026-12-06T10:00:04Z' },
    { logical_request_id: 'run-42', attempt_id: 'try-3', attempt_number: 1, requested_provider: 'openai', served_provider: 'openai', requested_model: 'gpt-5.6', served_model: 'gpt-5.6', status: 'success', provider_request_id: 'req-oa-3', cost_usd_micros: 900, input_tokens: 650, output_tokens: 110, started_at: '2026-12-06T10:01:00Z' },
  ],
};
