---
slug: commerce
order: 40
group: core
since: v1.0.0
updated: v1.5.0
install: "pnpm create:starter --target ../my-product --add commerce --plan"
verify: "pnpm run test:e2e:commerce:mock"
routes: [/account/billing, /account/credits, /account/redeem, /admin/orders, /admin/subscriptions, /admin/credits, /admin/redeem, /admin/reviews, /api/commerce/webhooks/waffo, /api/commerce/webhooks/dodo, /api/commerce/webhooks/stripe]
env_vars: [COMMERCE_CATALOG, COMMERCE_REDEEM_ENABLED, SIGNUP_BONUS_ENABLED, SIGNUP_BONUS_CREDITS, SIGNUP_BONUS_EXPIRY_DAYS, SIGNUP_BONUS_DAILY_CAP]
commands: [create:starter, upgrade:starter, test:e2e:commerce:mock, test:e2e:commerce:sandbox, test:e2e:commerce:cleanup, deploy:check]
hero_image: /docs/assets/docs/commerce/dispute-tristate-freeze.webp
hero_dark_image: null
diagram: /docs/diagrams/commerce.svg
start_anchor: "#154-commerce-ledger-migrations-00010014-redeem-codes-and-direct-grants"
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

Según `SCHEMA_INVENTORY`, `0001..0014` define **63 tablas, 1 vista (`starter_batch_balance`) y 37 triggers**. Los 19 archivos SQL suman **68 tablas y 37 triggers** (**69 nombres de tabla D1** con `starter_owner_environment`).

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
> Solo da por superado el nivel 2 tras una prueba real con credenciales del entorno de pruebas del comercio.

## Comprobación de solo lectura antes de migrar Commerce

El script anterior, al ejecutarse por separado, terminaba con código 0 sin consultar la base de datos. Repite la comprobación antes de esta migración con la versión v1.5.0 o posterior. Sin argumentos muestra la ayuda y devuelve un código distinto de cero. Eso solo identifica la nueva interfaz.

Desde el nuevo repositorio de A7s Builder, ejecuta `pnpm upgrade:starter --target /path/to/project-copy --plan` sobre una copia aislada. Según el plan, prepara allí `commerce/preflight.mjs`, sus dependencias en `scripts/` y `media/`, los directorios de migración pertinentes y el código correspondiente. Conserva las personalizaciones y el SQL histórico. Mantén el servicio y la versión actuales. Ejecuta `pnpm install --frozen-lockfile` en la raíz de la copia del proyecto generado.

Elige un comando en ese directorio. `ORIGIN` es el origen del sitio vinculado. El origen y `--mode` deben coincidir exactamente con `starter_environment`. `test` y `live` son ejemplos independientes de la ubicación. Si solo usas Commerce, ejecuta el comando tal cual. Si Media comparte la base, añade `--media` en cualquiera de las dos variantes. Se excluye el registro independiente de Owner.

**Identifica la base local.** Comprueba en privado `STARTER_COMMERCE_DB_ID`, `STARTER_COMMERCE_ORIGIN` y `STARTER_COMMERCE_MODE` en la configuración original del sitio. La vista previa de Commerce usa por defecto `http://127.0.0.1:5173` (ajusta el puerto) y `test`. El marcador del sitio registra `test` o `live` independientemente del modo de configuración de `cf`. No compartas claves ni archivos de estado de la vista previa. En la vista previa estándar, consulta solo el campo `database` de `.cloudflare/commerce-preview-<port>.json`.

Detén las escrituras locales. En la raíz del proyecto, configura `ORIGIN` y `MODE` con el origen del sitio y el modo de Commerce esperados. Ejecuta este comando en un shell POSIX con Node 24 (`cf` 1.0.0). Examina copias temporales privadas de cada base y de su archivo `-wal` si existe. Si usaste `--persist-to`, sustituye `$PWD/.cloudflare/state` por el directorio indicado.

```sh
node --input-type=module -e '
import { copyFileSync, lstatSync, mkdtempSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { DatabaseSync } from "node:sqlite"
const [origin, mode, state] = process.argv.slice(1)
const dir = resolve(state, "v3/d1/miniflare-D1DatabaseObject")
const scratch = mkdtempSync(join(tmpdir(), "d1-"))
try {
  if (!origin || !["test", "live"].includes(mode)) throw Error()
  const matches = []
  for (const name of readdirSync(dir)) {
    if (!name.endsWith(".sqlite") || name === "metadata.sqlite") continue
    const file = join(dir, name), copy = join(scratch, name)
    if (lstatSync(file + "-journal", { throwIfNoEntry: false })) throw Error()
    for (const suffix of ["", "-wal"]) {
      const info = lstatSync(file + suffix, { throwIfNoEntry: false })
      if (!info && suffix) continue
      if (!info?.isFile()) throw Error()
      copyFileSync(file + suffix, copy + suffix)
    }
    const db = new DatabaseSync(copy, { readOnly: true })
    try {
      if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE type=? AND name=?").get("table", "starter_environment")) continue
      const rows = db.prepare("SELECT origin, mode FROM starter_environment WHERE slot=1").all()
      if (rows.length > 1) throw Error()
      if (rows[0]?.origin === origin && rows[0].mode === mode) matches.push(file)
    } finally { db.close() }
  }
  if (matches.length !== 1) throw Error()
  console.log(matches[0])
} catch {
  console.error("Stop. Check the state directory, database ID, expected origin and mode.")
  process.exitCode = 1
} finally { rmSync(scratch, { recursive: true }) }
' "$ORIGIN" "$MODE" "$PWD/.cloudflare/state"
```

Solo se muestra una ruta si hay una única coincidencia. Asigna esa ruta absoluta a `SQLITE_FILE`. No elijas el primero por defecto ni `metadata.sqlite`. Si falta el marcador, corresponde a otro sitio o hay dudas, detente y verifica el ID de la base y el directorio. Con la base confirmada, corrige solo el argumento incorrecto. `--origin` incluye protocolo y puerto, sin ruta ni barra final. `--mode` debe coincidir con el valor registrado. No cambies el marcador ni inicialices la base.

```sh
node commerce/preflight.mjs --local "$SQLITE_FILE" --origin "$ORIGIN" --mode test
```

**Remota** Asigna a `DB_ID` el UUID de la base D1 y a `PROFILE` el perfil autorizado de Cloudflare.

Sigue el [procedimiento de migración y recuperación](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#migrate-and-verify-commerce). Para sitios compatibles desde v1.3.0 con Commerce migrado hasta `0012`, puedes considerar la actualización en línea en horas de poca actividad. Guarda un punto de recuperación y comprueba el destino. Para cada historial con archivos pendientes, ejecuta una vez el comando correspondiente. El comando aplica todos los archivos pendientes en orden. Ejecuta un solo comando de migración a la vez por base de datos. Vuelve a comprobar el resultado antes de desplegar. Las solicitudes pueden demorarse o fallar. Si la cola se llena, D1 puede devolver `overloaded`. Con historiales anteriores, trabaja en horas de baja actividad y cambia de versión en cuanto termines de verificar. En v1.1.4, el acceso por enlace de correo en el servicio anterior puede fallar brevemente tras migrar.

```sh
node commerce/preflight.mjs --remote "$DB_ID" --profile "$PROFILE" --origin "$ORIGIN" --mode live
```

- Exige código 0 y verifica la base, el origen y el modo del informe. Contrasta los archivos aplicados y pendientes (pending) con `d1_migrations` y, si procede, `starter_media_migrations`. Una comprobación satisfactoria puede dejar SQL pendiente.
- Si falta el informe, hay errores o los datos difieren, detente. Comprueba la ruta, el UUID, el perfil y los permisos de lectura sin inicializar la base. Investiga anomalías de esquema o historial en una copia. Resuelve manualmente números en conflicto, propietarios duplicados o cobros solapados y repite la comprobación.
- Si se detecta Media en la misma base y falta `--media`, el código de salida debe ser distinto de cero. Revisa el comando propuesto y repítelo con `--media`. Si falta una tabla o un disparador, compara `sqlite_schema` y el historial en una copia. Resuelve las colisiones de numeración sin alterar el SQL publicado ni el historial.
- La migración puede completarse tras una interrupción forzada. Espera unos 10 segundos antes de comprobar. Ni el código de salida, ni una lectura antigua, ni el tiempo bastan para reintentar. Confirma que la operación terminó y que no hay otra migración en curso. Contrasta repetidamente el registro contable, los historiales y `sqlite_schema`. Si cambian o hay dudas, espera e investiga. Solo con resultados estables y coherentes, sin cambios parciales y tras superar otra comprobación, reanuda los archivos pendientes (pending) autorizados. No vuelvas a pegar el SQL manualmente.
