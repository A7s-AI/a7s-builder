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
| `argv` 배열 전용 | 최대 `64`개 / `4096`자 | 원시 셸 명령 문자열 금지 |
| `DEFAULT_SANDBOX_TIMEOUT_MS` | `15,000 ms`(최대 `60,000 ms`) | 시간 초과 프로세스를 `proc.kill(9)`로 정리 |
| `DEFAULT_SANDBOX_MAX_OUTPUT_BYTES` | `65,536 B`(최대 `1,048,576 B`) | 멀티바이트 문자를 깨뜨리지 않는 UTF-8 안전 절단 |
| 민감 env 제거 | 강제 적용 | `*_API_KEY`, `*_SECRET`, `*_TOKEN`, `CF_*`, `STRIPE_*`, `DODO_*`, `WAFFO_*`, `BF16_*`, `EVOLINK_*`, `OPENROUTER_*`, `TURNSTILE_*`, `DATABASE_URL` 차단 |

## 컴패니언 DO Runner(`runner-do.example.ts`)

`--add sandbox`는 의도적으로 호출 측 계약(`DryRunSandboxExecutor`, `HttpSandboxExecutor`, `CloudflareContainerSandboxExecutor`)과 주석이 포함된 참고 파일 `sandbox/runner-do.example.ts`만 제공합니다.

- 바인딩을 `docker.io/cloudflare/sandbox:latest`에 직접 연결해도 공개 `POST /exec`가 자동으로 열리지 않습니다.
- `@cloudflare/sandbox@^1.0.3`에서는 컴패니언 `DurableObject`가 `this.ctx.container`를 소유하고 `container.exec(argv, ...)`를 실행하며 `SANDBOX_RUNNER_TOKEN`을 검증한 뒤 크기 제한된 stdout/stderr 버퍼를 반환합니다.
- 인증 없는 `/exec` 경로는 절대 공개 인터넷에 노출하지 마세요.

```sh
pnpm run test:sandbox
```

> [!WARNING]
> 호출 Worker와 동반 Runner Worker(`sandbox/runner-do.example.ts`)는 항상 Bearer `SANDBOX_RUNNER_TOKEN` 검증과 명시적 `allowedEnvKeys` 허용 목록으로 분리하며, 인증 없는 공개 `/exec` 엔드포인트를 절대 열지 마세요.
