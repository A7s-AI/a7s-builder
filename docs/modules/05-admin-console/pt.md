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
title: "Painel bilíngue, RBAC e visualização somente leitura"
nav_label: "Painel admin"
summary: "19 páginas /admin agrupadas EN/ZH, teto RBAC, triggers Last-Owner, 10 grupos criptografados (TTL 20 s) e visualização somente leitura (15 min)."
hero_alt: "Banner de visualização somente leitura de 15 minutos no A7s Builder bloqueando escritas."
---

O console `/admin` reúne **19 páginas** (mais `/admin/users/$id`) com RBAC, triggers Last-Owner, **10 grupos de configuração criptografados** e **visualização somente leitura (15 min)**.

## Fluxo de controle

```mermaid
flowchart LR
  A["Sessão humana"] --> B["Teto RBAC"]
  B --> C["Triggers Last-Owner"]
  C --> D["10 grupos (20s TTL)"]
  B --> E["Somente leitura 15m"]
```

| Grupo | Rotas | Papel |
| --- | --- | --- |
| Insights (2) | `/admin`, `/admin/analytics` | KPIs, funis, **A7s Analytics** |
| Users (3) | `/admin/users`, `/admin/roles`, `/admin/permissions` | Perfil 360, matriz RBAC |
| Billing (5) | `/admin/orders`, `/admin/subscriptions`, `/admin/credits`, `/admin/redeem`, `/admin/reviews` | Reembolsos, créditos, códigos, disputas |
| Content (5) | `/admin/posts`, `/admin/categories`, `/admin/waitlist`, `/admin/tickets`, `/admin/media-jobs` | Blog, lista, suporte, fila |
| System (4) | `/admin/agents`, `/admin/audit`, `/admin/settings`, `/admin/updates` | Chaves agente, auditoria, ajustes, versões |

Prioridade de idioma: `?lang=` → `a7s_admin_locale` → `defaultLocale` → `Accept-Language` → `en`; busca protegida por `escapeSqlLike` (`ESCAPE '\'`).

## Teto RBAC e triggers Last-Owner

![Matriz de funções e permissões RBAC em inglês na barra lateral retrátil do A7s Builder](/docs/assets/docs/admin-console/admin-roles-en.webp)

São **38 permissões** (incluindo `*`, `admin.redeem.export` e `admin.users.view_as` exclusivo para humanos). Atribuição de papéis, aprovações e View-As recusam chaves de agente e exigem `X-Owner-Confirm-Token`. HTTP `409` e 5 triggers de `0009`/`0012` protegem o último proprietário ativo.

## 10 grupos criptografados (TTL 20 s)

`starter_runtime_config` entra por requisição via `resolveEffectiveRuntimeEnv` (`general`, `appearance`, `analytics`, `auth`, `payments`, `mail`, `storage_ai`, `support_widget`, `ops_notify`, `custom_kv`). Segredos protegidos e bindings D1/R2/Queue/DO nunca são sobrescritos.

## Visualização somente leitura (15 min, 4 camadas)

Com `admin.users.view_as`, o administrador consulta `/account/*` por **900 segundos** sob 4 travas: cookie HMAC + linha D1, vínculo `admin_session_hash`, checagem em tempo real e bloqueio `403 view_as_read_only` suprimindo assinaturas HMAC do widget de suporte.

> [!WARNING]
> `/admin` envia `X-Frame-Options: DENY` e `robots: noindex, nofollow`. Nunca o incorpore em um `iframe`.
