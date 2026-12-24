---
slug: sandbox
order: 90
group: ai_runtime
since: v1.0.0
updated: v1.7.0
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
title: "Agent 沙箱执行器与容器 Runner 桥接"
nav_label: "沙箱执行"
summary: "提供调用侧 SandboxExecutor 契约、$0 本地 DryRunSandboxExecutor、敏感环境变量剥离、UTF-8 字节截断及 @cloudflare/sandbox DO 参考实现。"
hero_alt: "A7s Builder DryRunSandboxExecutor 终端输出，展示 argv 校验与密钥变量剥离。"
---

`sandbox` 模块通过调用侧 **`SandboxExecutor` 契约**隔离命令执行：本地用 `$0` 的 `DryRunSandboxExecutor` 验证参数与安全策略，线上再对接独立的 `@cloudflare/sandbox` Durable Object Runner。

## 执行链路

```mermaid
flowchart LR
  A["Worker 调用方"] --> B["validateSandboxCommand"]
  B --> C["DryRunSandboxExecutor ($0)"]
  B --> D["Http / Container Executor"]
  D --> E["@cloudflare/sandbox DO Runner"]
```

| 常量 / 守卫 | 默认值 | 作用 |
| --- | --- | --- |
| 仅接受 `argv` 数组 | 最多 `64` 项 / `4096` 字符 | 严禁拼接原始 Shell 字符串 |
| `DEFAULT_SANDBOX_TIMEOUT_MS` | `15,000 ms`（上限 `60,000 ms`） | 超时后用 POSIX `proc.kill(9)` 终止 |
| `DEFAULT_SANDBOX_MAX_OUTPUT_BYTES` | `65,536 B`（上限 `1,048,576 B`） | 按 UTF-8 字节安全截断，不劈开多字节字符 |
| 敏感环境变量剥离 | 强制启用 | 拦截 `*_API_KEY`、`*_SECRET`、`*_TOKEN`、`CF_*`、`STRIPE_*`、`DODO_*`、`WAFFO_*`、`BF16_*`、`EVOLINK_*`、`OPENROUTER_*`、`TURNSTILE_*`、`DATABASE_URL` |

## 伴生 DO Runner（`runner-do.example.ts`）

`--add sandbox` 只交付调用侧契约（`DryRunSandboxExecutor`、`HttpSandboxExecutor`、`CloudflareContainerSandboxExecutor`）以及注释态参考文件 `sandbox/runner-do.example.ts`：

- 把容器绑定直接指向 `docker.io/cloudflare/sandbox:latest` 并**不会**自动暴露 `POST /exec`。
- 在 `@cloudflare/sandbox@^1.0.3` 中，伴生 `DurableObject` 持有 `this.ctx.container`，校验 `SANDBOX_RUNNER_TOKEN` 后再调用 `container.exec(argv, ...)` 并限制 stdout/stderr 字节数。
- 严禁对外网暴露无鉴权的 `/exec` 接口。

```sh
pnpm run test:sandbox
```

> [!WARNING]
> 调用 Worker 与伴生 Runner Worker 之间必须校验 `SANDBOX_RUNNER_TOKEN` 并显式配置 `allowedEnvKeys` 白名单。
