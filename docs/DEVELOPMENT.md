# dsh-wallpaper 0.13.5：开发与验证

[返回项目说明](../README.md)

把本机 Wallpaper Engine **已经订阅并下载**的壁纸，用作 DeepSeek Harness（DSH）的背景。它是本机只读连接器：壁纸素材留在原处，插件运行时不携带、不分发壁纸项目素材，也不写 Steam / Wallpaper Engine / Windows 桌面壁纸设置。`docs/previews/` 中的截图仅用于展示界面效果，截图内壁纸版权归原作者。

- 适配目标：Windows DSH `0.4.0-alpha.1`；`engines.dsh: ^0.4.0-alpha.1`。插件独立校验与测试的 `engines.node` 为 `>=22`；当前 DSH `0.4.0-alpha.1` 宿主自身要求 Node `^24.22.3 || >=26.13.1`（实测运行时为 `v24.22.3`）。已按安装包核对 Host/Client API、slot、DOM 锚点与主题 token，自动化测试通过；本机运行态的 `cordis_inspect` 客户端槽位检查确认 `sidebar.panellist` 中的 `dsh-wallpaper` 与 `shell.overlay` 中的 `dsh-wallpaper.library` 占用项均为 `active`。
- 无运行时 npm 依赖，无构建步骤；唯一第三方运行时代码是包内 MIT 许可的 WebWallGL `3.3.0`。
- 默认关闭背景、默认无壁纸、无信任授权、无轮询；旧 `allowScripts: true` **不会**自动成为新授权。0.10.0 移除“浮层与插件窗口可读性”开关：DSH 原生及可识别的前景表面（菜单、弹窗、通知等）使用 DSH 原版表面，不随主界面透明度一起变透明，并修复打开确认框时标记被布局刷新清除的问题。0.11.0 修复 Web 校验放大与指纹盲区、保存期间滑杆回弹、WebWallGL 并发挂载堆积。0.12.0 完成 v0.11.0 独立复审整改。0.12.1 强制所有新增授权必须提交 expectedRev，补充草稿异步生命周期、8.3 别名、预览/背景 HTTP 与挂载回归，注册表探测使用绝对路径并补充 no-referrer 响应头。0.13.0 完善路径/重扫诊断、轮询输入草稿、错误码本地化、卡片 roving tabindex/方向键、详情/浮窗焦点恢复、aria-valuetext/describedby，并修复短错误文本被清空的问题。0.13.1 适配 DSH `0.4.0-alpha.1`：更新 `engines.dsh`，按新版主题校正 4 个浅色表面 token，并复核客户端 slot、目录选择与布局锚点。0.13.2 为设置弹窗滚动容器增加不透明主题底色、固定滚动条槽与 `overscroll-behavior:contain`。0.13.3 进一步为 `.dshw-modal-body` 强制独立合成层（`will-change:scroll-position`、`transform:translateZ(0)`、`contain:paint`）并关闭滚动锚定（`overflow-anchor:none`），解决 125% 缩放下底部持续的小幅重栅格化抖动；公开发布前补齐所有宿主 HTTP 错误码的本地化文案与未知错误兜底。0.13.4 仅更新公开文档与版本缓存查询键，不改变运行逻辑。0.13.5 校验三种安装路径并在 README 明确 DSH CLI 的 PATH 前置条件，不改变运行逻辑。
- **不提供配置导出/导入**；只保留“仅壁纸 / 完整主题”外观预设。外观预设不会携带信任授权。

## 使用方法

1. 在 DSH 的插件页启用本插件（`0.13.5`）；若刚更新而侧边栏尚未出现“壁纸”入口，重启 DSH 一次使新清单生效。
2. 点击侧边栏 **工作区上方** 的“壁纸”（折叠时为图标）打开浮窗。浮窗不切换当前会话，可拖动、可拖出 DSH 视口边缘（保留约 96×44 px 抓取区）、拖动右下角或聚焦手柄后用方向键缩放（`Shift` 加速、`Home` 复位）。无论上次在哪关闭，重新打开都回到默认居中位置与尺寸。
3. 搜索标题/描述/标签或按名称排序，点卡片打开右侧详情。详情可单独保存：
   - 暂停动态壁纸；Scene/Web/Video/Image 按各自类型工作；
   - **信任与脚本**：Scene 脚本和 Web 脚本都必须显式授权；Web 联网需另行授权；
   - **遮罩与可读性**：默认跟随全局；可切换为仅此壁纸自定义自动遮罩与额外遮罩强度；
   - 壁纸色（手动优先、默认跟随声明的 `schemecolor`；主题取色则从实际像素采样）、对齐方式、缩放、自由位置、模糊（0–40 px，默认 0）；
   - 恢复默认外观（恢复颜色跟随、模糊 0、填充、缩放/位置默认，并把遮罩恢复为跟随全局；不改变暂停或信任授权）；“从壁纸库移除”。
4. 页脚：
   - **选择**：通用多选模式。可全选/取消全选当前搜索结果；“轮询”用所选集合替换轮询列表并启用定时轮询；“删除”经二次确认后原子批量本地隐藏；单选卡片也是单一可访问控件，不再嵌套按钮。
   - **设置**：见下。
   - **重新扫描**：重新发现本地壁纸，并清空本地隐藏列表（被移除的壁纸恢复显示）。

## 外观预设（仅壁纸 / 完整主题）

- **仅壁纸**：`accentFromWallpaper=false`，不覆盖 DSH 官方强调色。透明度、遮罩、清晰度与当前壁纸保持不变。
- **完整主题**：`accentFromWallpaper=true`，从当前壁纸**实际画面**取样：Scene 首帧经 `captureAsync`、Video/Image 加载后、预览回退加载后；按 12 个色相桶按饱和度/面积选主色，缓存键为“壁纸 ID + 媒体版本 + 执行模式”，采样成功即采用；没有采样时才回退 `project.json` 的 `schemecolor`；手动壁纸色始终优先。
- 强调色不是直接把原色写入 token：先约束饱和度，再按角色分别拟合亮度并逐项验证对比度 ≥ 4.5:1：
  - 文本/链接/品牌色（`brand-primary`、`brand-text`、`link`、`state-business-primary`）同时对照各自主题常见表面（亮色：白底、layer2、用户气泡；暗色：base、layer2、layer3）拟合，hover 也复核同一组约束；
  - 发送等带白色图标的按钮（`button-info-fill`、`button-info-hover`）单独拟合为可承载白色图标的中深填色，不再复用亮色文本色；每个主题分别拟合，无法满足时保留 DSH 默认值。
- 预设只改变主题染色开关，不触碰透明度、遮罩、暂停、轮询或信任。

## 遮罩与可读性

- **自动可读性遮罩算法保持不变**（`solveVeilAlpha`）；本轮仅改为支持逐张选择参数来源。
- 全局“默认自动可读性遮罩”和“默认额外遮罩强度”只作用于“跟随全局默认”的壁纸；壁纸详情中单独设置的壁纸不受全局修改影响。
- 每张壁纸保存 `veilMode: inherit | custom`、`autoVeil`、`dim`（0–0.9）。`custom` 时用自己的值；`inherit` 时实时解析全局值。
- 自动遮罩开启时取自动值与手动强度的较大值；关闭时仅用手动强度；模糊 0、默认关闭自动遮罩与额外遮罩以保持桌面级清晰度。
- 实时渲染失败、视频播放中解码错误或超出 Scene 包上限时回退预览图并说明原因；快速切换会中止旧的分片读取。WebWallGL 同一时间只允许一个 `mount()` 进行中：挂载未完成时再次切换，立即显示最新目标预览，只排队最新目标；旧挂载 resolve/reject 后先销毁过期实例，再挂载最新目标，中间目标不启动。插件卸载时取消未开始的挂载，迟到的玩家实例也会销毁。
- 高质量：Scene/Web 锁定原生 DPR 与高画质、`autoQuality:false`、`videoTexScale:1`；窗口 DPR 变化调用 `setRenderDpr`。
- 暂停/页面隐藏/减少动态效果会冻结渲染或视频；光标离开、系统外观切换不打断。其他皮肤插件出现时立即撤下本插件背景与样式，其消失后自动恢复，无需刷新。

## 信任与脚本（0.9.0 收紧；0.11.0 完整 Web 指纹与分层校验）

状态把授权单独存为顶层 `trust`，每个授权绑定该壁纸当前执行入口的版本：

- Scene：`scene.pkg` 的版本（大小 + 修改时间）；Web：完整目录指纹 `w3:`（枚举所有常规文件，不静默截断；`.html/.htm/.xhtml/.svg/.js/.mjs/.cjs/.css/.json/.wasm` 按 SHA-256 内容哈希，并在读取前按剩余预算检查大小；其他媒体资源记录相对路径、大小、修改时间）。任一常规文件新增/删除、代码相关文件内容变化（即使保持大小和 mtime）都会使旧授权变为 **stale**。Web 文件夹有超过 5000 个常规文件、超过 10000 个总条目、目录深度超过 32、代码相关文件累计超过 16 MiB，或包含符号链接/目录联接等链接项时，不生成部分指纹，明确拒绝脚本授权并保留静态预览；`/library` 的 `webIssue` 给出安全原因码。升级后旧 `w2:` 授权自然失效。
- 授权记录 `scripts: {rev, grantedAt}`，Web 另有 `network: {rev, grantedAt}`；入口 HTML、可执行文档、脚本、样式/JSON/WASM 等代码相关资产请求前会实时校验并立即标为 **stale**，旧授权不会用于提供这些新内容。分类同时检查请求路径与 `realpath` 后的规范相对路径，阻止 Windows 8.3 短名别名绕过。普通图片/视频/字体/媒体 Range 分片只核对目录身份和是否已失效，不反复扫描整个目录。并发代码资产校验按壁纸 single-flight 合并为一次完整指纹计算，但不做跨请求 TTL 缓存；已经标记失效的壁纸拒绝所有资产。重新扫描/重新确认后才可执行。
- 所有新增脚本/联网授权强制要求非空 `expectedRev`（缺失返回 `400 expected-rev-required`，不匹配或内容变化返回 `409 content-changed`）；撤销不要求版本。磁盘内容在确认前变化时不会在同一请求里重扫并悄悄绑定新内容。重新查看并确认新版本后才可执行。
- **Scene 脚本**：默认不传 `scripts:true`，保持静帧；用户确认后运行。其执行环境是 WebWallGL 的变量遮蔽层，并非强隔离沙箱；只对信任的来源授权；暂停/隐藏/减少动态效果仍冻结渲染，恢复读取真实时间。
- **Web 脚本**：默认仅显示静态预览，不创建执行脚本的 iframe；未授权或失效时，执行型 HTML/XHTML/SVG 资产路由本身返回 403，不把可执行文档裸奔输出。用户明确授权后才挂载。即使授权脚本，默认也不授予联网：受限 Web 壁纸的 HTML/XHTML/SVG 响应统一带本地 CSP 响应头；HTML 另在作者标记之前（保留前导 BOM/注释/doctype）输出 CSP meta，使解析器在进入 noscript/template/script 等惰性或原始上下文前就建立策略，Range 请求不能跳过。外部脚本、接口、远端资源仍被阻止；需要外部资源的壁纸必须另行授权“允许网页联网”。授权/撤销/联网切换会销毁旧 iframe 并重新挂载，立即生效。CSP 仍是补强而非强隔离（Web 脚本自身导航等残余出口不宣称绝对阻断）；兼容性取决于壁纸资源路径，可能显示不完整。
- **撤销**：撤销 Scene/Web 脚本立即卸载执行环境（Scene 重新以静帧渲染，Web 回静态预览）；撤销 Web 脚本同时撤销联网。移除壁纸或重新扫描恢复后不保留授权。旧 `allowScripts` 在升级时清零；通用设置接口不能写 `hiddenIds` 或 `trust`。
- 设置弹窗的“信任与脚本”列出所有授权（标题、类型、是否当前、是否已失效、是否联网），支持单张撤销和全部撤销；详情抽屉显示每张壁纸的授权状态与确认流程。授权默认拒绝、逐项确认，不随外观预设或状态迁移自动继承。

## 设置菜单

- 显示壁纸背景；默认自动遮罩/默认额外遮罩强度。
- **外观预设**：仅壁纸 / 完整主题。
- 定时轮询、间隔 30 秒–24 小时（UI 非法值不保存，宿主钳制边界）、顺序（随机/顺序）、启动时轮询一次、轮询列表提示。
- 界面四区域透明度：顶部栏 / 侧边栏 / 会话框（输入框）/ 其余纯背景，0% 原版不透明，100% 完全透明；调整只作用于主界面的背景与对应区域内层表面，文字/图标/控件保持不透明。浮窗类界面不跟随这四个滑杆。拖动透明度滑杆、逐张缩放/位置/模糊/遮罩滑杆时，待保存草稿继续覆盖在状态响应上，直到对应 POST 成功或失败才释放；旧轮询、并发请求或中间保存响应不会把受控滑杆/预览瞬间退回旧值。详情所有逐张外观写入共用同一草稿队列，“恢复默认外观/对齐”会覆盖待发送草稿中的旧滑块值；全局“默认额外遮罩强度”同样有防抖与乐观草稿。未声明 `schemecolor` 的壁纸也可手动取色。卸载时 keepalive 发送未落盘的最新草稿。
- **浮层与插件窗口固定使用原版表面（没有开关）**：DSH 设置/Modal、权限确认框与第三方 `role="dialog"/"alertdialog"` 面板（例如 dsh-opencode-go 的详情窗、dshmarket 对话框）、菜单/列表/Tooltip/Toast 等前景浮层始终使用当前 DSH 主题的原版颜色与原始 alpha，不叠加主界面透明度。`--dsw-alias-bg-overlay`、`--dsw-specific-menu`、`--dsw-menu-surface-fill`、`--dsw-alias-toast-bg`、`--dsw-alias-tooltip-bg` 等浮层 token 不再随背景变淡；统一的 `markReadableSurfaces()` 识别真实前景表面并恢复完整原版表面 token，`data-dshw-dialog-mask` 让模态遮罩覆盖顶部栏。dsh-opencode-go 的窗口外仍保留遮罩和壁纸，侧栏用量卡等非浮层内容不受影响。全屏灯箱根节点、遮罩层、本插件自己的界面不再额外涂实底。若第三方硬编码透明根节点且无 DSH surface token，会经过计算样式检查后补原版 layer-2 实底作为兜底；仍无法识别或带自定义渐变的面板可能不在保护范围。布局标记刷新不会清除可读性/遮罩标记，慢路径刷新也不会再让已打开的确认框变透明。
- 路径：Steam 目录、额外壁纸文件夹；改变路径会使旧扫描失效并主动重新扫描；失败时显示错误而不是沿用旧路径列表。
- 来源诊断：缺失额外文件夹、未找到 Steam/创意工坊/WE 安装、订阅清单缺失、来源不可读等以后端脱敏 notes/source error 返回，并以本地化警告横幅和“重新扫描完成但带有警告”提示展示；不暴露内部路径。
- 轮询间隔输入维护本地草稿，合法值经过 350ms 防抖或失焦/Enter 提交；输入和切换单位期间不被状态回填，非法区间不写状态。
- 存储/读取异常提示：高于当前 schema 的状态文件不隔离也不覆盖；暂时性读取错误（权限/共享锁等）不改写原文件；损坏或超限 JSON 隔离为 `.corrupt-*` 后从默认值开始，并显示提示。

## 状态、上限与一致性（v9）

- 状态文件：`$DSH_HOME/dsh-wallpaper/state-<profile>.json`（默认 `%USERPROFILE%\.dsh\dsh-wallpaper\state-default.json` 或 `state-desktop.json`）。只包含设置、四区域透明度、逐张外观/遮罩/暂停、隐藏 ID、轮询书签与进度、`trust` 显式授权；不包含壁纸图像/视频/凭据。
- 状态 schema `9`。v8→v9 只丢弃已取消的 `readabilityFloor` 字段（旧 `true`/`false` 均忽略，浮层保护固定开启），其余设置原样保留；v1–v8 的既有迁移继续保留外观/透明度/隐藏/轮询，v7 的 `allowScripts` 被丢弃，逐张遮罩字段在 v8 迁移中补齐。`trust` 仅来自 v8+ 的显式授权。
- 状态读写上限 2 MiB（足以容纳所有字段合法上限同时取满）；JSON 请求体上限 512 KiB；轮询/隐藏各最多 2000 个 ID；每壁纸外观覆盖最多 500 条；信任最多 2000 条；真实 HTTP 超限请求体返回 413 JSON，不再直接重置连接。轮询列表超过 2000 时明确返回 `rotation-limit`，不静默截断；`toString` 等原型同名 ID 不再绕过配额。
- 状态暂时不可读（共享锁/权限等）时所有业务路由仍拒绝读写，`/health` 只返回脱敏原因和是否可重试；客户端显示错误与重试入口，不再永久停在“正在扫描”。`storage-retry` 仅对可恢复读取错误重新只读加载，不重试或覆盖高版本/损坏状态。
- 所有状态修改（含扫描后的自动选图/空轮询清理）走宿主同一串行队列；扫描结果发布与串行状态提交分离，提交前复核代次，避免旧 reconcile 覆盖已成功的用户更新。所有路由在状态加载完成前等待 readiness，加载失败只返回 503 且不覆盖原文件。每次先校验完整快照、序列化并核对大小、写同目录临时文件、`rename` 成功后才提交内存与 revision；损坏文件隔离重命名失败时设置 `quarantine-failed` 并禁止后续保存覆盖原件。
- 壁纸路径/真实路径校验：扫描项目 `project.json` 前先 `realpath` 并验证在壁纸目录内；保存扫描时的规范真实目录，资产访问时先核对壁纸目录仍指向同一规范真实目录，再验证包含关系（被 junction/符号链接重指后拒绝）；Scene 包 > 512 MiB 时跳过/回退，Image 原图（含实际加载的 `media`）>16 MiB 回退预览；隐藏壁纸不能经通用设置恢复、进入轮询或被选为当前。
- `/asset`、`/preview`、`/image` 均在流式发送前重新核对壁纸目录真实身份和文件包含关系；扫描后目录被 junction 重指时返回 404。
- 状态机不变量：关闭背景同时关闭定时轮询与启动轮询，保留轮询列表供下次启用；启用任一触发会打开背景并在没有可用当前时立刻选一张；移除当前壁纸会关闭背景与轮询触发器并保留剩余列表；轮询只接受存在且未隐藏的 ID。
- 状态文件中的 `steamPath` / `extraFolders` 是用户显式设置的路径，保存在本地状态，并通过受鉴权的 `/status.settings` 返回给设置界面用于编辑；自动探测得到的 `sourcePath`、Steam/WE 来源完整路径不出现在 `/library` 条目或 source reports 中。

## 壁纸发现与渲染

- 来源：注册表探测 Steam / Wallpaper Engine、常见安装盘符、`libraryfolders.vdf` 多库、手动 Steam 路径、额外文件夹、WE 本地 `projects\431960`；创意工坊以最近更新账号的 `ugc\431960_subscriptions.vdf` 过滤订阅并跳过本地禁用；无清单时列出对应目录下全部项目（文档化回退）。找不到可读图片的条目跳过。
- 每种项目需有可读 `project.json` 与可用预览图（≤8 MiB，jpg/png/webp/gif）；Scene 需 `scene.pkg`（≤512 MiB），Video 需本地视频，Web 需入口 HTML；Image 优先原图（≤16 MiB）。
- Scene/Web 由内置 WebWallGL 3.3.0 挂载；Scene 通过鉴权 Range 路由按 256 KiB 分片读取；Web 使用 `webSandbox:'strict'`（只允许脚本、不允许同源）、`localAssets:'off'`、无音频；Video 为静音循环原生 video，Image 为原生 img。
- 顶点/分片等参数可能占用 GPU/CPU；可通过关闭背景、暂停单张壁纸或减少动态效果节省。WebGL/解码失败回退预览。插件运行期不自行请求外部网络或下载；但**经用户授权执行 Web 壁纸**（尤其同时授权联网）时，页面脚本可发起其自身设计的网络请求，这是第三方内容行为，不属于插件联网。Scene 授权脚本也不是强安全隔离。
- 信任校验的性能边界：普通二进制资源的路径/大小/mtime 仍纳入下一次代码资产指纹，但普通媒体请求本身不重复哈希/扫描；若只修改了非代码媒体且此后未再请求代码相关资产，当前页面可能继续显示已加载的旧画面，直到下一次代码资产请求、扫描或重新确认。指纹不是进程隔离，也不防御其他本地程序在单次校验与读取之间替换文件的 TOCTOU。
- 插件自身代码仅有一个子进程 `reg.exe query` 用于只读探测；不写注册表、不启动 Wallpaper Engine、不写入 Steam/WE 目录，不修改桌面壁纸；唯一运行期写入为上述 `$DSH_HOME` 状态文件及损坏隔离重命名。
- `reg.exe` 通过 `%SystemRoot%\System32\reg.exe` 绝对路径调用，避免依赖当前目录或 PATH；Web/静态资产响应附带 `Referrer-Policy: no-referrer` 与 `X-Content-Type-Options: nosniff`。

## 路由与权限

所有路由使用 DSH `required` 鉴权并通过 `peer.principal.kind === 'owner'` 二次校验；仅 owner 可访问。路由：`GET /dsh-wallpaper/health`、`POST /dsh-wallpaper/storage-retry`、`GET /dsh-wallpaper/status`、`GET /dsh-wallpaper/library`、`GET /dsh-wallpaper/image`、`GET /dsh-wallpaper/preview/<id>`、`POST /dsh-wallpaper/settings`、`POST /dsh-wallpaper/select`、`POST /dsh-wallpaper/wallpaper-options`、`POST /dsh-wallpaper/trust`、`POST /dsh-wallpaper/remove`、`POST /dsh-wallpaper/rotate`、`POST /dsh-wallpaper/rescan`、`GET /dsh-wallpaper/vendor/webwallgl.js`（带版本查询串，升级后缓存换新）、`GET /dsh-wallpaper/asset/<id>/<rel>`。图片/预览按 revision 提供并可 304 缓存；前缀 URL 不带尾斜杠。请求体/图片流在真实 HTTP 下已验证。

## 已知限制与兼容性

- 仅 Windows；适配目标 DSH `0.4.0-alpha.1`（安装包 API 与样式已核对，本机运行态 `cordis_inspect` 已确认客户端入口与壁纸库槽位激活）。功能依赖当前 DSH 的 DOM 锚点（`data-shell-overlay`、`data-sidebar-scrollport`/`toggle`、`data-composer-card`/`dock`）、内部类名锚点（`scrollFade`）和特定 token 名称；DSH 大版本升级后需复验或调整作用域 CSS，插件会尽量安全回退。
- 原生 Windows 标题栏（Electron `titleBarOverlay`）仍由原生按钮区 + 页面顶部绘制；右上角按钮区在低透明度下可能有轻微色差，顶部栏机制本轮未改。四区域透明度的全局 token 覆盖仍有部分主页面填充 token 未逐一纳入（例如 `button-contrast-fill`、`specific-tip`、`specific-login-input`、`specific-bubble-highlight`、`button-primary-dimmed`）；浮层 token 已固定使用 DSH 原版值且检测到的浮层会恢复完整原版 palette，因此这些遗漏只影响主页面个别控件在 100% 透明下的观感。
- Scene 脚本并非沙箱；Web 受限 CSP 是补强而非形式化隔离证明；Web 壁纸依赖外部 CDN/API 时需显式授权联网，且本地入口路径/模块加载方式可能导致部分壁纸显示不完整。第三方浮层若无标准 dialog/menu 语义、非 fixed 全屏遮罩结构，又硬编码透明且不使用 DSH token，可能无法被自动识别（可给面板加 `data-dshw-readable-opt-in` 参与作用域）；带渐变背景的硬编码浮层不会强制补实底。
- WebWallGL 3.3.0 没有公开的挂载取消接口；极限情况下（旧挂载既不成功也不报错）最新目标最多等待其 45 秒超时，期间保持静态预览，但不会出现第二个并发 WebGL/iframe 上下文。Web 壁纸包含链接项、超过 5000 个常规文件或代码相关文件累计超过 16 MiB 时只能使用静态预览，不能授权脚本；有些正常的大型 Web 壁纸也会落入这一保守限制。
- 壁纸色彩/对齐/缩放/模糊/遮罩都是 DSH 本地效果，不保证与 Wallpaper Engine 桌面逐像素一致；主题色只覆盖 DSH 使用的强调色 token，第三方硬编码颜色不会跟随。对比度按脚本拟合的文本/底色与白色按钮图标进行数值校验，不等同全界面逐像素可读性认证。
- 拖出边缘、缩放、双击复位、焦点陷阱与键盘缩放的边界行为随 DSH/Electron 升级可能需复验。
- 本项目通过 GitHub 源码与 Release 分发包分发，不发布到 npm；npm 上存在同名停更包，请勿与本项目混淆。Wallpaper Engine 创意工坊素材版权归创作者；请确认你对素材的使用许可。

## 开发与验证

```powershell
npm run verify
```

自动化测试覆盖上述功能与回归；此外 `test/release.test.js` 校验发布清单、元数据、中英文资源、5 张预览图的尺寸与哈希、README 本地链接，`test/v011.test.js` 校验宿主与路由的全部 HTTP 错误码均有中英文文案，`scripts/check-manifest.js`、`scripts/check-syntax.js` 与 `scripts/check-secrets.js` 提供无依赖的发布前检查。完整清单与最新结果见项目根目录的 `README.md` 和 `CHANGELOG.md`。

主要文件：`index.js` 宿主状态机与校验协调；`lib/state.js` schema/限额/持久化；`lib/library.js` 发现与只读解析/Web 指纹；`lib/routes.js` 鉴权路由/CSP；`lib/rotation.js` 轮询选择；`client.js` 浏览器 UI/渲染/背景控制器/草稿与挂载队列；`locale/zh.json`、`locale/en.json`；`test/v012.test.js` 安全、目录上限、授权/路径/健康回归；`test/v011.test.js` 指纹与草稿回归；`test/v010.test.js` 固定浮层可读性回归；`test/background.test.js`、`test/client.test.js` 等。
