import { z } from 'zod';

const count = z.number().int().nonnegative();
const record = z.record(z.string(), z.json());

export const comparisonOutputs = {
  audit_llm_attempt_costs: z.object({
    attempt_count: count,
    logical_request_count: count,
    attempts_with_reported_cost: count,
    reported_cost_usd_micros: count,
    requests_with_fallback_mismatch: count,
    requests_with_billable_failures: count,
    requests_with_multiple_successes: count,
    requests: z.array(record),
    findings: z.array(record),
    notes: z.array(z.string()),
  }),
};
