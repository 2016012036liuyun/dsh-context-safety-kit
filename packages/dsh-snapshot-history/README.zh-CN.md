# 快照历史

`dsh-snapshot-history` 在 DSH 左侧栏添加常驻的 **快照历史** 页面：按时间线查看本地 DSH 数据快照，展开查看快照内保存的会话，按需新建快照，并在明确确认后回滚。

[English](README.md) | 简体中文

> **仅支持 Windows。** 回滚具有破坏性：会替换整个 DSH 数据目录，关闭并重新打开 DSH，并撤销所选快照之后产生的全部会话、设置和用量记录。快照包含隐私数据，也可能包含凭据，请只保存在本地，不要上传或公开分享。

## 功能

- **时间线：** 展示已配置快照目录中的全部快照，按创建时间倒序排列，显示备注名、创建时间、总大小、会话数量，并标记自动回滚备份、基线快照、清单损坏以及新创建的快照。
- **会话预览：** 展开任意快照，查看其中保存的会话标题、子代理标签和最后活动时间。优先读取投影缓存中的元数据；缓存没有标题时才读取该会话的压缩日志。
- **创建快照：** 可填写一条不超过 80 个字符的单行备注（支持中文），创建期间不关闭 DSH。英文界面留空时使用 `Manual snapshot`，中文界面留空时使用“手动快照”。快照写入已配置的快照目录。
- **回滚：** 选择可回滚的快照，输入 `ROLLBACK` 并确认。只点击不会启动回滚。

## 主要解决的问题与独立快捷方式

这个插件首先解决**会话或数据丢失**：误删、改错配置、装坏插件之前先保存整库快照，之后可以整体恢复。它也解决 **DSH 意外卡死、页面打不开时无处可回滚**的问题：如果 DSH 的侧边栏页面本身进不去，仍然可以从独立窗口直接操作快照文件。

包内附带的独立窗口 `bin/snapshot-manager.ps1`（《大肥鱼快照管理器》）不调用 DSH 的 Host API，也不需要 DSH 页面先能打开。它可以直接查看历史快照及其中保存的会话、创建快照、删除快照、确认回滚；DSH 正在运行或卡死时，可在确认后先关闭它，恢复数据，再重新打开。

作者自用、也已经发给用户的桌面快捷方式叫 **《回滚大肥鱼快照》**。这个快捷方式解决的是“DSH 已经打不开，但我还要能从桌面把会话救回来”：双击它会直接打开独立窗口，不先启动 DSH，也不显示黑框命令行菜单。它只打开管理器，**不会自动回滚**；真正回滚还要在窗口里选快照并确认。

如果换了机器或想重新创建同名快捷方式，运行：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\bin\create-desktop-shortcut.ps1
```

默认名称就是“回滚大肥鱼快照”，可用 `-Name` 改成别的名字。独立窗口默认使用 `%USERPROFILE%\.dsh-snapshots`，可用 `DSH_SNAPSHOT_ROOT` 指定已存在的快照库。如果 DSH 没有在运行、但希望恢复后自动重新打开它，需要设置 `DSH_EXE` 为 DSH 主程序的绝对路径；DSH 正在运行时窗口会自动从进程读取这个路径。

## 运行要求

- Windows，带 Windows PowerShell 5.1（`powershell.exe`）、Windows Management Instrumentation（`Get-CimInstance`）和系统自带的 `robocopy.exe`。
- DSH 支持 `package.json` 中声明的 `engines.dsh` 范围（`^0.3.0-rc.5 || ^0.4.0-rc.1`）。本次内部兼容构建针对 0.3.0-rc.5 和 0.4.0-rc.1；其他版本仍未测试。
- 没有第三方 npm 依赖，也没有安装脚本，只使用 Node 内置模块和 Windows PowerShell。

## 安装

包发布到 npm 后，在 DSH 的插件管理器中安装包名 `dsh-snapshot-history`：打开 **插件**，按包名添加 npm 包。使用仓库源码时，把本目录（`packages/dsh-snapshot-history`）作为本地插件目录添加到同一个插件管理器。

这是一个自包含的 DSH bundle，Host 入口、Web 客户端、语言资源、图标、回滚启动器和 `snapshot.ps1` 都在包内。不要手工把文件复制进 DSH profile，也不要用这些脚本执行安装。安装后如果左侧栏没有立即出现入口，请新开一个会话。

架构、路由、安全校验和命令行参数见 [docs/DETAIL.md](docs/DETAIL.md)。

## 默认路径

| 内容 | 默认值 | 覆盖方式 |
| --- | --- | --- |
| DSH 数据目录（被备份和恢复的 DSH home） | `%USERPROFILE%\.dsh` | 环境变量 `DSH_HOME`，或脚本参数 `-DshHome <绝对路径>` |
| 快照目录（快照库） | `%USERPROFILE%\.dsh-snapshots` | 环境变量 `DSH_SNAPSHOT_ROOT`，或脚本参数 `-SnapshotRoot <绝对路径>` |
| 回滚使用的快照脚本 | 包内 `bin\snapshot.ps1` | `createSnapshotHistory` 的 `scriptPath` 选项（嵌入和测试用） |
| 回滚桥接脚本 | 包内 `launch-restore.ps1` | `createSnapshotHistory` 的 `launcherPath` 选项 |

`%USERPROFILE%` 从环境读取，缺失时回退到 Windows 的当前用户 shell 文件夹。包内没有任何机器专属盘符、用户名、安装目录或固定快照目录。

Host 在插件加载时解析默认值。若想更改默认位置，请在启动 DSH 的环境中设置 `DSH_HOME` 和/或 `DSH_SNAPSHOT_ROOT`。Host 会把这些值显式传给 `snapshot.ps1`，因此 Host 和脚本不会对快照目录或 DSH home 产生分歧。直接运行脚本时的优先级是：命令行参数、`DSH_SNAPSHOT_ROOT` / `DSH_HOME`、`%USERPROFILE%` 默认值。环境变量中的路径和命令行参数必须是绝对路径。

临时在另一个目录创建快照：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\bin\snapshot.ps1 new `
  -Label "before-upgrade" `
  -SnapshotRoot "D:\my-dsh-snapshots" `
  -DshHome "$env:USERPROFILE\.dsh"
```

不要把快照目录放在 DSH home 里，也不要把 DSH home 放在快照目录里。脚本会拒绝嵌套或重叠路径、磁盘根目录、用户目录本身、Windows 目录以及不安全的 `-Include` 路径。

## 创建快照

1. 在左侧栏打开 **快照历史**，点击 **创建快照**。
2. 可选填一条简短备注，然后确认。

Host 以隐藏子进程运行包内的 `snapshot.ps1 new` 并等待完成。同一时刻只允许一个创建任务，超时为 180 秒。备注名作为独立参数传递，不会拼入命令字符串。新快照完整备份当前 DSH home。**默认不备份额外目录**；只有在命令行显式使用 `-Include` 才会复制其他目录，界面不会自动添加。

每份新快照的清单还会记录创建时的 DSH 可执行文件版本，以及 workspace/schedule 存储版本。恢复前若发现快照来自更新的 DSH，或旧快照的 workspace 存储版本高于当前 DSH 能读取的版本，会在询问确认和关闭 DSH 之前直接拒绝。这是防止降级读坏数据的护栏，不是数据迁移。

`-Include` 是可重复的可选命令行参数，只接受绝对目录路径。只添加你确实希望一起复制的目录：回滚也会镜像恢复这些目录；如果某目录在快照中记录为“当时不存在”、但现在存在，回滚会删除它。磁盘根目录、用户目录本身或其父目录、DSH home、快照目录、包含上述路径的父目录，以及 Windows 系统目录都会被拒绝。旧个人脚本里的默认附加目录列表已经移除。

## 回滚到快照

在界面中选择可回滚的快照，输入大写的 `ROLLBACK`，然后点击确认。Host 在启动前会再次检查仅本机所有者（owner）权限和确认词。

确认后，包内启动器会：

1. 校验清单、快照目录名、清单记录的 DSH home，以及每一项附加目录路径和备份引用。
2. 在已配置的快照目录中，自动把当前状态保存为 `pre-restore-<快照ID>` 备份。所选快照记录过的附加目录也会按当前状态重新备份。
3. 用快照的 `dsh` 目录镜像覆盖已配置的 DSH home，快照之后新增的文件会从该数据目录中删除。
4. 镜像恢复快照时存在的附加目录；当时不存在但现在已经存在的附加目录会被删除。
5. 在 `<快照目录>\logs` 写一份简短恢复日志，并尝试重新打开 DSH。

**确认前请理解以下风险：**

- **整个 DSH home 会被替换。** 快照之后产生或修改的会话、设置、插件配置、保存的凭据和用量记录都会回退；DSH home 中不由 DSH 管理的文件同样会回退。
- **DSH 会被关闭并重新打开。** 当前页面会断开。关闭范围只限下文所述经过校验的 DSH 进程树，不会关闭其他应用。
- **自动 pre-restore 备份不等于你自己的备份。** 它写入同一个快照目录；磁盘已满或目录不可写时也会失败。如果 pre-restore 创建失败，恢复会在 DSH 已关闭后停止。
- **附加目录会扩大影响范围。** 只对能接受被替换的目录使用 `-Include`；不要把快照目录、整个用户目录或系统目录包含进去。
- **跨版本回滚只做保护，不等于可移植。** DSH 0.4 会改写 workspace/schedule 存储，并写入 0.3.0-rc.5 不认识的会话事件。新快照会记录运行时版本；没有版本元数据的旧快照会按 workspace 存储版本检查。较新的快照用于较旧的 DSH 会被拒绝；用较新的 DSH 恢复旧快照虽然可能由新版自动迁移，也仍应先在一次性测试数据上验证。
- **快照很敏感。** 其中可能有对话、API key、令牌、Cookie 等。请限制快照目录的访问权限，不要上传到网盘或公开仓库，不要附加到 issue 或发给他人。
- **回滚需要用户主动确认。** 单独运行命令行脚本时需输入 `ROLLBACK`（若 DSH 正在运行还需输入 `CLOSE`）。`-Unattended` 会跳过提示，只供可信自动化使用；包内启动器仅在 Host 已校验界面输入的确认词之后才传递它。

### 如何避免关闭或重开错误的目标

不会按进程显示名或窗口标题选择目标，也没有写死安装目录。插件 Host 会把自己的进程 PID、当前运行的可执行文件（`process.execPath`，除非用 `DSH_EXE` 覆盖）、DSH home 和快照目录传给包内启动器。`snapshot.ps1` 使用 Windows 进程信息：从该 PID 沿父进程向上，找到仍在运行同一可执行文件的进程树根，然后只选择根下运行同一可执行文件的后代进程。脚本只停止这棵树，等待这些 PID 退出，再恢复文件并尝试启动之前记录的可执行文件。不同安装目录的 DSH 或另一个可执行文件的实例不会被匹配。

如果调用时没有提供 `-DshPid`，也没有提供 `-DshExe`/`DSH_EXE`，脚本不会关闭任何进程，也不会重开任何进程，而是假定 DSH 已经停止。手动在 DSH 运行时回滚，请传入某个 DSH 进程的 `-DshPid <pid>`（可选同时传 `-DshExe`），或者先关闭 DSH。只传 `-DshExe` 不传 PID 时，会匹配所有运行该精确可执行文件的进程，只用于明确的手动场景。

重新打开时只启动保存的可执行文件，不会重建它原来的命令行参数。桌面版 DSH 保存下来的可执行文件就是其主程序，因此可以这样重新启动；如果你从终端或自定义启动器运行 DSH，并且带有额外参数，恢复后请手动再次启动。重开失败时脚本会提示失败，不会改为启动其他程序。

## 读取和写入的数据

- Host 只读取已配置快照目录内的文件：各快照的 `manifest.json`、`dsh\sessions` 下的会话目录名，以及 `dsh\storages\session_projcache\sessions` 中的标题和子代理元数据。投影缓存没有标题时，才读取该快照内的压缩会话日志。列表展示不会读取正在使用的 DSH home。
- 创建快照会读取当前 DSH home（以及显式指定的附加目录），只写入已配置的快照目录，不修改已有快照。
- 回滚会写入 DSH home、快照记录的附加目录、新的 pre-restore 快照和恢复日志。不向外发送数据，也没有遥测。
- 浏览器访问只通过本插件在自己所在路径下注册的四个仅限本机所有者（owner）的路由：`GET /snapshots`、`GET /sessions?id=...`、`POST /create`、`POST /restore`，公共前缀是 `/dsh-plugin/dsh-snapshot-history`。其他 HTTP 方法返回 `405`，非 owner 返回 `403`。快照 ID 必须符合安全字符集，回滚前还必须再次确认它仍在列表中且可回滚。

## 源码结构

| 路径 | 作用 |
| --- | --- |
| `index.js` | Host 入口，以一个可释放的 effect 注册仅 owner 可用的路由。 |
| `client.js` | Web 客户端：侧栏入口、时间线页面、对话框以及中英文文案。 |
| `lib/snapshot-history.js` | Host 数据读取、校验、创建快照以及调用启动器。 |
| `bin/snapshot.ps1` | 包内 Windows 快照管理器（`new`、`list`、`show`、`restore`、`help`）。 |
| `bin/snapshot-manager.ps1` | 独立 Windows 图形窗口“大肥鱼快照管理器”：不依赖 DSH 页面，可查看、创建、删除、回滚快照。 |
| `bin/create-desktop-shortcut.ps1` | 创建启动独立窗口的桌面快捷方式；默认名“回滚大肥鱼快照”，可用 `-Name` 自定义。 |
| `launch-restore.ps1` | 界面回滚确认后使用的分离式桥接脚本。 |
| `cordis.patch.yml` | 插入本包的 DSH bundle 补丁。 |
| `locale/en.json`、`locale/zh.json` | DSH 插件管理器显示的元数据。 |
| `docs/DETAIL.md` | 架构、安全模型和命令行参考。 |
| `test/` | 只使用临时测试数据的测试，不会访问真实快照目录。 |

## 测试

```powershell
npm test
```

测试只使用临时目录、假的 DSH home 和假的快照脚本，覆盖 Host 元数据和路由、快照列表与会话摘要、创建成功/失败/超时/互斥、真实包内启动器配合只记录参数的假脚本、真实包内 `snapshot.ps1` 的 `new`/`list`/`show` 配合临时 DSH home，以及清单指向其他 DSH home 时拒绝一次假回滚。**测试不会执行真实回滚，不会停止真实 DSH 进程，也不会读取用户真实快照目录。**

可选的 React 渲染测试可在 `%TEMP%\dsh-react-ui-smoke\node_modules` 中放置 React 19.3.1 和 `react-test-renderer` 19.3.1 后运行 `npm run test:client-render`；它们不是本包的依赖。没有这些包时该脚本会打印跳过信息。`npm test` 中的客户端静态测试不依赖已安装的 React。

## 许可证

MIT，见 [LICENSE](LICENSE)。这是社区包，与 DeepSeek 没有关联，也未获其背书。
