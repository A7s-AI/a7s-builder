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
title: "Console admin bilingue, RBAC et lecture seule"
nav_label: "Console admin"
summary: "19 pages /admin groupées EN/ZH, plafond RBAC, triggers Last-Owner, 10 groupes chiffrés (TTL 20 s) et vue lecture seule (15 min)."
hero_alt: "Bannière A7s Builder de vue lecture seule de 15 minutes bloquant les écritures."
---

La console `/admin` regroupe **19 pages** (plus `/admin/users/$id`) derrière le RBAC, les triggers Last-Owner, **10 groupes de réglages chiffrés** et la **vue lecture seule (15 min)**.

## Flux de contrôle

```mermaid
flowchart LR
  A["Session humaine"] --> B["Plafond RBAC"]
  B --> C["Triggers Last-Owner"]
  C --> D["10 groupes (20s TTL)"]
  B --> E["Vue lecture seule 15m"]
```

| Groupe | Routes | Rôle |
| --- | --- | --- |
| Insights (2) | `/admin`, `/admin/analytics` | KPI, entonnoirs, **A7s Analytics** |
| Users (3) | `/admin/users`, `/admin/roles`, `/admin/permissions` | Fiches 360, matrice RBAC |
| Billing (5) | `/admin/orders`, `/admin/subscriptions`, `/admin/credits`, `/admin/redeem`, `/admin/reviews` | Remboursements, crédits, codes, litiges |
| Content (5) | `/admin/posts`, `/admin/categories`, `/admin/waitlist`, `/admin/tickets`, `/admin/media-jobs` | Blog, liste, support, file |
| System (4) | `/admin/agents`, `/admin/audit`, `/admin/settings`, `/admin/updates` | Clés agent, audit, réglages, versions |

Priorité de langue : `?lang=` → `a7s_admin_locale` → `defaultLocale` → `Accept-Language` → `en` ; recherche protégée par `escapeSqlLike` (`ESCAPE '\'`).

## Plafond RBAC et triggers Last-Owner

![Matrice des rôles et permissions RBAC en anglais dans la barre latérale repliable d’A7s Builder](/docs/assets/docs/admin-console/admin-roles-en.webp)

**38 permissions** (dont `*`, `admin.redeem.export` et `admin.users.view_as` réservé aux humains). Les rôles, approbations et View-As refusent les clés d’agent et exigent `X-Owner-Confirm-Token`. HTTP `409` et 5 triggers de `0009`/`0012` protègent le dernier propriétaire actif.

## 10 groupes chiffrés (TTL 20 s)

`starter_runtime_config` est appliqué via `resolveEffectiveRuntimeEnv` (`general`, `appearance`, `analytics`, `auth`, `payments`, `mail`, `storage_ai`, `support_widget`, `ops_notify`, `custom_kv`). Les secrets protégés et liaisons D1/R2/Queue/DO ne sont jamais masqués.

## Vue lecture seule (15 min, 4 verrous)

Avec `admin.users.view_as`, le propriétaire consulte `/account/*` pendant **900 secondes** sous 4 verrous : cookie HMAC + ligne D1, lien `admin_session_hash`, contrôle d’autorisation par requête et blocage `403 view_as_read_only` avec suppression des signatures HMAC de support.

> [!WARNING]
> `/admin` renvoie `X-Frame-Options: DENY` et `robots: noindex, nofollow`. Ne l’intégrez jamais dans une `iframe`.
