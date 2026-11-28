# yefan · open-source tools

[![linksentry](https://github.com/yefan9527/yefan/actions/workflows/linksentry.yml/badge.svg)](https://github.com/yefan9527/yefan/actions/workflows/linksentry.yml)
[![imagediet](https://github.com/yefan9527/yefan/actions/workflows/imagediet.yml/badge.svg)](https://github.com/yefan9527/yefan/actions/workflows/imagediet.yml)
[![csv-cleanroom](https://github.com/yefan9527/yefan/actions/workflows/csv-cleanroom.yml/badge.svg)](https://github.com/yefan9527/yefan/actions/workflows/csv-cleanroom.yml)

A monorepo of three small, independent tools. Each one lives in its own folder with its own
dependencies, tests, changelog, license and CI workflow — you can use, install or fork any one
of them without the others.

| Project | What it does | Stack | Try it | Release |
|---|---|---|---|---|
| [**LinkSentry**](./linksentry) | Finds broken links, missing files and dead heading anchors in Markdown docs. Runs locally or in GitHub Actions. | Python 3.11+, httpx, rich | `pip install "git+https://github.com/yefan9527/yefan.git#subdirectory=linksentry"` | [linksentry-v1.0.0](https://github.com/yefan9527/yefan/releases/tag/linksentry-v1.0.0) |
| [**ImageDiet**](./imagediet) | Compresses, resizes and converts JPG / PNG / WebP images entirely in the browser and strips EXIF. | TypeScript, React, Vite, WebAssembly codecs | [Live demo](https://yefan9527.github.io/yefan/imagediet/) | [imagediet-v1.0.0](https://github.com/yefan9527/yefan/releases/tag/imagediet-v1.0.0) |
| [**CSV Cleanroom**](./csv-cleanroom) | Cleans CSV files locally: dedupe, blank rows/columns, header cleanup, trimming, filters, delete rules, export. Handles 100 MB+ files in a Web Worker. | TypeScript, React, Vite, PapaParse | [Live demo](https://yefan9527.github.io/yefan/csv-cleanroom/) | [csv-cleanroom-v1.0.0](https://github.com/yefan9527/yefan/releases/tag/csv-cleanroom-v1.0.0) |

The two web apps never upload your files: there is no backend, and each build ships a
Content-Security-Policy that blocks connections to other origins.

## Repository layout

```
.
├── linksentry/        Python CLI  (pyproject.toml, src/, tests/, docs/, examples/)
├── imagediet/         Web app     (package.json, src/, tests/, docs/screenshots/)
├── csv-cleanroom/     Web app     (package.json, src/, tests/, docs/screenshots/, examples/)
├── pages/             Landing page for GitHub Pages
└── .github/workflows/
    ├── linksentry.yml      runs only when linksentry/** changes
    ├── imagediet.yml       runs only when imagediet/** changes
    ├── csv-cleanroom.yml   runs only when csv-cleanroom/** changes
    └── pages.yml           builds both web apps and publishes them to GitHub Pages
```

## Versioning

Each project is versioned on its own, with tags prefixed by the project name:
`linksentry-vX.Y.Z`, `imagediet-vX.Y.Z`, `csv-cleanroom-vX.Y.Z`. See each project's `CHANGELOG.md`.

## Contributing

Issues and pull requests are welcome. Please read the `CONTRIBUTING.md` inside the project you
want to work on, and mention the project name in the issue or PR title (e.g. `[imagediet] ...`).

## License

All three projects are released under the [MIT License](./linksentry/LICENSE); each folder contains its own copy.

---

## 中文说明

这是一个包含三个独立开源工具的 Monorepo，每个项目都有自己的依赖、测试、更新日志、许可证和 CI：

- **LinkSentry**：检查 Markdown 文档中的失效链接、缺失文件和失效标题锚点，可在本地或 GitHub Actions 中运行。
- **ImageDiet**：在浏览器本地压缩、缩放和转换 JPG / PNG / WebP 图片，并清除 EXIF 信息。[在线使用](https://yefan9527.github.io/yefan/imagediet/)
- **CSV Cleanroom**：在浏览器本地清理 CSV 数据（去重、删空行空列、整理表头、筛选、自定义删除规则、导出），支持大文件。[在线使用](https://yefan9527.github.io/yefan/csv-cleanroom/)

两个 Web 应用都不会上传你的文件。各项目的安装和使用说明见对应目录下的 README。
