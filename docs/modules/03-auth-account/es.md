---
slug: auth-account
order: 30
group: core
since: v1.0.0
updated: v1.5.0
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
title: "Autenticación, normalización de correo y cuenta"
nav_label: "Auth y cuenta"
summary: "Cinco rutas de autenticación independientes con PBKDF2-SHA256, enlace mágico, Google OAuth, Turnstile, normalización por lista blanca y X-Account-Scope."
hero_alt: "Pantalla de inicio de sesión independiente de A7s Builder con enlace mágico, contraseña y Google OAuth."
---

El módulo `commerce` incluye cinco páginas de autenticación dedicadas, nueve subpáginas de cuenta más soporte, normalización de alias de correo y aislamiento estricto entre espacios personal y de equipo.

## Flujo de autenticación y aislamiento

```mermaid
flowchart LR
  A["5 rutas auth"] --> B["email-normalize"]
  B --> C["Session / OAuth"]
  C --> D["X-Account-Scope"]
  D --> E["/account/* AppShell"]
```

| Ruta | Función |
| --- | --- |
| `/sign-in` | Contraseña, enlace mágico o Google OAuth (One Tap opcional) |
| `/sign-up` | Registro con espera de 60 s entre pestañas y Turnstile |
| `/forgot-password` | Envío de restablecimiento sin enumeración de correos |
| `/reset-password` | Validación del token y actualización PBKDF2-SHA256 |
| `/verify-email` | Verificación y bono único tras verificar correo |

Los enlaces antiguos (`/account#login=...`, `#reset=...`, `#verify-email=...`, `#invite=...`, `#orders`) redirigen de forma transparente, y `returnTo` valida el destino para evitar redirecciones abiertas.

## Centro de cuenta y espacios aislados

![Página de perfil de A7s Builder con carga de avatar en R2 y selector de espacio](/docs/assets/docs/auth-account/account-profile-en.webp)

`/account/*` comparte `AppShell` con **9 subpáginas** (`/account`, `profile`, `security`, `billing`, `credits`, `team`, `files`, `apikeys`, `redeem`) más `/account/support`. Cada petición privada envía `X-Account-Scope` y `X-Account-Session`:

- Cambiar de espacio en otra pestaña devuelve `409 scope_changed` para evitar escrituras cruzadas.
- Al cambiar de actor, expirar (`401`) o cerrar sesión se ejecuta `cancelQueries()` antes de `removeQueries()`.
- Los avatares en R2 envían `X-Content-Type-Options: nosniff` y `ETag`/`304`; SVG, HTML y XML fuerzan `attachment`.

![Página de seguridad de A7s Builder con sesiones, Google y protección de borrado](/docs/assets/docs/auth-account/account-security-en.webp)

### Personalizar el centro de cuenta

Con Commerce instalado, edita `accountCustomization` en `src/commerce/account-custom.tsx` para añadir enlaces, acciones o tarjetas. El plan de actualización añade este archivo solo si falta y conserva tus cambios. Actualiza `src/commerce/account-custom.types.ts` junto con las rutas de la cuenta.

Usa rutas internas de confianza como `/account/billing?sku=pro`. La barra lateral conserva los parámetros de consulta y el idioma actual. Añade `lang` a los enlaces personalizados del logotipo y de regreso. El enlace de regreso se oculta en pantallas pequeñas. Llama a los Hooks de React dentro de un componente que devuelva la función de devolución de llamada. Solo el propietario del espacio ve `billingNotice`. Filtrar ofertas no cambia los permisos.

## Normalización y bono único tras verificar correo

`src/commerce/email-normalize.ts` calcula una huella HMAC canónica sin alterar `starter_users.login_hash`:

- **Gmail**: `gmail.com` y `googlemail.com` eliminan puntos y sufijos `+tag`.
- **Lista `+tag`**: `outlook.com`, `hotmail.com`, `live.com`, `icloud.com`, `me.com`, `mac.com`, `fastmail.com`, `proton.me` y `protonmail.com` quitan `+tag` conservando puntos.
- **Dominios temporales**: solo bloquean **bonos gratuitos**, nunca compras de pago.

> [!NOTE]
> `SIGNUP_BONUS_ENABLED` arranca en `false`. Al activarlo, concede `20` créditos (`30` días, tope de `200` diarios UTC) de forma atómica al verificar el correo.

## Turnstile y respaldo de correo

Configura `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` y `TURNSTILE_HOSTNAMES` para activar Turnstile en registro e inicio de sesión.

`sendMailWithFallback` reintenta el canal principal dos veces (200 ms) y conmuta a Cloudflare Email, Resend o relé SMTP HTTPS. Si todos fallan, borra el hash del token y responde igual que con una dirección inexistente.

![Página de canje de códigos dentro del centro de cuenta de A7s Builder](/docs/assets/docs/auth-account/account-redeem-en.webp)

> [!TIP]
> Revisa la normalización y los enlaces de Turnstile en `/admin/settings` (**Authentication & Access**) antes de abrir registros públicos.
