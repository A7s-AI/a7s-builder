---
slug: commerce
order: 40
group: core
since: v1.0.0
updated: v1.3.0
install: "pnpm create:starter --target ../my-product --add commerce --plan"
verify: "pnpm run test:e2e:commerce:mock"
routes: [/account/billing, /account/credits, /account/redeem, /admin/orders, /admin/subscriptions, /admin/credits, /admin/redeem, /admin/reviews, /api/commerce/webhooks/waffo, /api/commerce/webhooks/dodo, /api/commerce/webhooks/stripe]
env_vars: [COMMERCE_CATALOG, COMMERCE_REDEEM_ENABLED, SIGNUP_BONUS_ENABLED, SIGNUP_BONUS_CREDITS, SIGNUP_BONUS_EXPIRY_DAYS, SIGNUP_BONUS_DAILY_CAP]
commands: [create:starter, test:e2e:commerce:mock, test:e2e:commerce:sandbox, test:e2e:commerce:cleanup, deploy:check]
hero_image: /docs/assets/docs/commerce/dispute-tristate-freeze.webp
hero_dark_image: null
diagram: /docs/diagrams/commerce.svg
start_anchor: "#154-commerce-ledger-migrations-00010012-redeem-codes-and-direct-grants"
prev: auth-account
next: admin-console
title: "Comércio, 3 gateways e razão de créditos"
nav_label: "Comércio e pagamentos"
summary: "Waffo Pancake → Dodo Payments → Stripe com 63 tabelas, 37 triggers, razão de créditos (expiração primeiro), congelamento reversível por disputa e E2E em dois níveis."
hero_alt: "Fluxo de congelamento reversível por disputa no A7s Builder para open, won e lost."
---

O módulo `commerce` integra **Waffo Pancake → Dodo Payments → Stripe** com um **razão de créditos (expiração primeiro)** atômico no Cloudflare D1.

## Fluxo de pagamentos e disputas

```mermaid
flowchart LR
  A["Waffo / Dodo / Stripe"] --> B["Assinatura"]
  B --> C["db.batch()"]
  C --> D["open/won/lost"]
  D --> E["Créditos e recibos"]
```

![Configuração de pagamentos anonimizada para Waffo Pancake, Dodo Payments e Stripe](/docs/assets/docs/commerce/admin-settings-payments-sanitized.webp)

| Ordem | Gateway | Perfil ideal | Webhook |
| --- | --- | --- | --- |
| 1 (padrão) | **Waffo Pancake** *(patrocinador)* | Sem empresa · Pró-AIGC | RSA-SHA256 (`/api/commerce/webhooks/waffo`) |
| 2 | **Dodo Payments** *(patrocinador)* | Pagamentos empresa · menor taxa (`3.8% + $0.40`) | Standard Webhooks (`/api/commerce/webhooks/dodo`) |
| 3 | **Stripe** *(nativo)* | Contas já ativas | HMAC (`/api/commerce/webhooks/stripe`) |

## Esquema e invariantes

Pelo `SCHEMA_INVENTORY`, `0001..0012` soma **63 tabelas, 1 view (`starter_batch_balance`) e 37 triggers**. Os 16 arquivos SQL totalizam **68 tabelas e 37 triggers** (**69 nomes de tabela D1** com `starter_owner_environment`).

- Nunca use `db.transaction()` no D1: opere com `db.batch()`, triggers e `chunkByD1Params` (`<= 80` parâmetros).
- Assinaturas duplicadas retornam `409 subscription_already_active`.
- Códigos de resgate (`COMMERCE_REDEEM_ENABLED=true`) retornam `409 redeem_paid_subscription_conflict` em assinaturas pagas ativas.

![Histórico de cobrança do A7s Builder com pacotes, assinaturas e recibos pagos](/docs/assets/docs/commerce/account-billing-en.webp)

## Congelamento reversível por disputa e bônus de cadastro

`dispute.ts` combina `upstream_at_ms` com a trava `reclaim_applied` (`open` congela, `won` descongela, `lost` recolhe uma única vez).

![Configuração do bônus único após verificação com teto diário UTC e lista de domínios](/docs/assets/docs/commerce/signup-bonus-anti-abuse.webp)

`SIGNUP_BONUS_ENABLED` começa em `false`. Ativado, concede `20` créditos (`30` dias, limite diário UTC de `200`); domínios descartáveis bloqueiam apenas o bônus gratuito.

## E2E em dois níveis

![Relatório E2E separando contratos assinados Tier 1 e sandboxes reais Tier 2](/docs/assets/docs/commerce/payment-sandbox-e2e.webp)

| Nível | Comando | Status atual |
| --- | --- | --- |
| Tier 1 | `pnpm run test:e2e:commerce:mock` | **`9/9 PASS`** (sem credenciais, assinaturas reais) |
| Tier 2 | `pnpm run test:e2e:commerce:sandbox` | Pronto; aguarda credenciais sandbox e túnel HTTPS |
| Limpeza | `pnpm run test:e2e:commerce:cleanup` | Idempotente; recusa recursos `livemode === true` |

> [!CAUTION]
> Rode sempre `node commerce/preflight.mjs` antes de migrar produção e não reporte Tier 2 como concluído sem credenciais reais de sandbox.
