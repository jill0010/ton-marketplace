# V4 Premium production integration — disabled installation evidence

Source: 858d97d49c67b071280802579d0b1cf9e95f1403
Project: qmvvlkierfiogituccbo
Migration: install_v4_premium_stablecoin_disabled
Migration tool returned success: true.
Post-install readback: routes=8, released=0, invoices=0, receipts=0, rls_tables=10, exposed_rpc=0.

| Edge Function | Version | State | Gateway JWT |
|---|---:|---|---|
| create-v4-premium-stablecoin-order | 1 | ACTIVE | true |
| verify-v4-premium-stablecoin-payment | 1 | ACTIVE | true |
| v4-premium-stablecoin-status | 1 | ACTIVE | true |
| v4-premium-customer-orders | 1 | ACTIVE | true |
| v4-premium-stablecoin-observer | 1 | ACTIVE | false (independent scoped token in handler) |
| admin-premium-order-action | 48 | ACTIVE | true |

Security advisor reported an RLS/no-policy informational notice (internal service-only tables use explicit grants) and existing Premium anonymous-auth policy warnings; these are not an end-to-end security acceptance. RPC permissions readback found zero exposed V4 Premium functions to anon/authenticated. No funds transferred. No route enabled. No live authenticated request or provider compatibility test performed. No VPS installation performed by this session. Remaining: VPS staging, independent provider and token configuration, authorization/negative and controlled live payment acceptance, exception recovery and release decision. Do not enable payment routes or release flags based solely on this evidence.
