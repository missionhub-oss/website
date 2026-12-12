# 社区新闻（Markdown 源文件）

本目录存放 MissionHub 开源社区官网的新闻稿源文件。构建脚本 `scripts/build.mjs` 会自动解析本目录下的 `YYYY-MM-DD-<slug>.md` 并生成 `/news/` 列表页与 `/news/<slug>/` 详情页，请勿手工提交生成的 HTML 文件。

## Front Matter 字段说明

```yaml
---
title: "新闻标题"
summary: "一句话摘要（用于列表卡片与 meta description）"
category: community # community（社区活动）或 partner（合作伙伴）
date: "2026-12-08"
published_at: "2026-12-08"
cover: "../assets/news/example.webp" # 指向 assets/ 下的真实图片
cover_alt: "封面图片说明"
featured: false # 可选，设为 true 置顶展示为头条
partner: whulug # 当 category 为 partner 时填写合作伙伴标识
joined_at: "2026-12-08T22:23:51+08:00" # 可选，合作伙伴加入时间
---
```

## 本地验证

```bash
npm run check
npm run build
npm run preview
```
