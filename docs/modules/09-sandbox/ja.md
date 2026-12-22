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
| `argv` 配列限定 | 最大 `64` 引数 | 生シェル文字列を禁止 |
| `timeoutMs` | `15,000 ms`（最大 `60,000 ms`） | 超過時は `proc.kill(9)` |
| 出力上限 | `65,536 B`（最大 `1,048,576 B`） | UTF-8 境界を保って切り詰め |
| 機密 env 除去 | 常時有効 | `*_API_KEY`、`*_SECRET`、`*_TOKEN` 等を遮断 |

`docker.io/cloudflare/sandbox:latest` への直接バインドだけでは `POST /exec` は公開されません。`allowedEnvKeys` を明示し、検証コマンドを実行してください。

```sh
pnpm run test:sandbox
```

> [!WARNING]
> 未認証の `/exec` を外部公開しないでください。伴生 Runner（`sandbox/runner-do.example.ts`）では `SANDBOX_RUNNER_TOKEN` 検証を必須化してください。
