# slapps builder

slapps builder 是基于 [Open Builder v2.0.0](https://github.com/Amery2010/open-builder/tree/174bcf7341a65101f7cdc97ff6fd386dd50ade4c) 的开源 AI 静态应用与浏览器游戏构建工具。使用 Node.js 24 或 25 及 pnpm 11。

```bash
pnpm install --frozen-lockfile
pnpm dev
```

打开 [Builder](http://localhost:53193)。静态运行服务使用独立的回环地址 `http://127.0.0.1:53194`。按 Ctrl+C 停止两个服务。通过 `SLAPPS_BUILDER_PORT` 和 `SLAPPS_RUNTIME_PORT` 可修改端口。

支持 HTML、CSS、原生 JavaScript、JSON 及本地资源。可使用 CodeMirror 编辑，导入 ZIP 或文件夹，导出源文件并恢复历史版本。模型设置支持 OpenAI、Anthropic、Google Gemini 及 OpenAI 兼容 API。

[English](README.md) · [Русский](README.ru.md) · [许可证](LICENSE)
