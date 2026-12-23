---
slug: analytics-ops
order: 100
group: ops
since: v1.0.0
updated: v1.4.2
install: "pnpm create:starter --target ../my-product --add a7s --plan"
verify: "pnpm run deploy:check --profile default"
routes: [/analytics-preview, /admin/analytics, /api/version]
env_vars: [A7S_SITE_KEY, A7S_STATS_API_KEY, A7S_SECRET_KEY]
commands: [growth, db:pull-local, deploy:check, deploy, budget:check]
hero_image: /docs/assets/docs/analytics-ops/admin-analytics-populated.webp
hero_dark_image: null
diagram: /docs/diagrams/analytics-ops.svg
start_anchor: "#13-deep-a7sai-growth-engine-revenue-attribution-official-mcp-and-automated-cmo"
prev: sandbox
next: null
title: "A7s Analytics, pull local D1 anonimizado e operações"
nav_label: "Analytics e Ops"
summary: "Analise o comportamento com A7s Analytics (a7s_visitor_id, pnpm growth), pull local D1 anonimizado, Cloudflare Email e cf deploy."
hero_alt: "Painel /admin/analytics do A7s Builder com visitantes, crawlers IA e tendência de 7 dias."
---

**Analise o comportamento com A7s Analytics** (`a7s.ai`), use o **pull local D1 anonimizado** (`db:pull-local`) e publique somente via **`cf` CLI** (`cf@1.0.0`).

## Fluxo de atribuição e operação

```mermaid
flowchart LR
  A["a7s_visitor_id"] --> B["A7s Analytics (a7s.ai)"]
  B --> C["pnpm growth cmo"]
  D["D1 remoto"] --> E["db:pull-local (30 Tier-0 vazias)"]
  E --> F["Validação local"]
  F --> G["cf deploy (cf@1.0.0)"]
```

| Fluxo | Comando | Contrato de segurança |
| --- | --- | --- |
| Auditoria | `pnpm growth site --target ../my-product` | Reconhece os 4 scripts oficiais `a7s.ai` |
| Resumo CMO | `pnpm growth cmo --config /private/cmo.json` | Apenas `A7S_STATS_API_KEY` de leitura (nunca `a7s_sk_*`) |
| PR rascunho | `pnpm growth draft --config /private/cmo.json` | Ignorado sem `"draft": "authorized"` |
| Pull D1 | `pnpm run db:pull-local` | 30 tabelas Tier-0 vazias; sem `--no-redact` |
| Orçamento | `pnpm run budget:check` | Valida gzip do Worker e JS inicial |
| Deploy | `pnpm run deploy --profile default` | Apenas `cf@1.0.0` (`cloudflare.config.ts`) |

## Atribuição de receita sem código (`a7s_visitor_id`)

Antes de `POST /api/commerce/checkout`, o navegador lê `window.a7s?.('visitor')` de forma síncrona dentro de um `try/catch`. O servidor valida estritamente contra `/^[a-f0-9]{32}$/` (descartando silenciosamente valores inválidos ou PII) e encaminha `a7s_visitor_id` nos metadados de **Waffo Pancake**, **Dodo Payments** e **Stripe** sem alterações de esquema.

*(Observação: `analytics.cookieless` começa em `true`, portanto `window.a7s('visitor')` retorna `undefined` até que o consentimento do proprietário desative o modo sem cookies.)*

## Pull local D1 anonimizado (`db:pull-local`)

![Fluxo anonimizado db:pull-local com tabelas Tier-0 vazias](/docs/assets/docs/analytics-ops/db-pull-local-shadow.webp)

`scripts/db-pull-local.mjs` baixa a base D1 remota via `cf d1 raw` + paginação por chave com `quote(col)` para um shard de staging `0o700`:

- Mantém completamente vazias **30 tabelas Tier-0** de credenciais, segredos, sessões, auditoria e View-As (sem violações de chave estrangeira).
- Pseudonimiza de forma consistente `payment_ref`, `subscription_ref`, `dispute_ref` e `redeem_codes`, e remapeia `starter_environment` para `test`.
- Recusa flags de contorno (`--no-redact`, `--skip-redact`, `--allow-raw-pii`).
- Executa `integrity_check`, `foreign_key_check` e verificação pós-anonimização antes de trocar atomicamente apenas o shard alvo via `swap-journal.json`.

## Cloudflare Email e `cf deploy`

O padrão usa o binding nativo `COMMERCE_EMAIL`, com `cloudflare_rest` opcional (`Email Sending: Edit`). Confira o perfil único com `pnpm exec cf auth whoami --profile default --json`, rode `pnpm run deploy:check --profile default` e verifique `GET /api/version` após o deploy aprovado.

> [!TIP]
> O **A7s Analytics** inclui até 5 sites e 100.000 visualizações humanas/mês grátis sem descontar crawlers de IA.
