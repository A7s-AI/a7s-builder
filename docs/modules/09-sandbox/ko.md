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
title: "샌드박스 실행기 및 컨테이너 Runner 브리지"
nav_label: "샌드박스"
summary: "호출 측 SandboxExecutor 계약, $0 DryRunSandboxExecutor, 민감 env 제거, UTF-8 바이트 제한, @cloudflare/sandbox DO 구성을 제공합니다."
hero_alt: "argv 검증과 시크릿 제거를 보여주는 A7s Builder DryRunSandboxExecutor 터미널 출력."
---

`sandbox` 모듈은 **`SandboxExecutor` 계약**으로 로컬 `$0` `DryRunSandboxExecutor`와 운영 `@cloudflare/sandbox` DO Runner를 분리합니다.

## 실행 흐름

```mermaid
flowchart LR
  A["Worker"] --> B["validateSandboxCommand"]
  B --> C["DryRun ($0)"]
  B --> D["@cloudflare/sandbox DO"]
```

| 가드 | 기본값 | 역할 |
| --- | --- | --- |
| `argv` 배열 전용 | 최대 `64`개 | 원시 셸 문자열 금지 |
| `timeoutMs` | `15,000 ms`(최대 `60,000 ms`) | 초과 시 `proc.kill(9)` |
| 출력 상한 | `65,536 B`(최대 `1,048,576 B`) | UTF-8 안전한 바이트 절단 |
| 민감 env 제거 | 강제 적용 | `*_API_KEY`, `*_SECRET`, `*_TOKEN` 차단 |

`docker.io/cloudflare/sandbox:latest` 바인딩만으로는 `POST /exec`가 자동 노출되지 않습니다. `allowedEnvKeys`를 명시하고 테스트를 실행하세요.

```sh
pnpm run test:sandbox
```

> [!WARNING]
> 인증 없는 공개 `/exec` 엔드포인트를 절대 열지 마세요. `sandbox/runner-do.example.ts` 기반 Runner는 `SANDBOX_RUNNER_TOKEN` 검증이 필수입니다.
