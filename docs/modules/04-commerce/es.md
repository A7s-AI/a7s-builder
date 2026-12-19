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
title: "Comercio, 3 pasarelas y registro de créditos"
nav_label: "Comercio y pagos"
summary: "Waffo Pancake → Dodo Payments → Stripe con 63 tablas, 37 triggers, registro de créditos (por caducidad), congelación reversible por disputa y E2E en dos niveles."
hero_alt: "Ciclo de congelación reversible por disputa en A7s Builder para open, won y lost."
---

El módulo `commerce` integra **Waffo Pancake → Dodo Payments → Stripe** junto a un **registro de créditos (por caducidad)** sobre Cloudflare D1.

## Flujo de pagos y disputas

```mermaid
flowchart LR
  A["Waffo / Dodo / Stripe"] --> B["Verificación de firma"]
  B --> C["db.batch()"]
  C --> D["open/won/lost"]
  D --> E["Créditos y recibos"]
```

![Configuración de pagos anonimizada con Waffo Pancake, Dodo Payments y Stripe](/docs/assets/docs/commerce/admin-settings-payments-sanitized.webp)

| Orden | Pasarela | Mejor opción | Webhook |
| --- | --- | --- | --- |
| 1 (defecto) | **Waffo Pancake** *(patrocinador)* | Sin empresa · Apto AIGC | RSA-SHA256 (`/api/commerce/webhooks/waffo`) |
| 2 | **Dodo Payments** *(patrocinador)* | Pagos empresa · bajas tasas (`3.8% + $0.40`) | Standard Webhooks (`/api/commerce/webhooks/dodo`) |
| 3 | **Stripe** *(integrado)* | Cuentas existentes | HMAC (`/api/commerce/webhooks/stripe`) |

## Esquema e invariantes

Según `SCHEMA_INVENTORY`, `0001..0012` define **63 tablas, 1 vista (`starter_batch_balance`) y 37 triggers**. Los 16 archivos SQL suman **68 tablas y 37 triggers** (**69 nombres de tabla D1** con `starter_owner_environment`).

- Sin `db.transaction()` en D1: todas las operaciones usan `db.batch()`, triggers y `chunkByD1Params` (`<= 80` parámetros).
- Las suscripciones duplicadas se rechazan con `409 subscription_already_active`.
- Los códigos de canje (`COMMERCE_REDEEM_ENABLED=true`) devuelven `409 redeem_paid_subscription_conflict` si ya hay suscripción activa.

![Historial de facturación de A7s Builder con paquetes, suscripciones y recibos pagados](/docs/assets/docs/commerce/account-billing-en.webp)

## Congelación reversible por disputa y bono de registro

`dispute.ts` aplica `upstream_at_ms` y el candado `reclaim_applied` (`open` congela, `won` libera, `lost` descuenta una sola vez).

![Ajustes del bono único tras verificar correo con límite diario UTC y lista de dominios](/docs/assets/docs/commerce/signup-bonus-anti-abuse.webp)

`SIGNUP_BONUS_ENABLED` inicia en `false`. Al activarlo, concede `20` créditos (`30` días, máximo `200`/día UTC) y los dominios temporales solo bloquean el bono gratuito.

## Pruebas E2E en dos niveles

![Informe E2E separando contratos firmados Tier 1 y sandboxes reales Tier 2](/docs/assets/docs/commerce/payment-sandbox-e2e.webp)

| Nivel | Comando | Estado actual |
| --- | --- | --- |
| Tier 1 | `pnpm run test:e2e:commerce:mock` | **`9/9 PASS`** (sin credenciales, firmas reales) |
| Tier 2 | `pnpm run test:e2e:commerce:sandbox` | Listo; a la espera de credenciales sandbox y túnel HTTPS |
| Limpieza | `pnpm run test:e2e:commerce:cleanup` | Idempotente; rechaza recursos `livemode === true` |

> [!CAUTION]
> Ejecuta siempre `node commerce/preflight.mjs` antes de migrar producción y no reportes Tier 2 como ejecutado sin credenciales reales de sandbox.
