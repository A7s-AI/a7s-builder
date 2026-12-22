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
title: "Authentification, normalisation e-mail et compte"
nav_label: "Auth & compte"
summary: "Cinq routes d’authentification dédiées avec PBKDF2-SHA256, lien magique, Google OAuth, Turnstile, normalisation par liste blanche et X-Account-Scope."
hero_alt: "Page de connexion dédiée A7s Builder avec lien magique, mot de passe et Google OAuth."
---

Le module `commerce` fournit cinq pages d’authentification autonomes, neuf sous-pages de compte plus le support, la normalisation des alias e-mail et l’isolation stricte personnel/équipe.

## Parcours d’authentification et d’isolation

```mermaid
flowchart LR
  A["5 routes auth"] --> B["email-normalize"]
  B --> C["Session / OAuth"]
  C --> D["X-Account-Scope"]
  D --> E["/account/* AppShell"]
```

| Route | Rôle |
| --- | --- |
| `/sign-in` | Mot de passe, lien magique ou Google OAuth (One Tap optionnel) |
| `/sign-up` | Inscription avec délai inter-onglets de 60 s et Turnstile |
| `/forgot-password` | Envoi de réinitialisation sans énumération d’adresses |
| `/reset-password` | Contrôle du jeton et mise à jour PBKDF2-SHA256 |
| `/verify-email` | Vérification et bonus unique après vérification |

Les anciens liens à ancre (`/account#login=...`, `#reset=...`, `#verify-email=...`, `#invite=...`, `#orders`) redirigent automatiquement et `returnTo` bloque toute redirection ouverte.

## Espace compte et isolation

![Page de profil A7s Builder avec téléversement d’avatar R2 et sélecteur d’espace](/docs/assets/docs/auth-account/account-profile-en.webp)

`/account/*` partage `AppShell` avec **9 pages clés** (`/account`, `profile`, `security`, `billing`, `credits`, `team`, `files`, `apikeys`, `redeem`) et `/account/support`. Chaque appel privé transmet `X-Account-Scope` et `X-Account-Session` :

- Changer d’espace dans un autre onglet renvoie `409 scope_changed`.
- Lors d’un changement d’acteur, d’un `401` ou d’une déconnexion, `cancelQueries()` précède `removeQueries()`.
- Les avatars R2 incluent `X-Content-Type-Options: nosniff` et `ETag`/`304` ; SVG, HTML et XML forcent `attachment`.

![Page de sécurité A7s Builder affichant les sessions, Google et la protection de suppression](/docs/assets/docs/auth-account/account-security-en.webp)

### Personnaliser l’espace compte

Avec Commerce, modifiez `accountCustomization` dans `src/commerce/account-custom.tsx` pour ajouter des liens, des actions ou des cartes. Le plan de mise à niveau ajoute ce fichier uniquement s’il manque et conserve vos modifications. Mettez à jour `src/commerce/account-custom.types.ts` et les routes du compte ensemble.

Utilisez des chemins internes fiables comme `/account/billing?sku=pro`. La barre latérale conserve les paramètres de requête et la langue active. Ajoutez vous-même `lang` aux liens personnalisés du logo et de retour. Le lien de retour est masqué sur les petits écrans. Appelez les Hooks React dans un composant renvoyé par la fonction de rappel. Seul le propriétaire de l’espace voit `billingNotice`. Filtrer les offres ne modifie pas les autorisations.

## Normalisation e-mail et bonus unique après vérification

`src/commerce/email-normalize.ts` calcule une empreinte HMAC canonique sans modifier `starter_users.login_hash` :

- **Gmail** : `gmail.com` et `googlemail.com` retirent les points et suffixes `+tag`.
- **Liste `+tag`** : `outlook.com`, `hotmail.com`, `live.com`, `icloud.com`, `me.com`, `mac.com`, `fastmail.com`, `proton.me` et `protonmail.com` retirent `+tag` en gardant les points.
- **Domaines jetables** : bloquent uniquement les **crédits gratuits**, jamais les paiements.

> [!NOTE]
> `SIGNUP_BONUS_ENABLED` vaut `false` par défaut. Activé, il accorde `20` crédits (`30` jours, plafond de `200` par jour UTC) lors de la vérification atomique.

## Turnstile et secours d’envoi e-mail

Définissez `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` et `TURNSTILE_HOSTNAMES` pour activer Turnstile sur l’inscription et la connexion.

`sendMailWithFallback` réessaie le canal principal deux fois (200 ms) puis bascule vers Cloudflare Email, Resend ou un relais SMTP HTTPS. En cas d’échec complet, il supprime le hachage du jeton et renvoie une réponse identique à celle d’une adresse inconnue.

![Page d’utilisation des codes promo dans l’espace compte A7s Builder](/docs/assets/docs/auth-account/account-redeem-en.webp)

> [!TIP]
> Vérifiez l’état de normalisation et de Turnstile dans `/admin/settings` (**Authentication & Access**) avant l’ouverture publique.
