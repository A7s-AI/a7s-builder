# Launch Studio

> 一句话输入，生成海报、15 秒配音短片与完整发布素材包。

[English](README.md)

## 现在有什么

- 基于 A7s Builder 构建的交互式预览工作台与模块化页面骨架
- 单一产品数据源 `product.config.json`、自动品牌图标 `public/favicon.svg` 与首稿检查 `pnpm run first-draft:check`
- 8 种语言界面框架、明暗主题切换与开箱即用的完整测试套件（`pnpm test`）

## 怎么打开

确保本机已安装 Node 24 LTS+（兼容 Node 26 LTS，`>=24.0.0`）和 pnpm 10.34.5，在项目根目录执行：

```sh
pnpm install --frozen-lockfile
pnpm dev
```

打开终端打印的本机地址即可立即预览，整个过程无需任何 API 密钥或第三方账号。

## 接下来对 Agent 说什么

你可以直接把下面任意一句发给你的编程 Agent 继续定制产品：

1. **打磨首页与专属功能**：「把 `src/routes/index.tsx` 改造成我真实的核心功能界面，并按需要替换或删除示例 `src/routes/studio.tsx`。」
2. **切换整体视觉风格**：「把主题换成 `apple` 或 `claude`（或暗色模式），并把 `product.config.json` 改成我的产品名称、一句话介绍和三个示例。」
3. **补充落地页与定价页**：「给这个项目增装 `marketing` 模块，生成 8 语落地页、定价页、更新日志与候补名单。」
4. **上线前体检与部署**：「运行 `pnpm run first-draft:check`、`pnpm test` 和 `pnpm run deploy:check --profile default` 检查上线准备。」

---

## 进阶配置与按需查阅

- **检查首稿残留**：运行 `pnpm run first-draft:check`，确认全站没有未替换的样例名称或文案。
- **运行完整自检**：首次运行前安装一次浏览器 `pnpm exec playwright install chromium`，再运行 `pnpm test`。
- **Cloudflare 部署核对**：先执行 `pnpm typecheck` 与 `pnpm run deploy:check --profile default`，详见 [部署清单](cloudflare.zh-CN.md)。
- **站主工作室与真实 AI 生成**：详见 [站主启用说明](media/owner-setup.md) 与 [顾客媒体服务](media/setup.md)。密钥请仅保存在仓库外权限为 `0600` 的私密文件中。
- **A7s Analytics 行为分析**：本地可查看 `/analytics-preview?lang=zh`，正式启用见 [A7s Analytics 接入指南](https://a7s.ai/agent.md)。
- **许可证与素材版权**：本项目基于 A7s Builder（[MIT 许可证](LICENSE)）生成，参考[预制素材版权说明](https://github.com/A7s-AI/a7s-builder/blob/main/template/public/sample/MEDIA-LICENSE.txt)。
