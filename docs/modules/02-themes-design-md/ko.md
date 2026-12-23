---
slug: themes-design-md
order: 20
group: core
since: v1.0.0
updated: v1.3.0
install: "pnpm run design:use -- vercel"
verify: "pnpm run design:compile -- --dry-run"
routes: [/, /admin/settings]
env_vars: [THEME_PRESET]
commands: [design:use, design:compile, build, test:core]
hero_image: /docs/assets/docs/themes-design-md/theme-gallery-light.webp
hero_dark_image: /docs/assets/docs/themes-design-md/theme-gallery-dark.webp
diagram: /docs/diagrams/themes-design-md.svg
start_anchor: "#151-design-system-10-zero-purple-presets-82-entry-mit-catalog-and-self-hosted-ofl-fonts"
prev: getting-started
next: auth-account
title: "테마, DESIGN.md 및 자체 호스팅 폰트"
nav_label: "테마 & DESIGN.md"
summary: "보라색이 없는 10개 큐레이션 MIT 프리셋과 82개 DESIGN.md 카탈로그를 오프라인 CSS 토큰으로 컴파일하며 SSR 무깜빡임 전환과 OFL WOFF2 폰트를 제공합니다."
hero_alt: "A7s Builder 테마 갤러리: 라이트 및 다크 모드의 10개 MIT 프리셋 미리보기."
---

모든 **A7s Builder** 프로젝트는 오프라인 `DESIGN.md` 컴파일러, **10개 큐레이션 순수 MIT 프리셋**, **82개 MIT 카탈로그**, **10개 자체 호스팅 SIL OFL WOFF2 폰트**를 포함하므로 Google Fonts 같은 외부 폰트 CDN을 호출하지 않습니다.

## 컴파일 파이프라인

```mermaid
flowchart LR
  A["DESIGN.md 프리셋"] --> B["design-compiler.mjs"]
  B --> C["src/styles/design-tokens.css"]
  C --> D["SSR html[data-theme]"]
  D --> E["스토어프론트 & /admin"]
```

![동일한 컴포넌트에서 4개 A7s Builder 프리셋이 전환되는 모습](/docs/assets/docs/themes-design-md/theme-morphing-4up.webp)

| 단계 | 파일 또는 명령 | 결과 |
| --- | --- | --- |
| 기본 프리셋 | `scripts/design-curated/<slug>/DESIGN.md` | 네트워크 요청 없는 순수 MIT 명세 |
| 전환 CLI | `pnpm run design:use -- <slug>` | `DESIGN.md` 작성, 컴파일, `site.config.json` 갱신 |
| 컴파일 | `pnpm run design:compile` | `src/styles/design-tokens.css` 생성 |
| 깜빡임 방지 | `src/theme.ts` (`buildThemeBootstrapScript`) | 첫 페인트 전 `html[data-theme]` 적용 |

## 10개 큐레이션 프리셋

| 슬러그 | 성격 | 기본 모드 |
| --- | --- | --- |
| `vercel` | 절제된 모노크롬 정밀 톤(기본값) | 라이트 |
| `apple` | 차분한 뉴트럴과 여백 중심 | 라이트 |
| `claude` | 따뜻한 종이 톤과 테라코타 포인트 | 라이트 |
| `airbnb` | 밝은 배경과 친근한 코랄 포인트 | 라이트 |
| `supabase` | 차콜 다크 배경과 에메랄드 | 다크 |
| `wise` | 높은 대비의 핀테크 배색 | 라이트 |
| `ibm` | 정돈된 엔터프라이즈 그리드와 블루 | 라이트 |
| `clickhouse` | 옵시디언 다크와 앰버 강조 | 다크 |
| `posthog` | 실용적인 문서 스타일과 따뜻한 색 | 라이트 |
| `resend` | 얇은 경계선의 미니멀 다크 | 다크 |

```sh
pnpm run design:use --list --curated
pnpm run design:use -- claude --mode system
pnpm run design:compile -- --dry-run
```

기존 프리셋 이름은 `src/theme.ts`의 `LEGACY_PRESET_ALIASES`를 통해 계속 호환됩니다.

## 극성, 토큰 및 런타임 덮어쓰기

- **단일 극성 속성**: `theme.mode`(`system | light | dark`)는 `<html>`의 `data-theme` 하나만 제어하며 `a7s_theme_mode`, `a7s_theme_preset` 쿠키로 SSR과 동기화됩니다.
- **의미 색상 분리**: `--primary`는 `--success`, `--warning`, `--destructive`와 분리되어 WCAG AA 대비 검사를 통과합니다.
- **관리자 실시간 변경**: `/admin/settings`의 **Appearance & DESIGN.md**에서 `THEME_PRESET`을 바꾸면 `starter_runtime_config`를 통해 20초 TTL로 반영됩니다.

> [!TIP]
> CI나 폐쇄망에서는 `--offline` 옵션을 붙여 외부 통신 없이 내장 10개 프리셋만 사용하세요.

## 자체 호스팅 OFL 폰트

10개 WOFF2 바이너리는 `src/assets/fonts/`에, 라이선스 문서는 `src/assets/fonts/LICENSES/`에 저장되며 Vite가 `src/styles/fonts.css`를 통해 해시 처리하여 번들링합니다.

| 패밀리 | 스타일 | 파일 |
| --- | --- | --- |
| Geist / Geist Mono | 산세리프 / 고정폭 | `geist-latin.woff2`, `geist-mono-latin.woff2` |
| Inter | 가변 산세리프 | `inter-latin.woff2` |
| Plus Jakarta Sans | 기하학 산세리프 | `plus-jakarta-latin.woff2` |
| IBM Plex Sans / Mono | 400 / 500 고정폭 | `ibm-plex-sans-latin.woff2`, `ibm-plex-mono-{400,500}-latin.woff2` |
| Newsreader | 기본 / 이탤릭 | `newsreader-latin.woff2`, `newsreader-italic-latin.woff2` |
| JetBrains Mono | 코드 고정폭 | `jetbrains-mono-latin.woff2` |

> [!WARNING]
> 폰트 업그레이드 시 반드시 `cp` 또는 `fs.copyFileSync`로 바이트 단위 복사하고 텍스트 편집기나 줄 단위 병합을 거치지 마세요.

## 홈페이지 이미지·로고 교체 및 다국어 추가

- **홈페이지 이미지와 로고**: 새 사이트에서 `public/favicon.svg`를 교체하면 브라우저 탭 아이콘과 기본 브랜드 마크가 함께 바뀝니다(`public/favicon.svg`가 없는 기존 사이트는 원래 표시 유지). `/admin/settings`에 `BRAND_LOGO_URL`을 설정하면 관리자 설정이 우선합니다. 커스텀 이미지는 `public/`에 두고 `site.config.json`의 `seo.siteName`·`seo.ogImage`나 `src/routes/index.tsx`를 수정하세요.
- **다국어 수정 및 추가**: 기본 8개 언어는 `src/i18n/<lang>.ts` 등에서 문구를 바로 수정할 수 있습니다. 9번째 언어를 추가하려면 라우트·사전·법률·마케팅·계정 등 약 33개 파일을 보완해야 하며 `pnpm run typecheck`로 누락 항목을 확인할 수 있습니다.
