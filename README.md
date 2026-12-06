# LLM Fallback Attempt Auditor

Stateless, deterministic analysis of model-call attempt records. Group retries by logical request, then review provider/model routing differences, sequence gaps, repeated IDs, multiple successful attempts, and reported charges on failures.

The report is an audit of supplied records. It does not connect to model providers, reconcile an invoice, decide whether a retry should have been billed, or claim missing cost data is zero. Provider/model changes may be intentional routing; inspect findings against your own routing policy.

## Try it

- [Live service](https://llm-fallback-attempt-auditor.defcronyke.workers.dev/)
- [Free synthetic request and result](https://llm-fallback-attempt-auditor.defcronyke.workers.dev/example)
- [MCP endpoint](https://llm-fallback-attempt-auditor.defcronyke.workers.dev/mcp)
- [OpenAPI](https://llm-fallback-attempt-auditor.defcronyke.workers.dev/openapi.json)
- [Payment options](https://llm-fallback-attempt-auditor.defcronyke.workers.dev/payments)

The MCP preview `preview_llm_attempt_cost_audit` accepts up to 10 attempts at no cost. Full reports accept up to 1,000 attempts and cost 0.02 USDC on Base using x402. A full report can also be retrieved after Stripe confirms a CAD $0.50 checkout when the operator has configured Stripe. The Stripe integration is present in the code; hosted checkout is not available until `STRIPE_SECRET_KEY` is configured.

Manual EVM, Bitcoin, Interac e-Transfer, and PayPal arrangements require confirming terms first. Manual transfers are reviewed by a person; they do not automatically unlock a report.

## Input fields

Each `attempts` row requires `logical_request_id`, a 1-based `attempt_number`, and `status` (`success`, `error`, `timeout`, or `cancelled`). Optional fields capture attempt/provider IDs, requested and served provider/model, timestamp, token counts, and `cost_usd_micros`.

`cost_usd_micros` is a caller-reported integer in millionths of one US dollar. The service sums supplied values as-is. It never estimates pricing. Missing amounts remain unknown in the coverage count.

Example:

```json
{
  "attempts": [
    {
      "logical_request_id": "run-41",
      "attempt_id": "try-1",
      "attempt_number": 1,
      "requested_provider": "anthropic",
      "served_provider": "anthropic",
      "requested_model": "claude-sonnet",
      "served_model": "claude-sonnet",
      "status": "timeout",
      "provider_request_id": "req-an-1",
      "cost_usd_micros": 1800
    },
    {
      "logical_request_id": "run-41",
      "attempt_id": "try-2",
      "attempt_number": 2,
      "requested_provider": "anthropic",
      "served_provider": "openai",
      "requested_model": "claude-sonnet",
      "served_model": "gpt-5.6",
      "status": "success",
      "provider_request_id": "req-oa-2",
      "cost_usd_micros": 2700
    }
  ]
}
```

## API

POST the request JSON to `/v1/audit`. An unsigned request returns the exact x402 payment requirements. An authorized payment is required before the full report is returned.

The service processes input in memory, makes no model/API calls, retains no attempt rows, and does not accept prompts or generated content. Do not include secrets or customer-identifying data in IDs.

See [market research and limitations](MARKET_RESEARCH.md) for the demand signals and competing products reviewed before launch.

## Local development

```sh
npm ci
npm test
npm run build
```

The project is MIT-licensed. No additional Cloudflare service is required beyond the Worker.
