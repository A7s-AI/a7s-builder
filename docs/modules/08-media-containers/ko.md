---
slug: media-containers
order: 80
group: ai_runtime
since: v1.0.0
updated: v1.8.0
install: "pnpm create:starter --target ../my-product --add media --plan"
verify: "pnpm run test:media"
routes: [/studio, /media, /admin/media-jobs, /api/media, /api/v1/media]
env_vars: [MEDIA_BUCKET, MEDIA_QUEUE, MEDIA_RENDERER, BF16_API_KEY, EVOLINK_API_KEY, OPENROUTER_API_KEY]
commands: [create:starter, test:media, media:owner, deploy:check]
hero_image: /docs/assets/docs/media-containers/studio-en.webp
hero_dark_image: null
diagram: /docs/diagrams/media-containers.svg
start_anchor: "#8-live-ai-providers-official-mcp-discovery-owner-studio-and-serverless-containers"
prev: marketing-blog
next: sandbox
title: "라이브 미디어 파이프라인, 컨테이너 및 제공자 레지스트리"
nav_label: "미디어 & 컨테이너"
summary: "Worker → MEDIA_QUEUE → MEDIA_RENDERER DO 풀 → 비공개 R2(MEDIA_BUCKET)와 원자적 크레딧 정산 및 BF16.ai/EvoLink/OpenRouter 연동을 제공합니다."
hero_alt: "사용 가능 크레딧을 표시하는 A7s Builder /studio 작업 공간."
---

`media` 모듈은 **Cloudflare Queues**, **`MEDIA_RENDERER` DO 컨테이너 풀**, 비공개 **R2(`MEDIA_BUCKET`)**로 비동기 AI 생성과 원자적 크레딧 정산을 수행합니다.

## 처리 흐름

```mermaid
flowchart LR
  A["Worker (/studio, /media)"] --> B["MEDIA_QUEUE"]
  B --> C["MEDIA_RENDERER DO"]
  C --> D["R2 (MEDIA_BUCKET)"]
  D --> E["확정 차감 / 반환"]
```

| 구성요소 | 기본값 |
| --- | --- |
| `MEDIA_QUEUE` | 비동기 작업 버퍼링 |
| `MEDIA_RENDERER` | 기본 `4` 슬롯(최대 `32`, `starter-renderer-`) |
| `MEDIA_BUCKET` | 비공개 R2(`nosniff` 적용) |
| 정산 | `held` → 전달 시 `spent` / 실패 시 `released` |
| 프로브 및 렌더 제한 시간 | 프로브 예산 `45 s`, 슬롯 프로브 `15 s`, 렌더링 타임아웃 `90 s` |

## AI 제공자(종속 없음)

| 모달리티 | 기본 스폰서 | 개방형 대안 | 키 |
| --- | --- | --- | --- |
| 텍스트 | **BF16.ai**(무검열 LLM API) | **OpenRouter** | `BF16_API_KEY` / `OPENROUTER_API_KEY` |
| 멀티모달 | **EvoLink**(저비용 멀티모달 API) | 커스텀 어댑터 | `EVOLINK_API_KEY` |

> [!NOTE]
> `BF16_BASE_URL`은 `/v1` 없이 `https://api.bf16.ai` 오리진만 지정하세요(`BF16TextProvider`가 `/v1/chat/completions`를 자동 결합합니다). 내장 OpenRouter는 표준 Commerce 라이브 전용이며 Owner Studio와 `acceptanceOnly`에서는 의도적으로 차단됩니다.

## 모니터링 및 재시도(`/admin/media-jobs`)

![성공·처리 중·실패 상태를 모니터링하는 A7s Builder 미디어 작업 화면](/docs/assets/docs/media-containers/admin-media-jobs-en.webp)

운영자는 `/admin/media-jobs`에서 작업 상태와 밀리초 단위 타임라인을 확인하고, 멈춘 작업을 취소(보류된 크레딧 반환)하거나 실패한 작업을 바로 다시 큐에 넣을 수 있습니다.

```sh
pnpm run test:media
pnpm media:owner --dry-run
```

> [!TIP]
> `media` 설치, Commerce 또는 Owner Studio 활성, `site.config.json`의 `media.enabled: true`가 모두 충족되어야 실제 생성(`MEDIA_LIVE='true'`)이 켜집니다.


## AI가 사진을 보고 이해할 수 있나요

네. 영상 렌더링 컨테이너를 설치하지 않아도 사진 인식과 멀티모달 이미지 이해를 사용할 수 있습니다. 비전 입력을 지원하는 모델([START.md 섹션 8](https://github.com/A7s-AI/a7s-builder/blob/main/START.md#vision--photo-understanding-let-ai-read-photos--bf16ai--openai-compatible-gateways) 참조)을 서버 라우트에서 호출하고, `withRequestBodyLimit`로 업로드 크기를, `checkRateLimit`로 요청 빈도를 제한하세요.
