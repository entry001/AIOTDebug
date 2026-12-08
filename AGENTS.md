<!-- TRELLIS:START -->
# Trellis Instructions

These instructions are for AI assistants working in this project.

This project is managed by Trellis. The working knowledge you need lives under `.trellis/`:

- `.trellis/workflow.md` — development phases, when to create tasks, skill routing
- `.trellis/spec/` — package- and layer-scoped coding guidelines (read before writing code in a given layer)
- `.trellis/workspace/` — per-developer journals and session traces
- `.trellis/tasks/` — active and archived tasks (PRDs, research, jsonl context)

If a Trellis command is available on your platform (e.g. `/trellis:finish-work`, `/trellis:continue`), prefer it over manual steps. Not every platform exposes every command.

If you're using Codex or another agent-capable tool, additional project-scoped helpers may live in:
- `.agents/skills/` — reusable Trellis skills
- `.codex/agents/` — optional custom subagents

Managed by Trellis. Edits outside this block are preserved; edits inside may be overwritten by a future `trellis update`.

<!-- TRELLIS:END -->

# 桌面端 UI 验证（CDP）

改动桌面端界面或运行行为后，用 `apps/desktop/scripts/cdp-verify.mjs` 做真实运行验证：它通过 Chrome DevTools Protocol 拉起程序，截取界面，收集运行日志，并检查页面内容。需要 Node.js 22 或更高版本（脚本用到内置 `WebSocket`）。

## 命令

在仓库根目录执行，`--` 后面是脚本参数：

```bash
npm run verify:ui                          # 开发模式，electron-vite dev（需先 npm install）
npm run verify:ui -- --mode packaged       # 安装包模式，使用 apps/desktop/release/win-unpacked/AIOTDebug.exe
npm run verify:ui -- --help                # 查看全部参数
```

- 开发模式验证当前源码。安装包模式验证已打好的包，先执行 `npm run pack`，否则会提示找不到目录包。
- 默认检查页面含「AIOT 调试工作站」「连接中心」「新建会话」。界面文案改了，用 `--expect` 重新指定，或用 `--no-expect` 跳过。
- 成功退出码为 0，失败为 1。失败时仍会尽量留下截图和日志。

## 常用参数

| 参数 | 作用 |
| --- | --- |
| `--expect <文字>` | 页面可见文字必须包含，可重复 |
| `--assert <表达式>` | 在页面里执行，结果必须是 `true`，可重复 |
| `--eval <表达式>` | 在页面里执行，把结果写入日志，可重复 |
| `--log-has <文字>` / `--log-lacks <文字>` | 运行日志必须包含 / 不能包含，可重复 |
| `--fail-on-exception` | 页面出现未捕获异常即判定失败 |
| `--timeout <秒>` | 等待界面就绪的上限，默认 90 |
| `--port <端口>` | 指定调试端口，默认自动选空闲端口 |
| `--out <目录>` | 指定输出目录 |
| `--keep` | 检查后保持程序打开，Ctrl+C 结束 |

示例：

```bash
npm run verify:ui -- --mode packaged --fail-on-exception --expect 开源组件 --assert "document.body.innerText.includes('串口')" --log-has "DevTools listening"
```

## 输出

输出在 `apps/desktop/test-results/<时间>/`，该目录已被 `.gitignore` 忽略：

- `ui.png`：页面截图。用 Read 工具读取图片，直接核对界面。
- `run.log`：主进程 stdout/stderr、页面 `console.*`、未捕获异常（`[exception]`）、`--eval` 结果，每行带来源前缀。
- `report.json`：是否通过、每项检查结果、异常列表和文件路径。

## 注意

- 脚本使用临时的 `--user-data-dir`，结束后删除，不污染本机真实的用户数据，也不会读到已保存的设置。
- 截图来自页面本身，不要求窗口在前台。
- 脚本结束时会结束整个进程树。`--keep` 模式下用 Ctrl+C 退出，不要直接关终端，否则 Electron 进程会残留。
- 只能验证页面渲染和页面里能执行的逻辑。系统对话框（打开、保存工程）和真实串口、网络连接不在它的覆盖范围，需要另行验证。
- 需要点击等交互时，用 `--eval` 在页面里调用 DOM（例如 `document.querySelector(...).click()`），再用 `--assert` 检查结果。脚本的执行顺序是：先检查 `--expect`，再依次执行 `--eval`、`--assert`，最后检查日志。所以点击之后的结果不能用 `--expect` 检查。`--assert` 表达式支持 `await`，可以在里面等一会儿再读页面。
- 脚本目前只做拉起、截图、读日志和断言。复杂的多步骤交互场景要先在这个脚本上扩展，不要另写一套启动逻辑。
