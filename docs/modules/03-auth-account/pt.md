---
slug: auth-account
order: 30
group: core
since: v1.0.0
updated: v1.3.0
install: "pnpm create:starter --target ../my-product --add commerce --plan"
verify: "pnpm run test:core"
routes: [/sign-in, /sign-up, /forgot-password, /reset-password, /verify-email, /account, /account/profile, /account/security, /account/redeem, /account/support]
env_vars: [EMAIL_ALIAS_NORMALIZATION_ENABLED, TURNSTILE_SECRET_KEY, TURNSTILE_HOSTNAMES, SIGNUP_BONUS_ENABLED]
commands: [create:starter, build, test:core, deploy:check]
hero_image: /docs/assets/docs/auth-account/auth-sign-in-en.webp
hero_dark_image: null
diagram: /docs/diagrams/auth-account.svg
start_anchor: "#155-standalone-auth-routes-account-center-and-dual-source-localized-blogs"
prev: themes-design-md
next: commerce
title: "Autenticação, normalização de e-mail e conta"
nav_label: "Auth e conta"
summary: "Cinco rotas dedicadas com PBKDF2-SHA256, link mágico, Google OAuth, Turnstile, normalização por lista branca e isolamento X-Account-Scope."
hero_alt: "Tela de entrada independente do A7s Builder com link mágico, senha e Google OAuth."
---

O módulo `commerce` traz cinco páginas independentes de autenticação, nove subpáginas de conta mais suporte, normalização de aliases de e-mail e isolamento rígido entre espaços pessoal e de equipe.

## Fluxo de autenticação e isolamento

```mermaid
flowchart LR
  A["5 rotas auth"] --> B["email-normalize"]
  B --> C["Session / OAuth"]
  C --> D["X-Account-Scope"]
  D --> E["/account/* AppShell"]
```

| Rota | Função |
| --- | --- |
| `/sign-in` | Senha, link mágico ou Google OAuth (One Tap opcional) |
| `/sign-up` | Cadastro com pausa de 60 s entre abas e Turnstile |
| `/forgot-password` | Envio de recuperação sem enumeração de contas |
| `/reset-password` | Validação do token e atualização PBKDF2-SHA256 |
| `/verify-email` | Confirmação e bônus único após verificação |

Links legados (`/account#login=...`, `#reset=...`, `#verify-email=...`, `#invite=...`, `#orders`) redirecionam de forma transparente, e `returnTo` bloqueia redirecionamentos abertos.

## Central da conta e espaços isolados

![Página de perfil do A7s Builder com avatar em R2 e seletor de espaço](/docs/assets/docs/auth-account/account-profile-en.webp)

`/account/*` compartilha `AppShell` com **9 páginas centrais** (`/account`, `profile`, `security`, `billing`, `credits`, `team`, `files`, `apikeys`, `redeem`) mais `/account/support`. Toda chamada privada envia `X-Account-Scope` e `X-Account-Session`:

- Trocar de espaço em outra aba devolve `409 scope_changed` para impedir gravações cruzadas.
- Ao mudar de usuário, expirar (`401`) ou sair, `cancelQueries()` roda antes de `removeQueries()`.
- Avatares em R2 respondem com `X-Content-Type-Options: nosniff` e `ETag`/`304`; SVG, HTML e XML forçam `attachment`.

![Página de segurança do A7s Builder com sessões, Google e proteção de exclusão](/docs/assets/docs/auth-account/account-security-en.webp)

### Personalizar a central da conta

Com o Commerce instalado, edite `accountCustomization` em `src/commerce/account-custom.tsx` para adicionar links, ações ou cartões. O plano de atualização adiciona esse arquivo apenas se ele estiver ausente e preserva suas alterações. Atualize `src/commerce/account-custom.types.ts` junto com as rotas da conta.

Use caminhos internos confiáveis como `/account/billing?sku=pro`. A barra lateral preserva os parâmetros de consulta e o idioma atual. Inclua `lang` nos links personalizados da marca e de retorno. O link de retorno fica oculto em telas pequenas. Chame os Hooks do React em um componente retornado pelo callback. Apenas o proprietário do espaço vê `billingNotice`. Filtrar ofertas não altera as permissões.

## Normalização e bônus único após verificação

`src/commerce/email-normalize.ts` gera uma impressão digital HMAC canônica sem alterar `starter_users.login_hash`:

- **Gmail**: `gmail.com` e `googlemail.com` removem pontos e sufixos `+tag`.
- **Lista `+tag`**: `outlook.com`, `hotmail.com`, `live.com`, `icloud.com`, `me.com`, `mac.com`, `fastmail.com`, `proton.me` e `protonmail.com` removem `+tag` preservando pontos.
- **Domínios descartáveis**: bloqueiam apenas **bônus gratuitos**, nunca compras pagas.

> [!NOTE]
> `SIGNUP_BONUS_ENABLED` inicia em `false`. Ativado, libera `20` créditos (`30` dias, limite diário UTC de `200`) na transação de verificação.

## Turnstile e contingência de e-mail

Configure `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` e `TURNSTILE_HOSTNAMES` para ativar Turnstile no cadastro e login.

`sendMailWithFallback` tenta o canal principal duas vezes (200 ms) antes de alternar entre Cloudflare Email, Resend e relay SMTP HTTPS. Se todos falharem, descarta o hash do token e retorna a mesma resposta de um e-mail desconhecido.

![Página de resgate de códigos na conta do A7s Builder](/docs/assets/docs/auth-account/account-redeem-en.webp)

> [!TIP]
> Confira a normalização e o Turnstile em `/admin/settings` (**Authentication & Access**) antes de abrir o cadastro público.
