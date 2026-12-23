---
slug: sandbox
order: 90
group: ai_runtime
since: v1.0.0
updated: v1.3.0
install: "pnpm create:starter --target ../my-product --add sandbox --plan"
verify: "pnpm run test:core"
routes: [/api/version]
env_vars: [SANDBOX_RUNNER_TOKEN]
commands: [create:starter, build, test:core, deploy:check]
hero_image: /docs/assets/docs/sandbox/dryrun-terminal.webp
hero_dark_image: null
diagram: /docs/diagrams/sandbox.svg
start_anchor: "#114-agent-sandbox-executor-srcsandboxcontractsts-executorsts"
prev: media-containers
next: analytics-ops
title: "サンドボックス実行器とコンテナ Runner"
nav_label: "サンドボックス"
summary: "呼び出し側 SandboxExecutor 契約、$0 の DryRunSandboxExecutor、機密 env 除去、UTF-8 バイト上限、@cloudflare/sandbox DO 連携を提供します。"
hero_alt: "argv 配列と機密変数除去を検証する A7s Builder DryRunSandboxExecutor の端末出力。"
---

`sandbox` モジュールは **`SandboxExecutor` 契約**により、ローカル `$0` の `DryRunSandboxExecutor` と本番の `@cloudflare/sandbox` DO Runner を切り替えます。

## 実行フロー

```mermaid
flowchart LR
  A["Worker"] --> B["validateSandboxCommand"]
  B --> C["DryRun ($0)"]
  B --> D["@cloudflare/sandbox DO"]
```

| ガード | 既定値 | 内容 |
| --- | --- | --- |
| `argv` 配列限定 | 最大 `64` 引数 / `4096` 文字 | 生シェルコマンド文字列を禁止 |
| `DEFAULT_SANDBOX_TIMEOUT_MS` | `15,000 ms`（最大 `60,000 ms`） | 超過時は `proc.kill(9)` で確実に終了 |
| `DEFAULT_SANDBOX_MAX_OUTPUT_BYTES` | `65,536 B`（最大 `1,048,576 B`） | マルチバイト文字を壊さない UTF-8 境界切り詰め |
| 機密 env 除去 | 常時有効 | `*_API_KEY`、`*_SECRET`、`*_TOKEN`、`CF_*`、`STRIPE_*`、`DODO_*`、`WAFFO_*`、`BF16_*`、`EVOLINK_*`、`OPENROUTER_*`、`TURNSTILE_*`、`DATABASE_URL` を遮断 |

## 伴生 DO Runner（`runner-do.example.ts`）

`--add sandbox` は意図的に呼び出し側契約（`DryRunSandboxExecutor`、`HttpSandboxExecutor`、`CloudflareContainerSandboxExecutor`）とコメント付き参考実装 `sandbox/runner-do.example.ts` のみを同梱します。

- バインディングを `docker.io/cloudflare/sandbox:latest` へ直接向けても、公開 `POST /exec` は自動的には公開されません。
- `@cloudflare/sandbox@^1.0.3` では、伴生 `DurableObject` が `this.ctx.container` を所有し、`container.exec(argv, ...)` を実行して `SANDBOX_RUNNER_TOKEN` を検証し、上限付きの stdout/stderr を返します。
- 未認証の `/exec` ルートをインターネットへ公開しないでください。

```sh
pnpm run test:sandbox
```

> [!WARNING]
> 呼び出し元 Worker と伴生 Runner Worker（`sandbox/runner-do.example.ts`）は常に Bearer `SANDBOX_RUNNER_TOKEN` 検証と明示的な `allowedEnvKeys` 許可リストで分離し、未認証の `/exec` を外部公開しないでください。
