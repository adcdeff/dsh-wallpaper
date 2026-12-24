# dsh-wallpaper

[English](README.en.md) | 简体中文

把本机 Wallpaper Engine **已订阅并下载**的壁纸，用作 [DeepSeek Harness（DSH）](https://github.com/deepseek-ai/deepseek-harness) 的背景。这是一个本地优先、只读的 DSH 插件：壁纸素材留在原处，插件不下载壁纸，也不修改 Steam、Wallpaper Engine 或 Windows 桌面壁纸设置。

**当前版本**：0.13.3 · **平台**：Windows · **适配**：DSH 0.4.x（已验证 `0.4.0-alpha.1`）· **依赖**：无运行时 npm 依赖，无需构建

> 插件包名、仓库名与运行时标识统一为 **`dsh-wallpaper`**。默认文档为简体中文；插件界面跟随 DSH 的语言设置，提供中文和英文。

## 预览

以下预览来自实际运行的 `dsh-wallpaper`。截图中的壁纸仅用于展示效果，作品版权归原作者所有。

**壁纸背景效果：樱雨**

![樱雨壁纸作为 DSH 主界面背景，侧边栏显示壁纸入口](docs/previews/01-sakura-background.png)

**壁纸库：搜索、排序、卡片预览**

![深色主题下打开的壁纸库浮窗，包含搜索框、排序控件与壁纸卡片](docs/previews/02-wallpaper-library.png)

**壁纸设置：遮罩、外观、轮询与透明度**

![壁纸设置弹窗，显示背景开关、外观预设、轮询与界面透明度滑杆](docs/previews/03-wallpaper-settings.png)

**壁纸背景效果：蓝天**

![蓝天主题壁纸作为 DSH 主界面背景的效果](docs/previews/04-sky-background.png)

**壁纸背景效果：星空**

![星空与流星主题壁纸作为 DSH 主界面背景的效果](docs/previews/05-starfall-background.png)

## 功能

- **本地壁纸库**：自动发现 Steam、Wallpaper Engine 创意工坊与本机项目，也可手动填写 Steam 目录或添加额外壁纸文件夹；只读扫描，不上传素材。
- **四种壁纸类型**：支持 Scene、Web、Video 与 Image；Scene/Web 使用包内附带的 WebWallGL 渲染，Video/Image 使用原生媒体。实时渲染失败时回退到静态预览。
- **逐张外观控制**：每张壁纸可单独暂停、设置壁纸色、对齐、缩放、自由位置、模糊，以及遮罩来源和强度。
- **全局外观与界面透明**：提供“仅壁纸 / 完整主题”预设、默认遮罩、四区域透明度（顶部栏、侧边栏、会话框、其余背景）和定时轮询。
- **主题取色**：完整主题模式从当前壁纸的实际画面提取主色，并在对比度约束下映射到 DSH 强调色；没有合适颜色时回退默认主题色。
- **清晰可读的浮层**：DSH 原生及可识别的前景表面（菜单、弹窗、提示和通知）保持 DSH 原版主题表面，不随主界面透明度一起变透明。
- **默认关闭脚本**：Scene 脚本、Web 脚本与 Web 联网均需逐张明确授权；授权绑定壁纸内容版本，内容更新后自动失效。

## 安装

### 环境要求

- Windows（当前仅支持 Windows）。
- DeepSeek Harness 0.4.x；本版本已验证 `0.4.0-alpha.1`，`engines.dsh` 为 `^0.4.0-alpha.1`。
- Node.js 由 DSH 运行时提供；当前安装版 DSH `0.4.0-alpha.1` 自身要求 Node.js `^24.22.3 || >=26.13.1`（实测运行时为 v24.22.3）。
- Wallpaper Engine 已安装并登录，且已订阅并下载壁纸；也可通过“额外壁纸文件夹”使用本机已有项目。

### 从 GitHub 安装

在 DSH 的 **插件** 页面选择添加插件，输入：

```text
github:adcdeff/dsh-wallpaper
```

也可以使用 DSH CLI（将 `desktop` 换为你要安装的 profile）：

```powershell
dsh plugin --profile desktop add github:adcdeff/dsh-wallpaper
```

安装完成后，如果侧边栏没有立即出现“壁纸”入口，请完整退出并重启 DSH。更新插件后也建议重启一次，让新的 Host 与 Client 清单生效。

### 从 Release 安装包安装

1. 打开 [Releases](https://github.com/adcdeff/dsh-wallpaper/releases/latest)，下载 `dsh-wallpaper-0.13.3.tgz`。
2. 使用可用的 DSH CLI 安装该本地包：

   ```powershell
   dsh plugin --profile desktop add .\dsh-wallpaper-0.13.3.tgz
   ```

3. 重启 DSH。项目已包含运行所需文件，且没有安装期构建脚本。

### 从本地源码安装

```powershell
git clone https://github.com/adcdeff/dsh-wallpaper.git
cd dsh-wallpaper
dsh plugin --profile desktop add .
```

也可在 DSH 插件页面选择该本地目录。源码目录与 Release 包都直接包含可运行的 Host、Client、语言资源和内置渲染器，不需要先构建。

## 使用

1. 在 DSH 侧边栏“工作区”上方点击 **壁纸**（侧边栏折叠时显示为图标）。壁纸库浮窗不会切换当前会话；拖动标题栏可移动，双击标题栏可复位，拖动右下角或聚焦手柄后可用方向键缩放。
2. 首次安装默认不显示壁纸背景。点击壁纸卡片查看详情并选择 **设为背景**。在详情中可暂停动态壁纸、调整颜色、对齐、缩放、模糊与遮罩，也可以逐张管理脚本授权。
3. 点击浮窗底部的 **设置**：
   - **显示壁纸背景**：总开关；关闭时停止渲染与轮询。
   - **外观预设**：选择“仅壁纸”或“完整主题”。
   - **界面透明度**：分别调整顶部栏、侧边栏、会话框和其余背景；文字、图标和控件保持不透明。
   - **定时轮询**：设置间隔、随机/顺序及是否在启动时轮询一次。
   - **壁纸地址**：填写 Steam 目录，或添加/移除额外壁纸文件夹。
4. 点击 **选择** 进入多选模式：勾选壁纸后点击 **轮询** 保存轮询列表，点击 **删除** 可批量从插件列表中移除（不删除磁盘文件）。点击 **重新扫描** 可重新发现本地壁纸并清空已移除列表。

更详细的交互、安全边界与状态格式见 [开发与验证](docs/DEVELOPMENT.md)。

## 安全与隐私

- **只读访问素材**：插件不会写入 Steam、Wallpaper Engine 或壁纸目录，也不会修改桌面壁纸设置；壁纸的增删仍由你在 Wallpaper Engine 或 Steam 中管理。
- **默认拒绝脚本**：Scene 与 Web 壁纸默认只显示静帧或静态预览。脚本授权必须由你针对单张壁纸确认，且绑定当时的执行内容版本；壁纸更新、重新扫描或移除后，旧授权不会继续生效。
- **Web 联网单独授权**：即使允许 Web 脚本，默认也只允许本地资源，并通过本地优先 CSP 响应头限制执行型文档。需要外部 API 或 CDN 的可信壁纸才会用到单独的联网授权。
- **状态留在本机**：插件只在本机保存界面设置、外观偏好、轮询进度、隐藏列表与显式授权，默认路径为 `%USERPROFILE%\.dsh\dsh-wallpaper\state-<profile>.json`，不保存壁纸媒体或凭据。
- **插件自身不联网**：没有遥测、下载、远程字体或云端同步。经你明确授权运行的第三方 Web 壁纸脚本可能自行发起网络请求，这属于壁纸内容自身的行为。
- **不是强隔离沙箱**：Scene 脚本在 DSH 页面上下文中运行，依赖变量遮蔽层而非强隔离；只应对你信任的壁纸来源授权。CSP 是安全补强，也不等同于绝对隔离。

关闭背景或停用插件即可停止壁纸渲染；外观预设、轮询与渲染设置都不会自动授予脚本权限。

## 兼容性与限制

- 仅支持 Windows。自动探测依赖本机 Steam / Wallpaper Engine 的安装与订阅结构；找不到时可手动填写路径或添加额外文件夹。
- 插件依赖当前版本 DSH 的公开槽位、DOM 锚点与主题 token；DSH 升级后可能需要更新适配。
- Web 壁纸为了安全校验会拒绝链接目录、超大或过多文件，以及部分深层嵌套内容；此时仍可使用静态预览，但不能授权脚本。
- WebWallGL 没有公开的挂载取消接口。极端情况下，旧挂载超时前会继续显示静态预览，但不会堆积多个实时渲染上下文。
- 浮层保护依赖 DSH 主题 token 与标准 dialog/menu 语义；第三方硬编码透明、带自定义渐变或非标准结构的浮层可能无法被自动识别。
- 颜色、模糊、遮罩与对齐均为 DSH 本地效果，不保证与 Wallpaper Engine 桌面逐像素一致；主题取色只影响 DSH 使用的强调色 token。
- 本项目是第三方社区插件，与 DeepSeek、Wallpaper Engine 的开发商无隶属或背书关系。预览截图中的壁纸素材版权归各自创作者，使用壁纸时请遵守其许可。

## 开发与校验

插件清单声明 `engines.node: >=22`，独立检查和测试可在 Node.js 22 或更高版本运行；完整 DSH 0.4.0-alpha.1 宿主需要 Node.js `^24.22.3 || >=26.13.1`，两者不要混淆。项目没有第三方运行时 npm 依赖，也无需安装依赖即可测试。

```powershell
npm run verify
npm pack --dry-run
```

- `npm run check`：检查全部 JavaScript 语法、JSON、包清单、DSH bundle 入口与本地元数据资源。
- `npm run check:secrets`：扫描项目文本，避免意外提交令牌或私钥。
- `npm test`：运行全部自动化测试，包括发布清单、预览图尺寸与哈希、README 本地链接校验。
- `docs/DEVELOPMENT.md`：架构、状态机、安全模型、完整功能说明和验证边界。
- `CHANGELOG.md`：版本记录。

仓库内的 [CI 工作流](.github/workflows/ci.yml) 在 Windows 的 Node.js 22 与 24 上运行上述检查；Node 22 仅用于验证插件声明的语法与测试下限，不代表完整 DSH 宿主可在该版本运行。

## 许可证

[MIT](LICENSE) © 2026 dsh-wallpaper contributors

内置的 WebWallGL 3.3.0 同样以 MIT 许可分发，原始许可文本见 [vendor/WebWallGL-LICENSE-MIT.txt](vendor/WebWallGL-LICENSE-MIT.txt)。
