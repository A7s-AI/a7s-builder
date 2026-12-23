---
slug: getting-started
order: 10
group: start
since: v1.0.0
updated: v1.4.2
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

## 전체 흐름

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

MIT 저장소를 클론하고 계획을 확인한 뒤 프로젝트를 생성하여 공식 Cloudflare `cf` CLI 기반 `pnpm dev`를 실행합니다.

```sh
git clone --depth 1 --branch main https://github.com/A7s-AI/a7s-builder.git a7s-builder
cd a7s-builder
git rev-parse HEAD

pnpm create:starter --target ../my-product --preset launch-assistant --plan
pnpm create:starter --target ../my-product --preset launch-assistant

cd ../my-product
pnpm install --frozen-lockfile
pnpm dev
```

파일 수는 버전에 따라 달라집니다. `--plan` 출력 예시:

```json
{
  "project": "my-product-aaed0f92e8c9",
  "source": "5a730e5a1f97175a0a49532f26df26dd74dfa660",
  "modules": ["launch-assistant", "image", "video", "tts", "agent-api", "media", "a7s"],
  "wouldWrite": 365,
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
