import { z } from 'zod';
import { createProductWorker } from './product-worker.mjs';
import { auditLlmAttempts, example } from './audit.mjs';

const attempt = z.object({
  logical_request_id: z.string().min(1).max(160),
  attempt_id: z.string().min(1).max(160).optional(),
  attempt_number: z.number().int().min(1).max(1000),
  status: z.enum(['success', 'error', 'timeout', 'cancelled']),
  requested_provider: z.string().max(100).optional(),
  served_provider: z.string().max(100).optional(),
  requested_model: z.string().max(160).optional(),
  served_model: z.string().max(160).optional(),
  provider_request_id: z.string().max(200).optional(),
  cost_usd_micros: z.number().int().min(0).max(1_000_000_000_000).optional(),
  input_tokens: z.number().int().min(0).max(1_000_000_000).optional(),
  output_tokens: z.number().int().min(0).max(1_000_000_000).optional(),
  started_at: z.string().datetime({ offset: true }).optional(),
});

const inputSchema = z.object({ attempts: z.array(attempt).max(1000) });

const app = createProductWorker({
  operationId: 'audit_llm_attempt_costs',
  name: 'LLM Fallback Attempt Auditor',
  path: '/v1/audit',
  description: 'Group AI model call attempts by logical request and surface provider fallback, retry sequence gaps, duplicate IDs, multiple billable attempts, and charges on failed attempts.',
  price: '0.02',
  example,
  schema: z.toJSONSchema(inputSchema),
  mcpInputSchema: inputSchema,
  run: auditLlmAttempts,
  privacy: 'Submit model call attempt records as JSON. This service makes no provider or billing connections, calls no AI providers, and does not store submitted records. Costs are reported input values, not invoice verification.',
  guide: [{ href: '/example', label: 'Try the free sample' }],
});

export default app;
