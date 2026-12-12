# Zephyr Architecture WG 会议整理（Markdown 源文件）

本目录存放 Zephyr Architecture Working Group 每周二、周四例会的中英双语整理源文件（`YYYY-MM-DD.md`）。构建脚本 `scripts/build.mjs` 会自动解析本目录下所有日期命名的 Markdown 文件，生成 `/meetings/zephyr/` 列表页（含中英文切换、搜索与分页）以及 `/meetings/zephyr/YYYY-MM-DD/` 详情页。

新增或通过自动化工作流同步会议纪要时，只需提交对应的 `YYYY-MM-DD.md` 文件，请勿手工提交生成的 HTML。

## Front Matter 字段说明

```yaml
---
date: "2026-12-10"
session_zh: "周四场"
session_en: "Thursday Session"
time_zh: "UTC 13:00–14:00（北京时间 21:00–22:00）"
title_zh: "中文标题"
title_en: "English title for the English digest tab"
description_zh: "页面 SEO 摘要"
agenda_label: "Groups.io #10397"
agenda_url: "https://lists.zephyrproject.org/g/devel/message/10397"
recording_url: "https://zoom.us/rec/share/..."
docs_url: "https://docs.google.com/document/d/1lv-8B5QE2m4FjBcvfqAXFIgQfW5oz6306zJ7GIZIWCk/edit"
search_zh: "中文检索关键词与 PR 编号"
search_en: "English search keywords and PR numbers"
highlights:
  - label: "核心结论一"
    text: "结论说明（支持行内 Markdown 链接与 `code`）"
---
```

正文使用标准 Markdown（`##` 议题标题、`###` 小节标题、列表与段落）。紧跟在 `##` 标题后、每条仅包含一个外部链接的无序列表会自动渲染为关联 PR/议题标签行。
