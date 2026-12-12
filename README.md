# MissionHub Open Source Community Website

MissionHub 开源社区官方门户网站源码仓库，聚焦 Linux、Yocto Project 与 Zephyr 开源实践。站点采用 Markdown 内容源 + Nunjucks 模板静态构建，构建产物输出至 `dist/`，部署后的站点路径保持不变（`/website/`、`/website/meetings/...`、`/website/courses/`、`/website/news/...`、`/website/mascot/`）。

## 本地开发与预览

环境要求：Node.js >= 22。

```bash
npm ci
npm run preview
```

默认在 `http://127.0.0.1:4173/website/` 启动本地预览服务。

常用命令：

```bash
npm run build        # 构建静态站点至 dist/
npm run check        # 校验 Markdown、源码语法、构建产物与内部链接
npm test             # 运行构建与同步脚本回归测试
npm run sync:zephyr  # 同步 Zephyr Arch WG 会议纪要（输出 Markdown）
```

## 目录结构

- `site/`：前端模板、样式、脚本与站点静态数据
  - `site/templates/`：Nunjucks 页面模板（`base.njk`、`home.njk`、`meetings-*.njk`、`courses.njk`、`news-*.njk`、`mascot.njk`）
  - `site/styles/`：样式文件（`tokens.css`、`main.css`、`news.css`）
  - `site/scripts/`：浏览器端交互脚本（`i18n.mjs`、`hero-field.mjs`、`mascot-buddy.mjs`、`main.mjs`）
  - `site/data/site.mjs`：合作伙伴、课程、回放、吉祥物表情包及公共外链配置
- `news/`：社区新闻 Markdown 源文件（`YYYY-MM-DD-<slug>.md`），规范见 [news/README.md](news/README.md)
- `meetings/zephyr/`：Zephyr Arch WG 会议纪要 Markdown 源文件（`YYYY-MM-DD.md`），规范见 [meetings/zephyr/README.md](meetings/zephyr/README.md)
- `assets/`：MissionHub Logo、合作伙伴徽标、新闻配图、飞书社群二维码、吉祥物表情包与宠物图集
- `scripts/`：静态站点构建、校验、本地预览与自动化同步脚本
  - `scripts/build.mjs`：将 Markdown 与 Nunjucks 模板构建至 `dist/`
  - `scripts/check.mjs`：校验源码树无手写 HTML、JS 模块语法、Markdown front matter 与内部资源链接
  - `scripts/preview.mjs`：构建并在 `/website/` 路径下提供本地预览服务
  - `scripts/lib/news.mjs`、`scripts/lib/zephyr-digests.mjs`：新闻与会议纪要 Markdown 解析与校验模块
  - `scripts/sync-zephyr-arch-wg.mjs`：优先解析 Zoom 录屏语音转写与聊天记录（并交叉参考官方 Google Docs 纪要与 GitHub PR 元数据），生成 `meetings/zephyr/YYYY-MM-DD.md`
- `tests/`：构建流水线与同步脚本测试（`tests/build-site.test.mjs`、`tests/sync-zephyr-arch-wg.test.mjs`）
- `.github/workflows/`：
  - `ci.yml`：Pull Request 与主干分支自动执行测试、校验与构建
  - `pages.yml`：主干分支变更时构建 `dist/` 并发布至 GitHub Pages
  - `sync-zephyr-arch-wg.yml`：每周五定时汇总 Zephyr Arch WG 纪要为 Markdown 并发起 PR
- `CONTRIBUTE.md`：原子化提交与 DCO 贡献规范

## 新增内容说明

所有新增新闻或会议纪要均以纯 Markdown 编写，仓库不提交构建生成的 HTML 文件：

- 新增社区新闻：在 `news/` 下新增 `YYYY-MM-DD-<slug>.md`，配图放入 `assets/news/` 或 `assets/partners/`。
- 新增 Zephyr 会议纪要：在 `meetings/zephyr/` 下新增 `YYYY-MM-DD.md`（或由机器人自动同步生成）。
- 修改后执行 `npm test && npm run check` 验证，GitHub Pages 部署时会自动将 `dist/` 发布到线上。

## Zephyr Arch WG 会议纪要自动同步

`.github/workflows/sync-zephyr-arch-wg.yml` 每周五北京时间 10:17（UTC 02:17）自动运行，也支持在 GitHub Actions 中手动触发（可指定 `dates`、`lookback_days`、`max_meetings`、`force` 与 `dry_run`）。每次同步会优先读取 Zoom 云端录屏的公开语音转写（Transcript）与会议室聊天记录（Chat），结合官方 Google Docs 纪要与 GitHub PR 信息生成 `meetings/zephyr/YYYY-MM-DD.md`，并自动提交包含核心结论摘要（TL;DR）的 Pull Request。

启用前需在仓库 **Settings -> Secrets and variables -> Actions** 完成配置：

1. **Secrets**（任选其一）：配置 `DEEPSEEK_API_KEY`（或 `LLM_API_KEY` / `OPENAI_API_KEY`）。
2. **Variables**（可选）：
   - `LLM_API_BASE`：默认 `https://api.deepseek.com/v1`（支持任意 OpenAI 兼容接口）
   - `LLM_MODEL`：默认 `deepseek-chat`
3. **Workflow permissions**：开启 `Allow GitHub Actions to create and approve pull requests`。

本地调试与校验命令：

```bash
npm test
node scripts/sync-zephyr-arch-wg.mjs --verify
node scripts/sync-zephyr-arch-wg.mjs --dry-run
```

## 许可说明

网站代码采用 [MIT License](LICENSE)；`assets/mascot/` 中的 MissionHub 娘官方形象资源源自 [missionhub-oss/mascot](https://github.com/missionhub-oss/mascot)，遵循 Apache License 2.0，详见 [NOTICE](NOTICE)。
