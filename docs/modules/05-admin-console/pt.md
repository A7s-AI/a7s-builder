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

A resolução de idioma segue `?lang=` → cookie `a7s_admin_locale` → `defaultLocale` do site → `Accept-Language` → `en`.

## Teto RBAC e triggers Last-Owner

![Matriz de funções e permissões RBAC em inglês na barra lateral retrátil do A7s Builder](/docs/assets/docs/admin-console/admin-roles-en.webp)

A matriz nativa traz **38 códigos de permissão** (incluindo o curinga `*`, a permissão sensível `admin.redeem.export` e `admin.users.view_as` exclusivo para humanos).

- **Aplicação exclusiva para humanos**: atribuições RBAC, decisões de aprovação e sessões View-As recusam chaves Bearer de agente e exigem `X-Owner-Confirm-Token` nas escritas (bloqueio seguro quando ausente).
- **Invariantes Last-Owner**: remover, desativar ou rebaixar o último proprietário ativo retorna HTTP `409`, imposto tanto no código de serviço quanto nos triggers SQLite de `0009` e `0012` (5 triggers protegendo status do usuário, status do papel e exclusões/atualizações de permissões).
- **Proteção na busca SQL**: a busca aproximada escapa `\`, `%` e `_` via `escapeSqlLike` com `ESCAPE '\'`.

## 10 grupos criptografados (TTL 20 s)

`/admin/settings` grava sobrescritas criptografadas que não são segredos em `starter_runtime_config` e as mescla por requisição via `resolveEffectiveRuntimeEnv` (cache `WeakMap` com TTL de `20` segundos, invalidado imediatamente no isolate que escreveu):

| ID do grupo | O que controla |
| --- | --- |
| `general` | `BRAND_NAME`, `SUPPORT_EMAIL`, idioma padrão |
| `appearance` | `THEME_PRESET`, modo de cor, estado padrão da barra lateral |
| `analytics` | Chave de site do **A7s Analytics** e opções de coleta |
| `auth` | Chave de site Turnstile, normalização de alias, bônus de cadastro |
| `payments` | Ativação de provedores e metadados de catálogo |
| `mail` | Cloudflare Email (binding / REST), Resend, relay SMTP |
| `storage_ai` | R2 e endpoints de provedores de IA não protegidos |
| `support_widget` | Configuração de widgets Crisp / Tawk |
| `ops_notify` | Telegram, Feishu, WeCom, Discord, webhook assinado |
| `custom_kv` | Feature flags do produto e entradas personalizadas |

Segredos protegidos e bindings de recursos Cloudflare (D1, R2, Queue, DO) nunca podem ser sobrescritos. Linhas cifradas corrompidas fazem fallback para `rawEnv` e aparecem em `corruptedKeys` sem derrubar o site.

## Visualização somente leitura (15 min, 4 camadas)

Proprietários autorizados com `admin.users.view_as` podem inspecionar o estado `/account/*` de um cliente por **900 segundos (15 minutos)** sob quatro travas independentes:

1. **Cookie HMAC + linha D1**: `starter_admin_view_as_sessions` rastreia o estado revogável da sessão com um cookie `HttpOnly` assinado por HMAC.
2. **Vínculo com a sessão admin ativa**: associado a `admin_session_hash`; logout, banimento ou rebaixamento do administrador encerra o View-As na hora.
3. **Checagem de permissão em tempo real**: cada requisição revalida `admin.users.view_as` nas linhas RBAC ativas.
4. **Trava rígida de escrita + supressão de widgets**: qualquer mutação retorna HTTP `403 view_as_read_only` (registrado uma vez a cada 30 s como `view_as_write_blocked`) e suprime cabeçalhos de identidade HMAC de `CRISP_IDENTITY_SECRET` / `TAWK_API_KEY`.

> [!WARNING]
> `/admin` envia `X-Frame-Options: DENY` e `robots: noindex, nofollow`. Nunca o incorpore em um `iframe`.
