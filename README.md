# DSH 上下文安全工具包

这是三个互相独立的 DeepSeek Harness（DSH）插件：一个负责**给 DSH 数据拍快照并在需要时回滚**，一个负责**把会话的完整原始上下文持续归档下来，压缩以后仍有原文可查**，还有一个负责**把 DSH 的程序、任务栏、托盘和快捷方式图标换成你喜欢的图标**。

## DSH 版本支持

**已支持新版 DSH 0.4。** 本仓库当前版本已在 **DSH `0.3.0-rc.5` 和 `0.4.0-rc.1`** 上验证，三个插件的 `engines.dsh` 均为 `^0.3.0-rc.5 || ^0.4.0-rc.1`，同一套代码同时兼容两个版本线。

- `dsh-snapshot-history` 1.2.0：新快照会记录 DSH 版本及 workspace/schedule 存储版本；会把“新版本快照恢复到旧版 DSH”的降级读坏风险拦在恢复之前。
- `dsh-context-archive` 1.1.0：兼容 0.4 的会话事件与存储；原始事件会继续完整归档，包含 0.4 新增的 `environment/change` 事件。
- `dsh-icon-theme` 1.1.0：兼容 0.4 的 Host/Client API；DSH 更新后若旧图标备份不再属于当前程序，会标记 `backup-stale` 并禁止误恢复降级，重新应用即可归档旧备份并建立新基线。

## 主要解决什么问题

- **怕会话、设置或历史记录丢失：** `dsh-snapshot-history` 可以先把整个 DSH 数据目录保存成快照。误删、改错配置、装坏插件之后，可以整体回到当时的状态。
- **DSH 意外卡死、页面打不开时怎么救：** 这个插件不只是 DSH 侧边栏里的一个页面。它还带一个**独立的《大肥鱼快照管理器》窗口**，以及桌面快捷方式 **《回滚大肥鱼快照》**。双击快捷方式直接打开独立窗口，不经过 DSH 的 Web 页面，也不要求 DSH 已经正常运行；它直接读取快照文件，选择一份快照，确认后可以关闭卡死的 DSH、恢复数据并重新打开。它解决的是“DSH 已经打不开，但还得有个可用的入口把会话救回来”的情况。
- **上下文被压缩后，原始细节看不到了：** `dsh-context-archive` 在 DSH 每轮结束时把该会话的完整原始事件同步到本地，并在每次压缩开始、总结还没写入之前冻结一份“压缩前检查点”。因此上下文压缩后仍保留着未压缩的原始上下文，可以按摘要、索引、对话原文逐层回查。
- **想换掉 DSH 自带的图标：** `dsh-icon-theme` 在 DSH 里提供一个“图标主题”页面。选择一个本地 `.ico` 上传并应用，它会改程序本体图标（窗口、Alt-Tab、任务栏）、托盘图标，以及指向当前 DSH 的桌面和开始菜单快捷方式；首次应用前会自动备份，支持恢复。

| 子包 | 作用 | 适合谁 |
| --- | --- | --- |
| [`packages/dsh-snapshot-history`](packages/dsh-snapshot-history) | DSH 里的“快照历史”页面：查看各份本地整库快照、展开快照内保存的会话、创建快照、确认后回滚。 | 准备改配置、换模型、装插件，或者怕把 DSH 改坏，想留一个可以整体退回去的点。 |
| [`packages/dsh-context-archive`](packages/dsh-context-archive) | Host 端自动上下文归档：每轮结束增量同步完整原始事件，并在每次压缩开始时先冻结一份压缩前原文。 | 长会话经过上下文压缩后，还想保留和回查压缩前细节的人。 |
| [`packages/dsh-icon-theme`](packages/dsh-icon-theme) | DSH 的“图标主题”页面：上传 `.ico`，统一替换程序、任务栏、托盘和 DSH 快捷方式图标。 | 想自定义 DSH 图标、又不想手动改程序资源的人。 |

三个子包各自有独立的 `package.json`、`dsh.bundle` 清单、README、MIT 许可和测试，可以分别安装；运行时不依赖第三方 npm 包（图标主题包内置开源的 rcedit 工具）。

## 一、`dsh-snapshot-history`：快照历史与回滚

在 DSH 左侧栏加入常驻的 **“快照历史”** 页面，直接管理本地整库快照：

- 按时间线列出快照，显示备注名、创建时间、大小、会话数量，以及自动回滚备份等类型。
- 展开一份快照，可以查看它保存了哪些会话标题和最后活动时间，不再只靠难认的快照名。
- **创建快照**：可以留空或填一条中文备注名，创建时不需要关闭 DSH；新快照默认保存整个 DSH home。
- **回滚**：输入 `ROLLBACK` 并明确确认后才会开始。回滚前会自动再保存一份 `pre-restore` 快照，所以仍可再回退到回滚前的状态。
- 快照脚本 `bin/snapshot.ps1`、回滚启动脚本、界面和 Host 路由都一起打包；默认快照目录是当前用户目录下的 `.dsh-snapshots`。

### 桌面快捷方式《回滚大肥鱼快照》

作者自用的桌面快捷方式叫《回滚大肥鱼快照》，它启动的就是包内的独立窗口 `bin/snapshot-manager.ps1`（窗口标题《大肥鱼快照管理器》）。**它不是普通的“打开 DSH 页面”快捷方式**：

- 直接读写快照目录，不依赖 DSH 的界面或服务在运行。
- 左侧是历史版本，可以看每份快照里的会话标题和最后活动时间。
- 可以在窗口里创建新快照、删除旧快照、确认后回滚。
- 回滚前会自动保存 `pre-restore` 备份；如果 DSH 正在运行或卡死，会在用户确认后关闭它，恢复完成后再尝试重新打开。
- 也可以用它创建一个同名快捷方式；名称、桌面位置可改。只需要 PowerShell，双击后出现的是独立窗口，不是黑框命令行菜单。

生成这个快捷方式：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\bin\create-desktop-shortcut.ps1
```

默认名就是 **回滚大肥鱼快照**；传 `-Name "DSH 快照管理器"` 可以换成别的名字。窗口默认使用 `%USERPROFILE%\.dsh-snapshots`；要管理别的目录，设置 `DSH_SNAPSHOT_ROOT`。如果 DSH 没在运行，还希望回滚后自动重开，需要把 `DSH_EXE` 设为 DSH 主程序的绝对路径；DSH 正在运行时窗口会自动识别它的可执行文件。

**注意：仅支持 Windows。** 回滚会用所选快照替换整个 DSH 数据目录（会话、设置、插件、用量记录都会回退到当时），并关闭、重开 DSH。快照里可能包含聊天记录、凭据和 token，只能放本地妥善保存，不要上传或公开分享。完整参数、路径配置和安全限制见 [该子包的中文 README](packages/dsh-snapshot-history/README.zh-CN.md)。

## 二、`dsh-context-archive`：上下文增量归档

一个只运行在 DSH Host 端的插件。它通过 DSH 正常的会话事件读取内容，在自己的归档目录里维护一份本地、可读、保留原文的上下文副本：

- **每轮结束**（`turn/end`）：把该会话最新的事件快照同步进本地档案。
- **每次压缩开始**（`compaction/start`）：立刻抓取压缩前的事件快照，并额外保存一份 `checkpoints/pre-compaction-<seq>.jsonl.zstd`，那是总结和替换事件出现之前的原始上下文。
- **压缩结束**（`compaction/end`）：再同步一次，记录压缩后的状态。
- 每份档案包含：未压缩原始事件（明文/zstd）、逐轮索引、可读的可见对话全文、最近变化摘要、每次同步的状态和文件哈希。

它**不会主动触发压缩，不会修改会话内容，也不会往模型上下文里注入东西**。默认归档目录是当前用户目录下的 `.dsh-context-archives`，可用 `DSH_CONTEXT_ARCHIVE_ROOT` 改位置，用 `DSH_CONTEXT_ARCHIVE_SESSIONS` 只归档指定会话；不设置时自动归档活跃会话。原文可能包含完整对话、工具输出、推理内容和敏感信息，请把这个目录也当作隐私数据保管。完整说明、归档文件布局和测试见 [该子包的 README](packages/dsh-context-archive/README.md)。

## 三、`dsh-icon-theme`：自定义 DSH 图标

在 DSH 侧栏加入 **“图标主题”** 页面，把一套 `.ico` 图标统一应用到 DSH：

- 在页面里选择一个 `.ico` 文件（单个，最大 1 MiB，建议包含 256 × 256 图像），确认后点击“应用图标”。
- 首次应用时自动备份原程序、`resources\tray.ico`、`resources\icon.png` 和指向当前 DSH 的桌面/开始菜单快捷方式；之后可在页面里点“恢复默认图标”恢复首次应用前的状态。
- 更新 `DeepSeek Harness.exe` 的程序图标、托盘/对话框图标、关于窗口使用的 PNG，并只改指向当前 DSH 的快捷方式；不改其他程序的快捷方式，也不会上传文件。
- 应用后需要**完全退出并重新打开 DSH**，运行中的窗口/任务栏/托盘才会加载新图标。

**仅支持 Windows x64 的已安装桌面版 DSH。** 修改程序本体图标会使原数字签名失效，Windows 可能显示“未知发布者”；DSH 更新或覆盖安装也可能换回旧图标。插件只能恢复首次应用前备份的状态，不保证是出厂图标；请先看清页面上的提示。源码、配置和限制见 [该子包 README](packages/dsh-icon-theme/README.md)。

## 三者怎么配合

DSH 的上下文压缩只是让模型眼前看到更短的摘要，原始事件仍留在日志里。`dsh-context-archive` 把原始上下文持续抄成层层可读的文件，供事后检索；`dsh-snapshot-history` 则是在改动 DSH 本身之前拍下整库快照，一旦改坏了，可以连人带配置整体回滚；`dsh-icon-theme` 负责视觉个性化。它们解决的问题不同，可以只装其中一个，也可以同时使用。

## 开发与测试

```powershell
cd packages/dsh-snapshot-history
npm test

cd ../dsh-context-archive
node --test test/archive.test.js

cd ../dsh-icon-theme
npm test
```

- 快照回滚包：仅支持 Windows（Windows PowerShell 5.1、`robocopy.exe`、CIM 进程信息），要求在 `^0.3.0-rc.5` 的 DSH 上使用。
- 上下文归档包：要求 DSH `^0.3.0-rc.5`，运行环境需支持内置 zstd 的 Node（`>=22.15.0`）；无第三方依赖、无构建步骤、无网络请求。
- 图标主题包：仅 Windows x64 桌面版；内置 rcedit 5.0.2（MIT），会修改 DSH 程序、资源和快捷方式。同样只做本地操作。
- 三个包都没有遥测。

## 许可与声明

MIT，见 [LICENSE](LICENSE)。本项目与 DeepSeek 官方无关，使用前请自行备份重要数据并阅读各子包的安全说明。
