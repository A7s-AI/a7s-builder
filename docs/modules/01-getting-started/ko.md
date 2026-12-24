---
slug: getting-started
order: 10
group: start
since: v1.0.0
updated: v1.8.0
install: "pnpm create:starter --target ../my-product --preset launch-assistant"
verify: "pnpm run test:core"
routes: [/, /studio, /api/version]
env_vars: [DEMO_MODE, MEDIA_LIVE]
commands: [create:starter, dev, build, test:core, deploy:check]
hero_image: /docs/assets/docs/getting-started/hero-en-light.webp
hero_dark_image: /docs/assets/docs/getting-started/hero-en-dark.webp
diagram: /docs/diagrams/getting-started.svg
start_anchor: "#5-step-1-and-2-docker-free-local-preview-cli-reference-and-two-layer-modularity"
prev: null
next: themes-design-md
title: "빠른 시작: 아이디어에서 로컬 프리뷰까지"
nav_label: "빠른 시작"
summary: "Docker와 API 키 없이 $0 로컬 프리뷰로 시작하고, --add로 모듈을 안전하게 추가한 뒤 cf CLI로 배포 전 점검을 마칩니다."
hero_alt: "로컬 /studio 미리보기의 제품 설명 입력란과 예시."
---

**A7s Builder**는 클라우드 리소스나 API 키, 결제 계정을 연결하기 전에 먼저 Docker 없는 무료 로컬 프리뷰로 핵심 흐름을 검증합니다.

## 전체 흐름 및 비용

```mermaid
flowchart LR
  A["제품 요청 + start.md"] --> B["--plan 미리보기"]
  B --> C["$0 로컬 프리뷰"]
  C --> D["--add 모듈 추가"]
  D --> E["deploy:check (cf CLI)"]
  E --> F["승인 후 배포"]
```

| 단계 | 명령어 | 비용 | 설명 |
| --- | --- | --- | --- |
| 계획 | `pnpm create:starter --target ../my-product --preset launch-assistant --plan` | $0 | 파일을 쓰지 않고 JSON 계획과 충돌 여부를 출력 |
| 프리뷰 | `pnpm dev` | $0 | `DEMO_MODE='true'` 샘플 데이터로 Vite + 로컬 Worker 실행 |
| 확장 | `pnpm create:starter --target ../my-product --add marketing,commerce --plan` | $0 | 수정한 `src/routes/index.tsx`를 유지한 채 모듈 추가 |
| 사전 점검 | `pnpm run deploy:check --profile default` | $0 | `cf build`, 바인딩 이름, 필수 시크릿 이름을 오프라인 검증 |

정식 배포 후 Cloudflare Workers Paid는 월 5달러부터 시작하며(기본 사용량 포함), AI 모델 API 사용량과 포함 한도를 초과한 사용분은 별도 과금됩니다.

> [!TIP]
> 파일을 생성하기 전에는 항상 `--plan`을 먼저 실행하고 JSON 결과에 `conflicts`가 없는지 확인하세요.

## 사전 준비

**Node.js 24 LTS+**(Node 26 LTS 호환)와 **pnpm 10.34.5**가 필요합니다.

Node.js 26 등에서 Corepack을 사용할 수 없다면 아래 Corepack 명령 대신 `npm install -g pnpm@10.34.5` 명령을 실행하세요.

```sh
node -v
corepack enable && corepack prepare pnpm@10.34.5 --activate
pnpm -v
```

로컬 프리뷰에는 Docker, 모델 API 키, 결제 가맹점 계정이 필요하지 않습니다.

## $0 로컬 프리뷰 실행

MIT 소스 코드를 내려받고 계획을 확인한 뒤 프로젝트를 생성하여 공식 Cloudflare `cf` CLI 기반 `pnpm dev`를 실행합니다. 첫 번째 명령은 공개 태그와 같은 내용을 작은 파일 하나로 내려받습니다. GitHub만 쓰려면 `||` 뒤의 명령만 실행하세요.

```sh
curl -fL --connect-timeout 15 -m 180 --retry 1 --retry-max-time 30 -o a7s-builder.tgz https://builder.a7s.ai/download/a7s-builder-latest.tar.gz && tar -xzf a7s-builder.tgz || git clone --depth 1 --branch main https://github.com/A7s-AI/a7s-builder.git a7s-builder
cd a7s-builder

pnpm create:starter --target ../my-product --preset launch-assistant --plan
pnpm create:starter --target ../my-product --preset launch-assistant

cd ../my-product
pnpm install --frozen-lockfile
pnpm dev
```

파일 수는 버전에 따라 달라집니다. `--plan` 출력 예시:

```json
{
  "project": "my-product-<random>",
  "source": "5a730e5a1f97175a0a49532f26df26dd74dfa660",
  "modules": ["launch-assistant", "image", "video", "tts", "agent-api", "media", "a7s"],
  "wouldWrite": 404,
  "kept": 0
}
```

> [!NOTE]
> `DEMO_MODE`는 설치된 모듈과 `site.config.json`에서 빌드 시 자동으로 결정됩니다. `site.config.json`에 `demoMode` 필드를 넣지 마세요. 실제 생성(`MEDIA_LIVE='true'`)은 `media` 설치, Commerce 또는 Owner 모드 활성화, `media.enabled: true` 설정 시 전환됩니다.

출력된 로컬 주소를 열고 **Use an example → Preview sample**에서 15초 샘플 영상, 포스터, 내레이션, 자막, ZIP 다운로드를 확인하세요. 임의의 12자리 해시 대신 고정 Worker 이름이 필요하면 `--name my-product`를 붙이면 됩니다.

## 홈 화면을 보존하며 모듈 추가하기

**A7s Builder**는 10개 물리 모듈과 `commerce` 내부 기능 플래그를 분리해 관리합니다.

| 모듈 | 설치 항목 |
| --- | --- |
| `launch-assistant` | 15초 영상 스튜디오 전체 흐름과 샘플 파일 7종 |
| `image`, `video`, `tts` | 개별 생성 모드와 샘플 자산 |
| `agent-api` | `/agent.md`, REST `/api/v1/media/*`, Streamable HTTP `POST /mcp` |
| `media` | 실제 AI 파이프라인, `/media`, D1 작업 원장, 비공개 R2 |
| `sandbox` | `SandboxExecutor`(로컬 `$0` 드라이런, 실환경 `@cloudflare/sandbox`) |
| `marketing` | 8개 언어 `/landing`, `/pricing`, `/blog`, `/changelog`, `/waitlist` |
| `a7s` | **A7s Analytics** 프리뷰(`/analytics-preview`) 및 `/admin` 안내 |
| `commerce` | 계정, 크레딧 원장, **Waffo Pancake → Dodo Payments → Stripe**, `/account` |

추가 시에는 `a7s-builder` 디렉터리에서 `--plan`을 먼저 확인한 뒤 적용합니다.

```sh
pnpm create:starter --target ../my-product --add marketing,commerce --plan
pnpm create:starter --target ../my-product --add marketing,commerce
cd ../my-product
pnpm install --frozen-lockfile
```

> [!WARNING]
> A7s Builder로 만들지 않은 기존 프로젝트에는 `--plan`만 실행하고 기존 디렉터리를 덮어쓰지 마세요.

`scripts/create.mjs`는 수정한 `src/routes/index.tsx`를 그대로 보존하며 `scripts/base-upgrade.mjs`로 Commerce 마이그레이션 짝을 검증합니다.

## 로컬 품질 게이트 및 오프라인 배포 점검

Cloudflare 배포 전 생성된 프로젝트에서 아래 명령을 실행합니다.

```sh
pnpm run lint
pnpm run typecheck
pnpm run build
pnpm run test:core
pnpm run deploy:check --profile default
```

`deploy:check`는 `cf@1.0.0`(`cloudflare.config.ts`)으로 바인딩과 필수 시크릿 이름을 오프라인 검사합니다. 승인 후 배포했다면 `GET /api/version`으로 실행 중인 빌드를 확인하세요.

## 기본 제공업체 안내 (종속성 없음)

- **텍스트 모델**: BF16.ai(스폰서, 무검열 LLM API) 또는 내장 OpenRouter.
- **멀티모달**: EvoLink(스폰서, 저비용 멀티모달 API) 또는 `ProviderRegistry` 커스텀 어댑터.
- **결제**(권장 순서): **Waffo Pancake**(스폰서, 개인 가능 · AIGC 친화) → **Dodo Payments**(스폰서, 해외 법인 · 최저 수수료) → **Stripe**.
- **행동 분석**: 전환 퍼널과 AI 크롤러, 매출 귀속이 필요할 때 **A7s Analytics**로 사용자 행동을 분석하세요.

## 내 Cloudflare 계정에 배포하기

로컬 미리보기와 품질 게이트를 통과했다면 단일 계정에 연결된 공식 `cf` CLI 프로필(`cf@1.0.0`)로 로그인하고, 읽기 전용 원격 점검으로 리소스와 비용을 확인한 뒤 실제 배포를 진행합니다.

```sh
pnpm exec cf auth login --profile default
pnpm exec cf auth whoami --profile default --json
node scripts/deploy.mjs --profile default --discover-url
pnpm run deploy --profile default --remote-check --url "$ORIGIN" --secrets-file "$SECRET_FILE"
pnpm run deploy --profile default --url "$ORIGIN" --secrets-file "$SECRET_FILE"
```

런타임 시크릿은 프로젝트 외부의 `0600` 권한 JSON 파일에 보관하고, 첫 DB·미디어 리소스 생성이 승인된 경우에만 `--create-missing --apply-migrations`를 추가합니다. 배포 후 `GET /api/version`으로 실행 상태를 확인하며, 전체 절차는 [template/cloudflare.md](https://github.com/A7s-AI/a7s-builder/blob/main/template/cloudflare.md)와 [docs/INSTALLATION.md](https://github.com/A7s-AI/a7s-builder/blob/main/docs/INSTALLATION.md)에 정리되어 있습니다.

## 내 도메인 연결하기

Worker 배포가 끝났고 도메인이 같은 Cloudflare 계정의 활성 존(Cloudflare DNS 관리)에 연결되어 있다면 [Cloudflare Dashboard](https://dash.cloudflare.com/)에서 수동 DNS 레코드 없이 커스텀 도메인을 연결할 수 있습니다.

1. **Workers & Pages**에서 배포된 Worker를 열고 **Settings** → **Domains & Routes**로 이동합니다.
2. **+ Add**를 눌러 **Custom Domain**을 선택한 뒤 전체 호스트명(예: `app.example.com`)을 입력하고 **Add Custom Domain**으로 저장합니다. 해당 호스트명에 기존 `CNAME` 레코드가 있으면 추가할 수 없으므로, 기존 사이트 이전 전에 전환 시점과 기존 레코드 용도를 확인한 뒤 충돌하는 `CNAME`을 제거하세요.
3. Cloudflare가 DNS 레코드 생성과 SSL/TLS 인증서 발급을 자동으로 처리하며, 인증서 발급에는 약간의 시간이 걸린 뒤 HTTPS 트래픽이 활성화됩니다([Cloudflare Workers Custom Domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)).
4. Commerce 결제나 라이브 미디어 콜백을 사용 중이라면 `STARTER_COMMERCE_ORIGIN`과 `seo.siteUrl`을 새 `https://` 도메인으로 맞추고 `GET /api/version`을 다시 확인하세요.

## 배포 오류 및 사이트 접속 불가 점검

설치 실패, 배포 오류 또는 배포 후 사이트가 열리지 않을 때는 아래 순서로 확인합니다.

- **설치 또는 로컬 빌드 오류(`pnpm install`, `cf build`)**: `node -v`가 Node.js 24+이고 `pnpm -v`가 `10.34.5`인지 확인한 뒤 `pnpm run deploy:check --profile default`로 누락된 바인딩이나 환경 변수명을 확인합니다.
- **배포 실패 또는 Cloudflare 로그인 문제**: `pnpm exec cf auth whoami --profile default --json`으로 계정을 확인하고 `--remote-check`를 다시 실행한 뒤 터미널 오류와 Cloudflare Dashboard의 **Workers & Pages → Logs**를 살펴봅니다.
- **배포 후 사이트 접속 불가**: 먼저 `GET /api/version` 응답을 확인하고 **Domains & Routes**의 인증서 상태, 충돌하는 `CNAME`, `STARTER_COMMERCE_ORIGIN`과 필수 시크릿 설정을 점검합니다.
- **포트 충돌(`EADDRINUSE`) 및 테이블 없음(`no such table`)**: 프리뷰 포트가 사용 중이면 `pnpm dev -- --port <빈포트>`로 실행하세요(9229 디버그 포트 충돌은 로컬 DB를 유지한 채 디버그 포트만 자동 변경). `no such table`은 마이그레이션 적용 여부를 확인하세요(`commerce`와 `APP_DB`를 쓰는 기본 앱 모두 `pnpm dev`가 자동 적용, `APP_DB`에 직접 적용하려면 `CI=true pnpm exec cf d1 migrations apply 00000000-0000-4000-8000-000000000000 --local --dir app-migrations --table app_migrations` 실행, 배포 시 `--apply-migrations`).
- **운영 Workers 로그 확인**: 실시간 로그는 설정 변경 없이 **Workers & Pages → Worker 선택 → Logs → Live**에서 바로 볼 수 있습니다. 과거 로그를 저장하고 검색하려면 `cloudflare.config.ts`의 `observability`를 `enabled: true`로 바꾸고 다시 배포하세요.

## 기존 프로젝트 업그레이드하기

이미 생성한 **A7s Builder** 프로젝트에 새 버전 변경 사항을 안전하게 반영하려면(직접 작업하거나 Claude Opus 5.6 기반 Claude Code, Codex, Orca에 맡길 때 모두) Node 24, Git, pnpm이 준비된 프로젝트 루트에서 [UPGRADING.md](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#upgrade-an-existing-site)의 3단계 업그레이드 명령을 실행하세요(계획을 먼저 표시하고 백업 후 안전한 파일만 반영합니다).

```sh
pnpm upgrade:starter --target /path/to/project-copy --apply-safe
```

읽기 전용 미리보기만 보려면 `--plan`을 사용합니다. 이어서 출력되는 `Next:` 명령을 순서대로 실행하고, Commerce가 있다면 `0001..0015`를 수정하지 않은 채 [Commerce 마이그레이션 프리플라이트](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#commerce-migration-preflight)를 확인한 뒤 배포 사이트는 `--migrate --remote-config`(중지된 로컬 미리보기만 `--local`), 마지막으로 `--verify`로 `verified: true`를 확인한 후 배포합니다. `userOwned` 파일은 덮어쓰지 않으며 `src/routeTree.gen.ts`는 `pnpm run typecheck`로 재생성됩니다.
