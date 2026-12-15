# Repository Guidelines

## 项目结构

`sync-npm-packages` 将已发布的 npm 包同步到 `npmmirror` 或自定义镜像。

- `src/cli.ts` 解析命令行参数，`src/index.ts` 导出公共 API。
- `src/config.ts` 读取 `sync.config.*` 或 `.syncrc.json`。命令行参数覆盖配置文件中的同名选项。
- `src/core.ts` 负责查找包、控制并发和重试，`src/transport.ts` 构造并发送 HTTPS 请求。
- 修改公共配置项时，同时检查 `src/types.ts`、`schemas/syncrc.json`、`README.md` 和 `docs/EXAMPLES.md`。

## 安装、构建与本地运行

使用 Node.js LTS 和 `package.json` 指定的 pnpm 版本。

| 命令                                    | 用途                                             |
| --------------------------------------- | ------------------------------------------------ |
| `pnpm install --frozen-lockfile`        | 按锁文件安装依赖                                 |
| `pnpm run build`                        | 用 tsdown 构建 CLI、库和类型声明，输出到 `dist/` |
| `pnpm run dev`                          | 监听源码变化并重新构建                           |
| `node bin.mjs --target npmmirror --dry` | 构建后预览待同步的包，跳过同步请求               |
| `pnpm run format:check`                 | 使用 Oxfmt 检查格式                              |
| `pnpm run lint`                         | 使用 Oxlint 检查代码                             |
| `pnpm run typecheck`                    | 使用 TypeScript 检查类型                         |

直接执行类型检查脚本或 TypeScript 编译器命令，保留原始输出和退出状态。

## 代码风格与命名

使用 TypeScript 严格模式和 ES 模块，用 `import type` 导入类型。函数和变量采用 `camelCase`，类型和接口采用 `PascalCase`，模块级常量采用 `UPPER_SNAKE_CASE`。命令行选项使用连字符，例如 `--retry-delay` 对应配置项 `retryDelay`。

使用两个空格缩进、LF 换行、单引号和尾随逗号，省略行末分号。运行 `pnpm run format` 统一格式。

## 测试

Vitest 测试文件按 `tests/<模块名>.test.ts` 命名。用 `pnpm test` 运行全部测试，用 `pnpm test tests/core.test.ts` 单独测试核心逻辑。

项目未设置覆盖率阈值。行为变更需覆盖正常和异常分支。在 `beforeEach` 中创建临时工作区，在 `afterEach` 中清理。新增网络测试时模拟镜像响应。

## 提交与拉取请求

提交摘要使用英文祈使句，如 `feat: support custom sync target`。依赖更新可用 `chore(deps):`，破坏性变更在类型后加 `!`，如 `feat!:`。

向 `main` 提交拉取请求时，说明行为变化和验证结果，附上相关议题链接。CLI 输出有变化时附上示例。CI 检查格式、代码、类型和构建，提交前另行运行 `pnpm test`。
