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

Die Sprachauflösung folgt `?lang=` → `a7s_admin_locale`-Cookie → `defaultLocale` der Website → `Accept-Language` → `en`.

## RBAC-Obergrenze & Last-Owner-Schutz

![Englische RBAC-Rollen- und Berechtigungsmatrix in der einklappbaren A7s Builder Seitenleiste](/docs/assets/docs/admin-console/admin-roles-en.webp)

Die integrierte Matrix umfasst **38 Berechtigungscodes** (darunter Wildcard `*`, das sensible `admin.redeem.export` und das rein menschliche `admin.users.view_as`).

- **Nur-Mensch-Durchsetzung**: RBAC-Zuweisungen, Freigabeentscheidungen und View-As-Sitzungen lehnen Agent-Bearer-Keys ab und verlangen bei Schreibvorgängen `X-Owner-Confirm-Token` (fail-closed bei Fehlen).
- **Last-Owner-Invarianten**: Das Entfernen, Deaktivieren oder Herabstufen des letzten aktiven Owners liefert HTTP `409`, durchgesetzt im Service-Code und über SQLite-Trigger aus `0009` und `0012` (5 Trigger für Benutzerstatus, Rollenstatus sowie Löschungen/Updates von Berechtigungen).
- **Gehärtete SQL-Suche**: Die unscharfe Suche maskiert `\`, `%` und `_` über `escapeSqlLike` mit `ESCAPE '\'`.

## 10 verschlüsselte Konfigurationsgruppen (20s TTL)

`/admin/settings` speichert verschlüsselte Nicht-Secret-Overrides in `starter_runtime_config` und führt sie pro Anfrage über `resolveEffectiveRuntimeEnv` zusammen (`20`-Sekunden-TTL im `WeakMap`-Cache, auf dem schreibenden Isolate sofort invalidiert):

| Gruppen-ID | Steuerung |
| --- | --- |
| `general` | `BRAND_NAME`, `SUPPORT_EMAIL`, Standardsprache |
| `appearance` | `THEME_PRESET`, Farbmodus, Standard der Seitenleiste |
| `analytics` | **A7s Analytics** Site-Key & Tracking-Optionen |
| `auth` | Turnstile Site-Key, Alias-Normalisierung, Anmeldebonus |
| `payments` | Anbieter-Schalter & Katalog-Metadaten |
| `mail` | Cloudflare Email (Binding / REST), Resend, SMTP-Relay |
| `storage_ai` | R2 & nicht geschützte KI-Anbieter-Endpunkte |
| `support_widget` | Crisp- / Tawk-Widget-Konfiguration |
| `ops_notify` | Telegram, Feishu, WeCom, Discord, signierter Webhook |
| `custom_kv` | Produkt-Feature-Flags und eigene Einträge |

Geschützte Secrets und Cloudflare-Ressourcen-Bindings (D1, R2, Queue, DO) können niemals überdeckt werden. Beschädigte Chiffretext-Zeilen fallen auf `rawEnv` zurück und erscheinen in `corruptedKeys`, ohne die Website ausfallen zu lassen.

## 15 Min. Nur-Lese-Ansicht (4-Stufen-Sperre)

Berechtigte Inhaber mit `admin.users.view_as` können den `/account/*`-Zustand eines Kunden für **900 Sekunden (15 Minuten)** unter vier unabhängigen Sperren prüfen:

1. **HMAC-Cookie + D1-Zeile**: `starter_admin_view_as_sessions` protokolliert widerrufbare Sitzungen zusammen mit einem HMAC-signierten `HttpOnly`-Cookie.
2. **Aktive Admin-Sitzungsbindung**: Gebunden an `admin_session_hash`; Abmeldung, Sperre oder Herabstufung des Admins beendet View-As sofort.
3. **Echtzeit-Rechteprüfung**: Jede Anfrage prüft `admin.users.view_as` erneut gegen aktive RBAC-Zeilen.
4. **Harte Schreibsperre + Widget-Unterdrückung**: Jede Änderung liefert HTTP `403 view_as_read_only` (einmal pro 30 s als `view_as_write_blocked` protokolliert) und unterdrückt HMAC-Identitätsheader von `CRISP_IDENTITY_SECRET` / `TAWK_API_KEY`.

> [!WARNING]
> `/admin` sendet `X-Frame-Options: DENY` und `robots: noindex, nofollow`. Niemals in ein `iframe` einbetten.
