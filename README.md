# lloom Preview

按 .lloom 设计稿组织组件验收。Host 生成设计参考图、收集实现截图与行为结果，并生成逐状态报告。React 和 Vue 使用 Web Runner，其他技术栈可实现相同的通信协议。

- [逐组件验收与命令](docs/gallery/preview.md)
- [Runner v1 协议](docs/gallery/runner.md)

```sh
pnpm install --frozen-lockfile
pnpm run build
pnpm run typecheck
```

packages/preview 提供组件索引和绑定契约，preview-runner 负责编排和报告，preview-web 提供浏览器运行能力，preview-react 和 preview-vue 提供框架入口。
