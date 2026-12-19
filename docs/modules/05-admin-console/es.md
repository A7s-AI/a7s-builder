---
slug: admin-console
order: 50
group: core
since: v1.2.0
updated: v1.3.0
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

Prioridad de idioma: `?lang=` → `a7s_admin_locale` → `defaultLocale` → `Accept-Language` → `en`; las búsquedas usan `escapeSqlLike` con `ESCAPE '\'`.

## Techo RBAC y triggers Last-Owner

![Matriz de roles y permisos RBAC en inglés dentro de la barra lateral plegable de A7s Builder](/docs/assets/docs/admin-console/admin-roles-en.webp)

Incluye **38 permisos** (`*`, `admin.redeem.export` y `admin.users.view_as` solo humano). Asignar roles, aprobar o usar View-As rechaza claves de agente y exige `X-Owner-Confirm-Token`. HTTP `409` y 5 triggers de `0009`/`0012` protegen al último propietario activo.

## 10 grupos cifrados (TTL 20 s)

`starter_runtime_config` se fusiona por petición mediante `resolveEffectiveRuntimeEnv` (`general`, `appearance`, `analytics`, `auth`, `payments`, `mail`, `storage_ai`, `support_widget`, `ops_notify`, `custom_kv`). Los secretos protegidos y bindings D1/R2/Queue/DO nunca se sobrescriben.

## Vista de solo lectura (15 min, 4 capas)

Con `admin.users.view_as`, el administrador inspecciona `/account/*` durante **900 segundos** protegido por cookie HMAC y fila D1, vínculo `admin_session_hash`, verificación de permiso en cada petición y bloqueo `403 view_as_read_only` suprimiendo firmas HMAC del widget de soporte.

> [!WARNING]
> `/admin` emite `X-Frame-Options: DENY` y `robots: noindex, nofollow`. Nunca lo incrustes en un `iframe`.
