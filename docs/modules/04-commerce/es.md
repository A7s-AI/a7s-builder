---
slug: commerce
order: 40
group: core
since: v1.0.0
updated: v1.8.0
install: "pnpm create:starter --target ../my-product --add commerce --plan"
verify: "pnpm run test:e2e:commerce:mock"
routes: [/account/billing, /account/credits, /account/redeem, /admin/orders, /admin/subscriptions, /admin/credits, /admin/redeem, /admin/reviews, /api/commerce/webhooks/waffo, /api/commerce/webhooks/dodo, /api/commerce/webhooks/stripe]
env_vars: [COMMERCE_CATALOG, COMMERCE_REDEEM_ENABLED, SIGNUP_BONUS_ENABLED, SIGNUP_BONUS_CREDITS, SIGNUP_BONUS_EXPIRY_DAYS, SIGNUP_BONUS_DAILY_CAP]
commands: [create:starter, upgrade:starter, test:e2e:commerce:mock, test:e2e:commerce:sandbox, test:e2e:commerce:cleanup, deploy:check]
hero_image: /docs/assets/docs/commerce/dispute-tristate-freeze.webp
hero_dark_image: null
diagram: /docs/diagrams/commerce.svg
start_anchor: "#154-commerce-ledger-migrations-00010015-redeem-codes-and-direct-grants"
prev: auth-account
next: admin-console
title: "Comercio, 3 pasarelas y registro de créditos"
nav_label: "Comercio y pagos"
summary: "Waffo Pancake → Dodo Payments → Stripe con 67 tablas, 39 triggers, registro de créditos (por caducidad), congelación reversible por disputa y E2E en dos niveles."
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

- **Primero, qué se vende**: Waffo Pancake y Dodo Payments solo admiten entrega digital. Para productos que se envían o servicios que presta una persona (en persona o en directo por internet), no solicites cuenta en ellos: usa Stripe si tienes una empresa en un país compatible; si no, el sitio solo recibe pedidos o reservas, la señal se cobra fuera de línea y tú la marcas como pagada ([reglas de Waffo](https://docs.waffo.ai/mor/prohibited-products.md), [reglas de Dodo](https://docs.dodopayments.com/miscellaneous/merchant-acceptance.md)).
- **Alipay y WeChat Pay**: **Waffo Pancake** admite Alipay, WeChat Pay y tarjetas principales sin requerir empresa y es apto para AIGC. Alipay y WeChat Pay solo admiten pagos únicos en CNY o USD (sin suscripciones); WeChat Pay aplica un límite por operación según divisa de 3.000 CNY o 420 USD (solo WeChat Pay, no Alipay). **Dodo Payments** admite más de 40 métodos locales (incluido WeChat Pay) para empresas.
- **Tabla de secretos obligatorios**: Consulta la lista completa de claves de pago, webhooks y autenticación en [docs/CONFIGURATION.md](https://github.com/A7s-AI/a7s-builder/blob/main/docs/CONFIGURATION.md#3-runtime-secrets---secrets-file-text-bindings-resource-bindings--custom-extensions).

## Esquema e invariantes

Según `SCHEMA_INVENTORY`, `0001..0015` define **67 tablas, 1 vista (`starter_batch_balance`) y 39 triggers**. Los 20 archivos SQL suman **72 tablas y 39 triggers** (**73 nombres de tabla D1** con `starter_owner_environment`).

- **Nunca uses `db.transaction()` en D1**: las mutaciones se ejecutan mediante llamadas atómicas `db.batch()` protegidas por triggers `BEFORE INSERT/UPDATE/DELETE` y `chunkByD1Params` (`<= 80` parámetros enlazados por consulta).
- **Protección contra suscripciones duplicadas**: los pagos de suscripción paralelos o repetidos sobre un grupo de pago activo devuelven HTTP `409 subscription_already_active`.
- **Protección de códigos de canje**: actívalos con `COMMERCE_REDEEM_ENABLED=true`; canjear sobre una suscripción de pago activa devuelve `409 redeem_paid_subscription_conflict`, y revocar ajusta de forma limpia las ventanas superpuestas.
- **Migraciones `0001..0015` inmutables**: añade nuevas migraciones después de `0015` en lugar de editar archivos SQL publicados.

![Historial de facturación de A7s Builder con paquetes, suscripciones y recibos pagados](/docs/assets/docs/commerce/account-billing-en.webp)

## Congelación reversible por disputa y bono de registro

`dispute.ts` aplica `upstream_at_ms` y el candado `reclaim_applied` (`open` congela, `won` libera, `lost` descuenta una sola vez).

Los créditos siguen disponibles mientras el reembolso esté pendiente o sea parcial, salvo que exista otra restricción. Si una disputa formal llega antes del aviso de pago, los beneficios correspondientes quedan bloqueados al identificar el pago hasta que se resuelva la disputa.

![Ajustes del bono único tras verificar correo con límite diario UTC y lista de dominios](/docs/assets/docs/commerce/signup-bonus-anti-abuse.webp)

env_vars: [COMMERCE_CATALOG, COMMERCE_REDEEM_ENABLED, SIGNUP_BONUS_ENABLED, SIGNUP_BONUS_CREDITS, SIGNUP_BONUS_EXPIRY_DAYS, SIGNUP_BONUS_DAILY_CAP]

## Cómo reembolsar un pedido de cliente

1. Inicia sesión como administrador, abre `/admin/orders` y localiza el pedido pagado por ID, correo del cliente o pasarela.
2. Abre el detalle del pedido para revisar el importe y el lote de créditos, indica el motivo y pulsa «Confirmar reembolso total» (solo reembolsos totales).
3. El servidor envía el reembolso a la pasarela original (Waffo Pancake, Dodo Payments o Stripe) y revierte de forma atómica los créditos no consumidos al recibir el webhook.

## Pruebas E2E en dos niveles

![Informe E2E separando contratos firmados Tier 1 y sandboxes reales Tier 2](/docs/assets/docs/commerce/payment-sandbox-e2e.webp)

| Nivel | Comando | Estado actual |
| --- | --- | --- |
| Tier 1 | `pnpm run test:e2e:commerce:mock` | **`9/9 PASS`** (sin credenciales, firmas reales) |
| Tier 2 | `pnpm run test:e2e:commerce:sandbox` | Listo; a la espera de credenciales sandbox y túnel HTTPS |
| Limpieza | `pnpm run test:e2e:commerce:cleanup` | Idempotente; rechaza recursos `livemode === true` |

> [!CAUTION]
> Solo da por superado el nivel 2 tras una prueba real con credenciales del entorno de pruebas del comercio.


## Cómo vender cursos en video

Instala `--modules commerce` (no instales el módulo de contenedores `video`, que es para generación de video con IA). Guarda los videos originales en un bucket R2 privado (`PAID_FILES`, nunca dentro de `public/`) y reprodúcelos mediante un endpoint `Range` con verificación de compra para evitar enlaces directos. Consulta la receta completa en [START.md Sección 9](https://github.com/A7s-AI/a7s-builder/blob/main/START.md#sell-access-inside-your-own-page-paid-videos-courses-downloads-pay-per-use).

## Actualizar Commerce con tres comandos

1. Abre la raíz del código del sitio con Node 24, Git y pnpm.
2. En `/admin/updates`, ejecuta **Review and apply safe files** (`--apply-safe`) o el [comando directo](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#first-command-for-older-sites). Incluye el plan. Si antes ejecutas `--plan`, son 4 comandos.
3. Copia el comando tras `Next:` con `--migrate --remote-config` para el sitio desplegado o `--local` para una vista previa local detenida.
4. Revisa la base, el origen, el modo y las migraciones pendientes. Sigue las [indicaciones de mantenimiento](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#migrate-and-verify-commerce). Para `0015`, pausa las escrituras afectadas pero mantén activos los webhooks de pago (devuelve `503` en mantenimiento) antes de confirmar con `yes`.
5. Copia el comando con `--verify` tras `Next:` para el mismo destino. Exige `verified: true` y cero pendientes. Despliega por separado.

### Comprobación de solo lectura antes de migrar Commerce

Antes de v1.5.0, el script independiente no consultaba la base. Descarga la [CLI actual](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#commerce-migration-preflight). Para varias vistas previas detenidas, añade `--local-port` y el puerto. Si Media comparte la base, añade `--media`.

```sh
node commerce/preflight.mjs --local-preview
```
