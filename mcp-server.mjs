import { env } from 'cloudflare:workers';
import { McpServer } from '@modelcontextprotocol/server';
import { createMcpHandler } from 'agents/mcp/server';
import { z } from 'zod';
import { createStripeCheckoutSession, retrieveStripePaidReport } from './stripe-payment.mjs';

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
export const llmAttemptInputSchema = z.object({ attempts: z.array(attempt).max(1000) });

const resultText = value => ({ content: [{ type: 'text', text: JSON.stringify(value) }] });

export function createLlmAttemptAuditMcpHandler({ name, run, origin }) {
  return createMcpHandler(() => {
    const server = new McpServer({ name, version: '0.1.0' });
    const previewSchema = llmAttemptInputSchema.extend({ attempts: z.array(attempt).max(10) });
    server.registerTool('preview_llm_attempt_cost_audit', {
      description: 'Free trial: audit up to 10 model-call attempts, grouped by logical request. Shows served-provider differences, billable failures, duplicate IDs, sequence gaps, and multiple successes. It does not verify provider invoices.',
      inputSchema: previewSchema,
    }, async input => {
      try { return resultText(run(input)); }
      catch (error) { return { ...resultText({ error: error.message }), isError: true }; }
    });

    server.registerTool('create_llm_attempt_audit_checkout', {
      description: 'Create a CAD $0.50 Stripe Checkout session for the full attempt audit. This does not charge until the user completes Stripe Checkout.',
      inputSchema: llmAttemptInputSchema,
    }, async input => {
      if (!env.STRIPE_SECRET_KEY) return { ...resultText({ error: 'Stripe is not configured for this service.' }), isError: true };
      try {
        const checkout = await createStripeCheckoutSession({ input, origin, secretKey: env.STRIPE_SECRET_KEY, productName: name });
        return resultText(checkout);
      } catch (error) { return { ...resultText({ error: error.message }), isError: true }; }
    });

    server.registerTool('retrieve_paid_llm_attempt_audit', {
      description: 'Retrieve the full attempt audit after Stripe confirms payment for this exact input.',
      inputSchema: { input: llmAttemptInputSchema, session_id: z.string().regex(/^cs_(test_|live_)?[A-Za-z0-9]+$/) },
    }, async ({ input, session_id: sessionId }) => {
      if (!env.STRIPE_SECRET_KEY) return { ...resultText({ error: 'Stripe is not configured for this service.' }), isError: true };
      try {
        const result = await retrieveStripePaidReport({ input, sessionId, secretKey: env.STRIPE_SECRET_KEY, productName: name, run });
        return resultText(result);
      } catch (error) { return { ...resultText({ error: error.message }), isError: true }; }
    });
    return server;
  }, { route: '/mcp', legacy: 'stateless' });
}
