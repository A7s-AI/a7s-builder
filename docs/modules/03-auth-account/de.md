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
title: "Authentifizierung, E-Mail-Normalisierung & Konto"
nav_label: "Auth & Konto"
summary: "Fünf eigenständige Auth-Routen mit PBKDF2-SHA256, Magic Links, Google OAuth, Turnstile, Allowlist-Normalisierung und X-Account-Scope-Isolation."
hero_alt: "Eigenständige A7s Builder Anmeldeseite mit Magic Link, Passwort und Google OAuth."
---

Das Modul `commerce` bringt fünf dedizierte Auth-Seiten, neun Kontobereiche plus Ticket-Center, eine Allowlist-E-Mail-Normalisierung und strikte Trennung zwischen Privat- und Team-Konten mit.

## Auth- & Isolationsablauf

```mermaid
flowchart LR
  A["5 Auth-Routen"] --> B["email-normalize"]
  B --> C["Session / OAuth"]
  C --> D["X-Account-Scope"]
  D --> E["/account/* AppShell"]
```

| Route | Zweck |
| --- | --- |
| `/sign-in` | Passwort, Magic Link oder Google OAuth (optional One Tap) |
| `/sign-up` | Registrierung mit 60s-Cooldown und Turnstile |
| `/forgot-password` | Passwort-Reset ohne E-Mail-Enumeration |
| `/reset-password` | Token-Prüfung und PBKDF2-SHA256-Update |
| `/verify-email` | Bestätigung und optionaler verifizierter Anmeldebonus |

Alte Hash-Links (`/account#login=...`, `#reset=...`, `#verify-email=...`, `#invite=...`, `#orders`) leiten transparent auf diese Routen weiter; `returnTo` blockiert offene Weiterleitungen.

## Kontocenter & Bereichsisolation

![A7s Builder Profilseite mit R2-Avatar-Upload und Workspace-Umschalter](/docs/assets/docs/auth-account/account-profile-en.webp)

`/account/*` nutzt ein gemeinsames `AppShell` mit **9 Kernseiten** (`/account`, `profile`, `security`, `billing`, `credits`, `team`, `files`, `apikeys`, `redeem`) sowie `/account/support`. Jede Anfrage sendet `X-Account-Scope` und `X-Account-Session`:

- Ein Workspace-Wechsel in einem anderen Tab führt zu `409 scope_changed`, statt das falsche Konto zu ändern.
- Bei Identitätswechsel, `401` oder Logout werden Abfragen per `cancelQueries()` gestoppt und per `removeQueries()` geleert.
- Avatare kommen mit `X-Content-Type-Options: nosniff` und `ETag`/`304` aus R2; SVG/HTML/XML erzwingen `attachment`.

![A7s Builder Sicherheitsseite mit Sitzungsablauf, Google-Verknüpfung und Löschschutz](/docs/assets/docs/auth-account/account-security-en.webp)

### Kontocenter anpassen

Mit Commerce kannst du in `src/commerce/account-custom.tsx` über `accountCustomization` Links, Aktionen oder Karten hinzufügen. Der Upgradeplan ergänzt die Datei nur, wenn sie fehlt, und behält deine Änderungen bei. Aktualisiere `src/commerce/account-custom.types.ts` zusammen mit den Kontorouten.

Verwende vertrauenswürdige interne Pfade wie `/account/billing?sku=pro`. Die Seitenleiste behält Abfrageparameter und Sprache bei. Ergänze `lang` bei eigenen Logo- und Zurück-Links selbst. Auf kleinen Bildschirmen ist der Zurück-Link ausgeblendet. Rufe React Hooks in einer vom Callback zurückgegebenen Komponente auf. Nur Inhaber des Arbeitsbereichs sehen `billingNotice`. Angebotsfilter ändern keine Berechtigungen.

## E-Mail-Normalisierung & verifizierter Anmeldebonus

`src/commerce/email-normalize.ts` bildet einen kanonischen HMAC-Fingerabdruck, ohne bestehende `starter_users.login_hash`-Werte zu verändern:

- **Gmail-Normalisierung**: `gmail.com` und `googlemail.com` entfernen Punkte und `+tag`-Suffixe.
- **Plus-Tag-Normalisierung**: `outlook.com`, `hotmail.com`, `live.com`, `icloud.com`, `me.com`, `mac.com`, `fastmail.com`, `proton.me` und `protonmail.com` entfernen nur `+tag`.
- **Wegwerf-Domains**: Unterdrücken ausschließlich **kostenlose Startguthaben** und blockieren niemals bezahlte Bestellungen.

> [!NOTE]
> `SIGNUP_BONUS_ENABLED` ist standardmäßig `false`. Aktiviert schreibt die Verifizierung einmalig `20` Credits (`30` Tage gültig, maximal `200` pro UTC-Tag) atomar gut.

## Turnstile & Mail-Failover

Setze `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` und `TURNSTILE_HOSTNAMES`, um Anmeldung und Registrierung mit Turnstile abzusichern.

`sendMailWithFallback` wiederholt den primären Kanal zweimal (200 ms Pause) und schwenkt dann auf Cloudflare Email, Resend oder HTTPS-SMTP-Relay um. Scheitern alle Kanäle, wird der Token-Hash gelöscht und exakt die gleiche Erfolgsantwort wie bei unbekannten Adressen zurückgegeben.

![A7s Builder Einlösecode-Seite im Kontocenter](/docs/assets/docs/auth-account/account-redeem-en.webp)

> [!TIP]
> Prüfe Normalisierung und Turnstile vor dem Start unter `/admin/settings` im Abschnitt **Authentication & Access**.
