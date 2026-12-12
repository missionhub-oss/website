# Contributing to MissionHub Website

欢迎参与 MissionHub 开源社区官网的开发与维护。为保证提交历史清晰、可审查且易于追溯，所有提交均需遵守以下规范。

## 原子化补丁原则

- 每个提交只做一件独立且完整的改动（例如：模板调整、样式更新、新闻或会议 Markdown 新增、构建脚本或工作流配置分别提交）。
- 避免将无关重构、格式化与功能修改混入同一提交。
- 仓库只维护源码（`site/`、`news/*.md`、`meetings/zephyr/*.md`、`scripts/`、`assets/`），不提交构建产物 `dist/` 或手工生成的 HTML 文件。
- 每个提交都应通过 `npm test && npm run check`，不引入损坏的相对路径或脚本语法错误。

## 提交信息格式

提交信息由标题行、空行、正文与 DCO 签名行组成：

```text
<module>: <subject>

<commit body wrapped at 72 characters per line>

Signed-off-by: Your Name <your.email@example.com>
```

### 标题行规则

- 格式固定为 `<module>: <subject>`，冒号后保留一个半角空格。
- 常用模块名：
  - `site`：`site/templates/`、`site/styles/`、`site/scripts/`、`site/data/` 下的前端模板、样式、交互与数据变更
  - `news`：`news/*.md` 社区新闻变更
  - `meetings`：`meetings/zephyr/*.md` 会议纪要与会议内容变更
  - `scripts`：`scripts/` 与 `tests/` 下的构建、校验与同步工具变更
  - `assets`：`assets/` 下的图标、伙伴徽标、新闻配图与吉祥物资源变更
  - `docs`：`README.md`、`CONTRIBUTE.md`、`NOTICE` 等文档变更
  - `ci`：`.github/workflows/` 下的自动化与部署配置变更
- `<subject>` 使用简洁祈使句概括改动内容，首字母小写，末尾不加句号，整行不超过 72 个字符。

### 正文规则

- 标题行后空一行再写正文（Commit Body），说明改动背景、核心内容及影响范围。
- 正文每一行长度严格不超过 **72 个字符**（包含英文字符与空格，中文按字符宽度适度提前折行）。

### DCO 签名

本仓库启用 Developer Certificate of Origin（DCO），每个提交末尾必须包含提交者本人的签名行：

```bash
git commit -s
```

提交信息末尾格式示例：

```text
Signed-off-by: Your Name <your.email@example.com>
```

请勿在提交信息中添加 `Co-Authored-By` 或自动生成工具标识。

### 完整示例

```text
news: add Sipeed partner announcement

Add Markdown announcement for Sipeed joining MFCP along with its SVG
logo asset and verify full static site generation.

Signed-off-by: Chao Liu <chao.liu@processmission.com>
```

## 提交前检查

1. 安装依赖并运行测试与全站校验：
   ```bash
   npm ci
   npm test
   npm run check
   ```
2. 启动本地预览并检查首页、会议、课程、新闻与吉祥物页面的加载、中英文切换及响应式排版：
   ```bash
   npm run preview
   ```
3. 确认所有相对路径资源在 `/website/` 子路径下均可正常加载。
