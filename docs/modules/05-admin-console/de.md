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
title: "Zweisprachiges Admin, RBAC & Nur-Lese-Ansicht"
nav_label: "Admin-Konsole"
summary: "19 gruppierte /admin-Seiten mit EN/ZH, RBAC-Obergrenze, Last-Owner-Triggern, 10 verschlüsselten Konfigurationsgruppen (20s TTL) und 15 Min. Nur-Lese-Ansicht."
hero_alt: "A7s Builder Banner der 15 Min. Nur-Lese-Ansicht zum Schutz vor Änderungen bei der Fehleranalyse."
---

Die `/admin`-Konsole bündelt **19 Seiten** (plus `/admin/users/$id`) hinter RBAC, Last-Owner-SQLite-Triggern, **10 verschlüsselten Laufzeitgruppen** und der **15 Min. Nur-Lese-Ansicht**.

## Steuerungsablauf

```mermaid
flowchart LR
  A["Menschliche Sitzung"] --> B["RBAC-Obergrenze"]
  B --> C["Last-Owner-Trigger"]
  C --> D["10 Gruppen (20s TTL)"]
  B --> E["15m Nur-Lese-Ansicht"]
```

| Gruppe | Routen | Inhalt |
| --- | --- | --- |
| Insights (2) | `/admin`, `/admin/analytics` | KPIs, Funnels, **A7s Analytics** |
| Users (3) | `/admin/users`, `/admin/roles`, `/admin/permissions` | Kunden-360, RBAC-Matrix |
| Billing (5) | `/admin/orders`, `/admin/subscriptions`, `/admin/credits`, `/admin/redeem`, `/admin/reviews` | Erstattungen, Ledger, Codes, Disputes |
| Content (5) | `/admin/posts`, `/admin/categories`, `/admin/waitlist`, `/admin/tickets`, `/admin/media-jobs` | Blog, Warteliste, Tickets, Queue |
| System (4) | `/admin/agents`, `/admin/audit`, `/admin/settings`, `/admin/updates` | Agent-Keys, Audit, Settings, Updates |

Sprachpriorität: `?lang=` → `a7s_admin_locale` → `defaultLocale` → `Accept-Language` → `en`; Suche nutzt `escapeSqlLike` mit `ESCAPE '\'`.

## RBAC-Obergrenze & Last-Owner-Schutz

![Englische RBAC-Rollen- und Berechtigungsmatrix in der einklappbaren A7s Builder Seitenleiste](/docs/assets/docs/admin-console/admin-roles-en.webp)

**38 Berechtigungscodes** (inkl. `*`, `admin.redeem.export` und `admin.users.view_as`) steuern den Zugriff. Rollenänderungen, Freigaben und View-As lehnen Agent-Keys ab und fordern `X-Owner-Confirm-Token`. Den letzten aktiven Owner schützen HTTP `409` sowie 5 Trigger aus `0009` und `0012`.

## 10 verschlüsselte Konfigurationsgruppen (20s TTL)

`starter_runtime_config` wird über `resolveEffectiveRuntimeEnv` (20s TTL) eingeblendet (`general`, `appearance`, `analytics`, `auth`, `payments`, `mail`, `storage_ai`, `support_widget`, `ops_notify`, `custom_kv`). Geschützte Secrets und D1/R2/Queue/DO-Bindings lassen sich nie überschreiben.

## 15 Min. Nur-Lese-Ansicht (4-Stufen-Sperre)

Inhaber mit `admin.users.view_as` prüfen `/account/*` für **900 Sekunden** mit vier Sperren: HMAC-Cookie plus D1-Eintrag, Bindung an `admin_session_hash`, Echtzeit-Rechteprüfung sowie HTTP `403 view_as_read_only` inklusive Unterdrückung der Support-Widget-HMACs.

> [!WARNING]
> `/admin` sendet `X-Frame-Options: DENY` und `robots: noindex, nofollow`. Niemals in ein `iframe` einbetten.
