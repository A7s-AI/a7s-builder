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
title: "認証ルート・メール正規化・アカウントセンター"
nav_label: "認証とアカウント"
summary: "5つの独立認証ルート、PBKDF2-SHA256、マジックリンク、Google OAuth、Turnstile、ホワイトリスト正規化、X-Account-Scope 分離を提供します。"
hero_alt: "A7s Builder 独立サインイン画面（マジックリンク・パスワード・Google OAuth 対応）。"
---

`commerce` モジュールは、5つの独立認証ページ、9つのアカウント中心サブページとサポート窓口、ホワイトリスト方式のメール正規化、個人・チームの厳格な分離を備えています。

## 認証と分離フロー

```mermaid
flowchart LR
  A["5つの認証ルート"] --> B["email-normalize"]
  B --> C["Session / OAuth"]
  C --> D["X-Account-Scope"]
  D --> E["/account/* AppShell"]
```

| ルート | 用途 |
| --- | --- |
| `/sign-in` | パスワード・マジックリンク・Google OAuth（One Tap 対応） |
| `/sign-up` | 60秒クロス・タブ再送クールダウンと Turnstile 付き登録 |
| `/forgot-password` | メール列挙を防いだ再設定リンク送信 |
| `/reset-password` | トークン検証と PBKDF2-SHA256 パスワード更新 |
| `/verify-email` | メール確認ゲートおよびメール確認後の初回特典付与 |

従来のハッシュリンク（`/account#login=...`、`#reset=...`、`#verify-email=...`、`#invite=...`、`#orders`）は各独立ルートへ透過的に転送されます。

## アカウントセンターとスペース分離

![R2 アバターアップロードとスペース切替を備えた A7s Builder プロフィール画面](/docs/assets/docs/auth-account/account-profile-en.webp)

`/account/*` は共通 `AppShell` 上に **9つの主要ページ**（`/account`、`profile`、`security`、`billing`、`credits`、`team`、`files`、`apikeys`、`redeem`）と `/account/support` を配置し、各リクエストに `X-Account-Scope` と `X-Account-Session` を付与します。

- 別タブで個人・チームを切り替えた場合、古いリクエストは `409 scope_changed` で安全に拒否されます。
- アクター変更・`401` 期限切れ・ログアウト時は `cancelQueries()` の後に `removeQueries()` でキャッシュを破棄します。
- アバターは R2 から `X-Content-Type-Options: nosniff` と `ETag`/`304` 付きで配信し、SVG/HTML/XML は `attachment` を強制します。

![セッション期限・Google 連携・削除ガードを表示する A7s Builder セキュリティ画面](/docs/assets/docs/auth-account/account-security-en.webp)

### アカウントセンターのカスタマイズ

Commerce を導入したら、`src/commerce/account-custom.tsx` の `accountCustomization` を編集して、ナビゲーションや操作ボタン、カードを追加できます。アップグレード計画では、このファイルがない場合のみ追加し、既存の変更を保持します。`src/commerce/account-custom.types.ts` とアカウントのルートは一緒に更新してください。

`/account/billing?sku=pro` のような信頼できるサイト内パスを使います。サイドバーではクエリと現在の言語が保持されます。独自のブランドリンクと戻るリンクには `lang` を明示してください。小さな画面では戻るリンクは非表示です。React Hooks はコールバックが返すコンポーネント内で呼び出します。`billingNotice` が表示されるのはワークスペースの所有者だけです。商品の絞り込みで権限は変わりません。

## メール正規化とメール確認後の初回特典

`src/commerce/email-normalize.ts` は既存の `starter_users.login_hash` を変更せず、正規化 HMAC 指紋を計算します。

- **Gmail 畳み込み**：`gmail.com` / `googlemail.com` はドットと `+tag` を除去します。
- **`+tag` 畳み込み**：`outlook.com`、`hotmail.com`、`live.com`、`icloud.com`、`me.com`、`mac.com`、`fastmail.com`、`proton.me`、`protonmail.com` はドットを保持して `+tag` のみ除去します。
- **使い捨てドメイン**：**無料の初回特典のみ**を抑止し、有料決済は決して妨げません。

> [!NOTE]
> `SIGNUP_BONUS_ENABLED` の既定値は `false` です。有効化時は確認バッチ内で `20` クレジット（有効期限 `30` 日、UTC 上限 `200` 件/日）を1回だけ付与します。

## Turnstile とメール配信フォールバック

`TURNSTILE_SITE_KEY`、`TURNSTILE_SECRET_KEY`、`TURNSTILE_HOSTNAMES` を設定すると、サインイン・登録画面で Turnstile を有効化できます。

`sendMailWithFallback` は主チャネルを2回リトライ（200 ms 間隔）後、Cloudflare Email・Resend・HTTPS SMTP リレーへ自動切替します。全チャネル失敗時はトークンハッシュを削除し、未知のメールアドレスと同一の応答を返して列挙攻撃を防ぎます。

![A7s Builder アカウントセンターの引き換えコード画面](/docs/assets/docs/auth-account/account-redeem-en.webp)

> [!TIP]
> 公開前に `/admin/settings` の **Authentication & Access** で正規化設定と Turnstile 状態を確認してください。
