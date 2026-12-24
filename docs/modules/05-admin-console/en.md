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
title: "Bilingual Admin Console, RBAC & Read-Only View-As"
nav_label: "Admin Console"
summary: "Nineteen grouped /admin pages with EN/ZH localization, RBAC ceiling, Last-Owner triggers, 10-group encrypted runtime settings, and 15-minute read-only View-As."
hero_alt: "A7s Builder 15-minute read-only View-As banner protecting customer account inspection."
---

The bilingual `/admin` console groups **19 sidebar pages** (plus `/admin/users/$id`) behind role-based access control, Last-Owner SQLite triggers, **10 encrypted runtime settings groups**, and a **15-minute read-only View-As** troubleshooting mode.

## Security & Control Flow

```mermaid
flowchart LR
  A["Human session"] --> B["RBAC ceiling"]
  B --> C["Last-Owner triggers"]
  C --> D["10-group settings (20s TTL)"]
  B --> E["15m View-As (403 write lock)"]
```

| Group | Routes | Focus |
| --- | --- | --- |
| Insights (2) | `/admin`, `/admin/analytics` | KPIs, funnels, and **A7s Analytics** status |
| Users (3) | `/admin/users`, `/admin/roles`, `/admin/permissions` | 360 directory, RBAC matrix, capability codes |
| Billing (5) | `/admin/orders`, `/admin/subscriptions`, `/admin/credits`, `/admin/redeem`, `/admin/reviews` | Refunds, ledger, redeem codes, disputes |
| Content (5) | `/admin/posts`, `/admin/categories`, `/admin/waitlist`, `/admin/tickets`, `/admin/media-jobs` | Dual-source blog, leads, support, render queue |
| System (4) | `/admin/agents`, `/admin/audit`, `/admin/settings`, `/admin/updates` | Agent keys, immutable audit, config, releases |

Locale resolution follows `?lang=` → `a7s_admin_locale` cookie → site `defaultLocale` → `Accept-Language` → `en`.

## RBAC Ceiling & Last-Owner Triggers

![A7s Builder English RBAC role and permission matrix inside the collapsible admin sidebar](/docs/assets/docs/admin-console/admin-roles-en.webp)

The built-in matrix ships **38 permission codes** (including wildcard `*`, sensitive `admin.redeem.export`, and human-only `admin.users.view_as`).

- **Human-only enforcement**: RBAC assignments, approval decisions, and View-As sessions reject Agent Bearer keys and require `X-Owner-Confirm-Token` on writes (fail-closed if omitted).
- **Last-Owner invariants**: Removing, disabling, or demoting the last active owner returns HTTP `409`, enforced in both service code and SQLite triggers across `0009` and `0012` (5 triggers guarding user status, role status, and permission deletes/updates).
- **SQL search hardening**: Fuzzy search escapes `\`, `%`, and `_` via `escapeSqlLike` with `ESCAPE '\'`.

## Ten-Group Encrypted Runtime Config (`20s` TTL)

`/admin/settings` stores encrypted non-secret overrides in `starter_runtime_config` and merges them per request via `resolveEffectiveRuntimeEnv` (`20`-second TTL `WeakMap` cache, invalidated immediately on the writing isolate):

| Group ID | Controls |
| --- | --- |
| `general` | `BRAND_NAME`, `SUPPORT_EMAIL`, default locale |
| `appearance` | `THEME_PRESET`, color mode, sidebar default |
| `analytics` | **A7s Analytics** site key & tracking options |
| `auth` | Turnstile site key, alias normalization, signup bonus |
| `payments` | Provider switches & catalog metadata |
| `mail` | Cloudflare Email (binding / REST), Resend, SMTP relay |
| `storage_ai` | R2 & non-protected AI provider endpoints |
| `support_widget` | Crisp / Tawk widget configuration |
| `ops_notify` | Telegram, Feishu, WeCom, Discord, signed webhook |
| `custom_kv` | Product feature flags and custom entries |

Protected secrets and Cloudflare resource bindings (D1, R2, Queue, DO) can never be shadowed. Corrupted ciphertext rows fall back to `rawEnv` and surface in `corruptedKeys` without taking the site down.

## Read-Only View-As (15 Min, 4-Layer Lock)

Authorized owners with `admin.users.view_as` can inspect a customer's `/account/*` state for **900 seconds (15 minutes)** with four independent locks:

1. **HMAC cookie + D1 row**: `starter_admin_view_as_sessions` tracks revocable session state with an HMAC-signed `HttpOnly` cookie.
2. **Live admin session link**: Bound to `admin_session_hash`; admin logout, ban, or demotion kills View-As immediately.
3. **Real-time capability check**: Every request re-verifies `admin.users.view_as` against active RBAC rows.
4. **Hard write lock + widget suppression**: Any mutation returns HTTP `403 view_as_read_only` (logged once per 30 s as `view_as_write_blocked`) and suppresses `CRISP_IDENTITY_SECRET` / `TAWK_API_KEY` HMAC identity headers.

> [!WARNING]
> `/admin` sets `X-Frame-Options: DENY` and emits `robots: noindex, nofollow`. Never embed `/admin` inside an iframe.
