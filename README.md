# dsh-wallpaper

[English](README.en.md) | 简体中文

> **声明**：本插件由 **DeepSeek V4.1 Flash 1214** 制作（AI 生成），代码与文档仅供参考，按“现状”提供，不作任何明示或暗示担保。AI 生成内容可能存在错误，安装和使用前请自行审查代码与配置；因使用本插件产生的任何损失由使用者自行承担。本项目与 DeepSeek、Wallpaper Engine 官方无隶属或背书关系。

把本机 Wallpaper Engine **已订阅并下载**的壁纸，用作 [DeepSeek Harness（DSH）](https://github.com/deepseek-ai/deepseek-harness) 的主界面背景。本地优先、只读，无运行时 npm 依赖、无需构建。

**版本** 0.13.5 · **平台** Windows · **适配** DSH 0.4.x（已验证 `0.4.0-alpha.1`）

包名、仓库名与运行时标识均为 `dsh-wallpaper`。默认文档为简体中文；插件界面跟随 DSH 语言设置，提供中文和英文。

## 效果、作用与边界

| 维度 | 说明 |
| --- | --- |
| **效果** | 将本地壁纸铺在 DSH 主界面背后，可调遮罩、透明度、模糊、对齐与主题取色；DSH 原生及可识别的前景表面保持原版样式。 |
| **作用** | 在 DSH 内浏览、选择并定时轮换本机 Wallpaper Engine 已订阅并下载的壁纸；只读使用已有素材，不下载、不制作壁纸。 |
| **边界** | 仅支持 Windows 与 DSH 0.4.x，依赖本机 Wallpaper Engine 或手动添加的壁纸文件夹。Scene/Web 脚本默认关闭并需逐张授权，Web 联网需单独授权；效果不保证与 Wallpaper Engine 桌面逐像素一致。 |

## 使用建议

- **优先选择深色壁纸**：深色、画面较简洁的壁纸背景干扰更小，文字可读性更高。
- **亮色壁纸配合遮罩**：在壁纸库 **设置** 中开启“默认自动可读性遮罩”，并按需提高“默认额外遮罩强度”；只调单张时，可在详情中将遮罩来源改为“仅此壁纸单独设置”。
- **不要过度透明**：按阅读习惯逐步调整四区域透明度；背景较亮或较复杂时，为侧边栏和会话框保留一定底色。
- **动态壁纸按需暂停**：动画、视频或 Web 壁纸会占用更多 GPU/CPU，需要专注时可在单张详情中暂停。
- **脚本按需最小授权**：只对信任来源开启 Scene/Web 脚本；不需要外部资源的 Web 壁纸，不要开启联网授权。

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

## 安装

需要 Windows、DeepSeek Harness 0.4.x（已验证 `0.4.0-alpha.1`；Node.js 由 DSH 提供），以及已登录并订阅、下载了壁纸的本机 Wallpaper Engine；也可手动添加额外壁纸文件夹。

### 从 GitHub 安装

在 DSH 的 **插件** 页面点击“添加插件”，输入：

```text
github:adcdeff/dsh-wallpaper
```

如果终端可以直接运行 `dsh`（需另行安装 DSH CLI 并加入 PATH），也可以执行（将 `desktop` 换为目标 profile）：

```powershell
dsh plugin --profile desktop add github:adcdeff/dsh-wallpaper
```

> 使用 DSH Desktop 且终端提示找不到 `dsh`？请直接使用上方“添加插件”，无需命令行。

### 从 Release 安装包安装

从 [Releases](https://github.com/adcdeff/dsh-wallpaper/releases/latest) 下载 `dsh-wallpaper-0.13.5.tgz`。在终端可运行 `dsh` 的环境中执行：

```powershell
dsh plugin --profile desktop add .\dsh-wallpaper-0.13.5.tgz
```

如果终端没有 `dsh`，请使用上方的 GitHub 安装方式。

### 从本地源码安装

```powershell
git clone https://github.com/adcdeff/dsh-wallpaper.git
cd dsh-wallpaper
dsh plugin --profile desktop add .
```

最后一条命令同样需要终端可直接运行 `dsh`；若终端没有该命令，可在 DSH 插件页面选择克隆后的本地目录。源码目录与 Release 包均包含可直接运行的 Host、Client、语言资源和内置渲染器，无需构建。安装或更新后，若侧边栏未出现“壁纸”入口，请完整退出并重启 DSH。

## 使用

1. 在侧边栏“工作区”上方点击 **壁纸**（折叠时为图标）。浮窗不切换当前会话；拖动标题栏可移动，双击可复位，拖动右下角或聚焦手柄后可用方向键缩放。
2. 首次安装默认不显示壁纸背景。打开卡片详情并点击 **设为背景**；在详情中可暂停动态壁纸，调整颜色、对齐、缩放、模糊、遮罩与脚本授权。
3. 点击浮窗底部 **设置**，可调整背景开关、外观预设、默认遮罩、四区域透明度、定时轮询（30 秒至 24 小时）和壁纸地址。
4. 点击 **选择** 多选壁纸后，用 **轮询** 保存轮换列表，用 **删除** 仅从插件列表隐藏；**重新扫描** 可重新发现本地壁纸。

## 安全与隐私

- **只读与本地状态**：插件不写入 Steam、Wallpaper Engine、壁纸目录或桌面壁纸设置。仅在本机 `%USERPROFILE%\.dsh\dsh-wallpaper\state-<profile>.json` 保存设置、外观偏好、轮询进度、隐藏列表与授权，不保存壁纸媒体或凭据。
- **脚本与联网默认关闭**：Scene/Web 脚本需逐张确认并绑定壁纸内容版本，内容更新、重扫或移除后授权失效；Web 脚本默认受本地优先 CSP 限制，联网需单独授权。
- **不是强隔离沙箱**：Scene 脚本在 DSH 页面上下文中依赖变量遮蔽层运行，只应对信任来源授权；CSP 是安全补强，不能保证绝对隔离。

## 兼容性与限制

- 仅支持 Windows；插件依赖当前 DSH 的槽位、DOM 锚点与主题 token，DSH 升级后可能需要更新适配。
- 部分 Web 壁纸因链接目录、文件或代码体积、嵌套深度超出校验限制，只能显示静态预览，无法授权脚本。硬编码透明、带自定义渐变或非标准结构的第三方浮层可能无法被自动识别。
- 颜色、模糊、遮罩与对齐是 DSH 本地效果，不保证与 Wallpaper Engine 桌面逐像素一致；主题取色仅影响插件使用的 DSH 强调色 token。插件自身不联网、无遥测或下载，经授权运行的第三方 Web 壁纸脚本可能自行联网，其行为与素材许可由使用者自行确认。

## 开发与校验

插件清单声明 `engines.node: >=22`，独立检查与测试可在 Node.js 22 或更高版本运行；完整 DSH 0.4.0-alpha.1 宿主自身要求 Node.js `^24.22.3 || >=26.13.1`（实测运行时 v24.22.3），两者不要混淆。项目无第三方运行时 npm 依赖，可直接运行：

```powershell
npm run verify
npm pack --dry-run
```

`npm run verify` 依次执行语法、JSON 与清单检查，密钥扫描和全部自动化测试（含 AI 声明、预览图哈希与错误码本地化）。[CI 工作流](.github/workflows/ci.yml) 在 Windows 的 Node.js 22 与 24 上复验；Node 22 仅验证插件下限，不代表完整 DSH 宿主可在该版本运行。详见[开发与验证](docs/DEVELOPMENT.md)与[更新日志](CHANGELOG.md)。

## 许可证

[MIT](LICENSE) © 2026 dsh-wallpaper contributors。内置的 WebWallGL 3.3.0 同样以 MIT 许可分发，见 [vendor/WebWallGL-LICENSE-MIT.txt](vendor/WebWallGL-LICENSE-MIT.txt)。
