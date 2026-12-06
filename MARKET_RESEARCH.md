# Market research

Reviewed December 6, 2026 while selecting this product.

## Demand signals

- In a recent OpenTelemetry discussion, an operator said fallback traffic left only the final model in traces, hiding which provider actually served an attempt and making invoice attribution unreliable: [Fallback traffic made our model cost attribution unreliable](https://www.reddit.com/r/OpenTelemetry/comments/1y16u5w/fallback_traffic_made_our_model_cost_attribution/).
- A public issue in an LLM gateway describes recorded spend counting only the final response even when earlier retry attempts may have been billed, understating actual provider usage by multiple attempts: [Lotus AI issue #232](https://github.com/sgajbi/lotus-ai/issues/232).
- Another operations discussion describes failed retries and fallback attempts inflating per-task cost while aggregate token totals hide that difference: [Token costs were not the retries](https://www.reddit.com/r/mlops/comments/1udb95j/anyone_actually_dashboarding_llm_cost_per_call/).

These reports support a specific audit workflow: group model call attempts by the logical request, preserve each requested and served provider/model, and flag costs on failed attempts and repeated identifiers. They do not establish broad market size or willingness to pay.

## Existing alternatives and product boundary

There are existing LLM observability, gateway, and spend tools. For example, [Tokely](https://tokely.me/llm-observability) advertises per-request attempt logs and usage tracking, while the [QVeris guide](https://qveris.ai/guides/track-llm-usage-cost) describes reconciling request traces and provider exports. This Worker is not a replacement for those products and does not claim to verify invoices.

The narrower offer is a stateless, one-off audit of caller-prepared attempt rows. It needs no provider API key, account connection, data store, LLM call, or recurring Cloudflare resource. That makes a limited trial possible on the existing Workers plan. Whether the per-report price converts buyers remains unproven until an independent paid purchase occurs.

## Limitations

The service can only flag evidence present in the submitted rows. It cannot detect attempts omitted from the source export, prove a cost was charged, decide whether a fallback was permitted, or recover provider/model information that was not recorded. Missing cost values remain unknown. Repeated identifiers are warnings; the service does not discard rows or silently deduplicate charges.
