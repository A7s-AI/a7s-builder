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
title: "异步媒体流水线、容器池与模型注册表"
nav_label: "媒体与容器池"
summary: "Worker → MEDIA_QUEUE → MEDIA_RENDERER DO 容器池 → 私有 R2（MEDIA_BUCKET），配合原子积分结算与默认推荐不锁死的模型注册表。"
hero_alt: "A7s Builder /studio 创作台界面，右上角实时显示可用积分余额。"
---

`media` 模块用 **Cloudflare Queues**、**`MEDIA_RENDERER` Durable Object 容器池**与私有 **R2（`MEDIA_BUCKET`）** 承接异步 AI 生成和 FFmpeg 合成，并在 D1 内完成原子积分结算。

## 渲染与积分结算链路

```mermaid
flowchart LR
  A["Worker (/studio, /media)"] --> B["MEDIA_QUEUE"]
  B --> C["MEDIA_RENDERER 容器池"]
  C --> D["私有 R2 (MEDIA_BUCKET)"]
  D --> E["交付扣款 / 失败退回"]
```

| 组件 | 默认值与契约 |
| --- | --- |
| `MEDIA_QUEUE` | 把长耗时渲染移出 HTTP 请求超时边界 |
| `MEDIA_RENDERER` | 默认 `4` 个槽位（上限 `32`，前缀 `starter-renderer-`） |
| `MEDIA_BUCKET` | 私有 R2，强制 `nosniff` 与安全 MIME 白名单 |
| 原子结算 | 入队预占（`held`）→ 交付实扣（`spent`）或失败释放（`released`） |
| 超时参数 | 探活预算 `45 s`、单槽位 `15 s`、渲染 `90 s` |

## 模型注册表（`ProviderRegistry`，不锁死）

| 模态 | 默认赞助商 | 开放备选 | 环境变量 |
| --- | --- | --- | --- |
| 文本与推理 | **BF16.ai**（免审查文本模型） | **OpenRouter**（内置备选） | `BF16_API_KEY` 或 `OPENROUTER_API_KEY` |
| 图片 / 视频 / 音频 | **EvoLink**（更便宜的多媒体模型） | 自定义 `ProviderRegistry` 适配器 | `EVOLINK_API_KEY` |

> [!NOTE]
> `BF16_BASE_URL` 请留空或只填源站 `https://api.bf16.ai`（不要带 `/v1`），适配器会自动拼接路径。OpenRouter 仅用于标准 Commerce 线上模式，Owner Studio 与 `acceptanceOnly` 模式明确禁用。

## 队列监控与重试（`/admin/media-jobs`）

![A7s Builder 后台媒体任务队列监控，展示成功、处理中与失败状态](/docs/assets/docs/media-containers/admin-media-jobs-en.webp)

管理员可在 `/admin/media-jobs` 查看毫秒级时间线、取消卡住任务（自动退还预占积分）并重试失败任务。

```sh
pnpm run test:media
pnpm media:owner --dry-run
```

> [!TIP]
> 只有同时安装 `media`、启用 Commerce 或 Owner Studio，并在 `site.config.json` 中设置 `media.enabled: true`，构建时才会打开真实生成（`MEDIA_LIVE='true'`）。


## 能不能让 AI 看照片

可以。让 AI 看照片、识图与多模态理解无需安装视频渲染容器。直接在服务端接口调用支持视觉输入的模型（模型选型见 [START.md 第 8 节](https://github.com/A7s-AI/a7s-builder/blob/main/START.md#vision--photo-understanding-let-ai-read-photos--bf16ai--openai-compatible-gateways)），并用 `withRequestBodyLimit` 限制图片大小，用 `checkRateLimit` 限制访问频次。
