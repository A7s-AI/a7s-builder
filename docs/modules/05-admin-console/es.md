---
slug: admin-console
order: 50
group: core
since: v1.2.0
updated: v1.7.0
install: "pnpm create:starter --target ../my-product --add marketing,commerce --plan"
verify: "pnpm run test:core"
routes: [/admin, /admin/analytics, /admin/users, /admin/roles, /admin/permissions, /admin/orders, /admin/redeem, /admin/settings, /admin/audit, /admin/agents, /admin/updates]
env_vars: [BRAND_NAME, THEME_PRESET, SUPPORT_EMAIL]
commands: [create:starter, build, test:core, deploy:check]
hero_image: /docs/assets/docs/admin-console/view-as-readonly-banner.webp
hero_dark_image: null
diagram: /docs/diagrams/admin-console.svg
start_anchor: "#152-bilingual-admin-console-admin-and-white-label-settings"
prev: commerce
next: agent-mcp
title: "Panel bilingüe, RBAC y vista de solo lectura"
nav_label: "Panel admin"
summary: "19 páginas /admin agrupadas en EN/ZH, techo RBAC, triggers Last-Owner, 10 grupos cifrados (TTL 20 s) y vista de solo lectura (15 min)."
hero_alt: "Banner de vista de solo lectura de 15 minutos en A7s Builder bloqueando cambios al depurar."
---

La consola `/admin` organiza **19 páginas** (más `/admin/users/$id`) con RBAC, triggers Last-Owner, **10 grupos de configuración cifrada** y **vista de solo lectura (15 min)**.

## Flujo de control

```mermaid
flowchart LR
  A["Sesión humana"] --> B["Techo RBAC"]
  B --> C["Triggers Last-Owner"]
  C --> D["10 grupos (20s TTL)"]
  B --> E["Vista lectura 15m"]
```

| Grupo | Rutas | Función |
| --- | --- | --- |
| Insights (2) | `/admin`, `/admin/analytics` | KPIs, embudos, **A7s Analytics** |
| Users (3) | `/admin/users`, `/admin/roles`, `/admin/permissions` | Perfil 360, matriz RBAC |
| Billing (5) | `/admin/orders`, `/admin/subscriptions`, `/admin/credits`, `/admin/redeem`, `/admin/reviews` | Reembolsos, créditos, códigos, disputas |
| Content (5) | `/admin/posts`, `/admin/categories`, `/admin/waitlist`, `/admin/tickets`, `/admin/media-jobs` | Blog, lista, soporte, cola |
| System (4) | `/admin/agents`, `/admin/audit`, `/admin/settings`, `/admin/updates` | Claves agente, auditoría, ajustes, versiones |

La resolución de idioma sigue `?lang=` → cookie `a7s_admin_locale` → `defaultLocale` del sitio → `Accept-Language` → `en`.

## Techo RBAC y triggers Last-Owner

![Matriz de roles y permisos RBAC en inglés dentro de la barra lateral plegable de A7s Builder](/docs/assets/docs/admin-console/admin-roles-en.webp)

La matriz integrada incluye **38 códigos de permiso** (incluidos el comodín `*`, el permiso sensible `admin.redeem.export` y `admin.users.view_as` solo para humanos).

- **Ejecución solo humana**: las asignaciones RBAC, las aprobaciones y las sesiones View-As rechazan claves Bearer de agente y exigen `X-Owner-Confirm-Token` en escrituras (cierre seguro si falta).
- **Invariantes Last-Owner**: eliminar, desactivar o degradar al último propietario activo devuelve HTTP `409`, aplicado tanto en el servicio como en los triggers SQLite de `0009` y `0012` (5 triggers que protegen estado de usuario, estado de rol y borrados/cambios de permisos).
- **Endurecimiento de búsqueda SQL**: la búsqueda difusa escapa `\`, `%` y `_` mediante `escapeSqlLike` con `ESCAPE '\'`.

## 10 grupos cifrados (TTL 20 s)

`/admin/settings` guarda sobrescrituras cifradas sin secretos en `starter_runtime_config` y las fusiona en cada petición mediante `resolveEffectiveRuntimeEnv` (caché `WeakMap` con TTL de `20` segundos, invalidada al instante en el isolate que escribe):

| ID de grupo | Qué controla |
| --- | --- |
| `general` | `BRAND_NAME`, `SUPPORT_EMAIL`, idioma por defecto |
| `appearance` | `THEME_PRESET`, modo de color, estado inicial de la barra lateral |
| `analytics` | Clave de sitio de **A7s Analytics** y opciones de medición |
| `auth` | Clave de sitio de Turnstile, normalización de alias, bono de registro |
| `payments` | Interruptores de pasarela y metadatos del catálogo |
| `mail` | Cloudflare Email (binding / REST), Resend, relé SMTP |
| `storage_ai` | R2 y endpoints de proveedores de IA no protegidos |
| `support_widget` | Configuración de widgets Crisp / Tawk |
| `ops_notify` | Telegram, Feishu, WeCom, Discord, webhook firmado |
| `custom_kv` | Banderas de funciones del producto y entradas personalizadas |

Los secretos protegidos y los bindings de recursos de Cloudflare (D1, R2, Queue, DO) nunca pueden quedar ocultos. Las filas cifradas dañadas vuelven a `rawEnv` y aparecen en `corruptedKeys` sin tumbar el sitio.

## Vista de solo lectura (15 min, 4 capas)

Los propietarios autorizados con `admin.users.view_as` pueden inspeccionar el estado `/account/*` de un cliente durante **900 segundos (15 minutos)** con cuatro bloqueos independientes:

1. **Cookie HMAC + fila D1**: `starter_admin_view_as_sessions` registra el estado revocable de la sesión junto a una cookie `HttpOnly` firmada con HMAC.
2. **Vínculo con la sesión admin activa**: ligado a `admin_session_hash`; cerrar sesión, bloquear o degradar al administrador cancela View-As de inmediato.
3. **Comprobación de permisos en tiempo real**: cada petición vuelve a verificar `admin.users.view_as` frente a las filas RBAC activas.
4. **Bloqueo estricto de escritura + supresión de widgets**: cualquier mutación devuelve HTTP `403 view_as_read_only` (registrado una vez cada 30 s como `view_as_write_blocked`) y suprime las cabeceras de identidad HMAC `CRISP_IDENTITY_SECRET` / `TAWK_API_KEY`.

> [!WARNING]
> `/admin` emite `X-Frame-Options: DENY` y `robots: noindex, nofollow`. Nunca lo incrustes en un `iframe`.
