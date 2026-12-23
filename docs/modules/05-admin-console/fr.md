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

La résolution de langue suit `?lang=` → cookie `a7s_admin_locale` → `defaultLocale` du site → `Accept-Language` → `en`.

## Plafond RBAC et triggers Last-Owner

![Matrice des rôles et permissions RBAC en anglais dans la barre latérale repliable d’A7s Builder](/docs/assets/docs/admin-console/admin-roles-en.webp)

La matrice intégrée fournit **38 codes de permission** (dont le joker `*`, le sensible `admin.redeem.export` et `admin.users.view_as` réservé aux humains).

- **Contrôle strictement humain** : les attributions RBAC, décisions d’approbation et sessions View-As refusent les clés Bearer d’agent et exigent `X-Owner-Confirm-Token` en écriture (refus par défaut si absent).
- **Invariants Last-Owner** : supprimer, désactiver ou rétrograder le dernier propriétaire actif renvoie HTTP `409`, appliqué à la fois côté service et par des triggers SQLite dans `0009` et `0012` (5 triggers protégeant le statut utilisateur, le statut de rôle et les suppressions/mises à jour de permissions).
- **Durcissement de la recherche SQL** : la recherche floue échappe `\`, `%` et `_` via `escapeSqlLike` avec `ESCAPE '\'`.

## 10 groupes chiffrés (TTL 20 s)

`/admin/settings` enregistre les surcharges chiffrées hors secrets dans `starter_runtime_config` et les fusionne par requête via `resolveEffectiveRuntimeEnv` (cache `WeakMap` avec TTL de `20` secondes, invalidé immédiatement sur l’isolate d’écriture) :

| ID de groupe | Paramètres contrôlés |
| --- | --- |
| `general` | `BRAND_NAME`, `SUPPORT_EMAIL`, langue par défaut |
| `appearance` | `THEME_PRESET`, mode de couleur, barre latérale par défaut |
| `analytics` | Clé de site **A7s Analytics** et options de suivi |
| `auth` | Clé de site Turnstile, normalisation des alias, bonus d’inscription |
| `payments` | Activation des passerelles et métadonnées du catalogue |
| `mail` | Cloudflare Email (binding / REST), Resend, relais SMTP |
| `storage_ai` | R2 et points de terminaison IA non protégés |
| `support_widget` | Configuration des widgets Crisp / Tawk |
| `ops_notify` | Telegram, Feishu, WeCom, Discord, webhook signé |
| `custom_kv` | Drapeaux de fonctionnalités produit et entrées personnalisées |

Les secrets protégés et liaisons de ressources Cloudflare (D1, R2, Queue, DO) ne peuvent jamais être masqués. Les lignes chiffrées corrompues reviennent sur `rawEnv` et apparaissent dans `corruptedKeys` sans interrompre le site.

## Vue lecture seule (15 min, 4 verrous)

Les propriétaires autorisés disposant de `admin.users.view_as` peuvent inspecter l’état `/account/*` d’un client pendant **900 secondes (15 minutes)** sous quatre verrous indépendants :

1. **Cookie HMAC + ligne D1** : `starter_admin_view_as_sessions` suit l’état révocable de la session avec un cookie `HttpOnly` signé par HMAC.
2. **Lien avec la session admin active** : attaché à `admin_session_hash` ; la déconnexion, le bannissement ou la rétrogradation de l’administrateur coupe immédiatement View-As.
3. **Vérification des droits en temps réel** : chaque requête revérifie `admin.users.view_as` dans les lignes RBAC actives.
4. **Verrou d’écriture strict + suppression des widgets** : toute mutation renvoie HTTP `403 view_as_read_only` (journalisé une fois par 30 s sous `view_as_write_blocked`) et supprime les en-têtes d’identité HMAC `CRISP_IDENTITY_SECRET` / `TAWK_API_KEY`.

> [!WARNING]
> `/admin` renvoie `X-Frame-Options: DENY` et `robots: noindex, nofollow`. Ne l’intégrez jamais dans une `iframe`.
