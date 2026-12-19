# 轨道 · Orbita 02

这是独立的 WebGL 房间模块，可单独构建和运行。仓库根目录的 Electron 应用保持原有入口。以下命令都在 `Orbita-02/` 中执行。

## 浏览器版

安装 Node.js 后运行 `node build.cjs`，再用支持 WebGL 的 Edge 或 Chrome 打开生成的 `Orbita.html`。构建只用 Node.js 内置模块。操作和快捷键见[使用说明](使用说明.md)。

## Windows 桌面版（可选）

先生成 `Orbita.html`，再在 64 位 Windows 上用 PowerShell 运行 `.\build-win.ps1`。脚本使用 .NET Framework 的 C# 编译器，从 NuGet 下载并校验 WebView2 SDK，也可用 `-SdkArchive` 指定同版本的本地 ZIP。

运行 `Orbita.exe` 需要 Microsoft Edge WebView2 运行时。分发时请将启动器、`Orbita.html` 和完整的 `runtime/` 放在一起，保留其中的 `LICENSE.txt` 和 `NOTICE.txt`。

## 回归测试

先构建浏览器版，确保已安装 Microsoft Edge，且 Node.js 能加载 `playwright`（本次验证使用 1.62.1）。如需单独准备测试依赖，可在 PowerShell 中运行以下两行。

```powershell
npm install --prefix .tmp --no-save --package-lock=false playwright@1.62.1
$env:NODE_PATH = (Resolve-Path .tmp/node_modules).Path
```

部分脚本直接向 `preview/` 写入截图或报告，请先创建该目录。

```powershell
New-Item -ItemType Directory -Force -Path preview | Out-Null
node tests/clock.cjs
node tests/daylight.cjs
node tests/green.cjs
node tests/backrest.cjs
node tests/sofa-review.cjs
```

如需导出视频，可另行准备 FFmpeg 并运行 `node tests/clip.cjs "路径/ffmpeg.exe"`。

## 素材来源与场景重导出

角色来自 Charcoal 的 `assets/Charcoal-Walk-v9.html`，构建脚本从中提取模型和动作代码。房间来自 Zaobo Orbita Garden，已提供打包好的 `src/scene.json`，日常构建无需 Blender。

仅在需要重新生成 `src/scene.json` 时，将外部原始素材 `Orbita-Room.blend`、`Orbita-Open.glb` 和 `scripts/paint.py` 按原目录结构放在与本模块同级的 `Zaobo-Orbita-Garden/` 下。以下命令会覆盖场景数据，之后请重新运行 `node build.cjs`。

```powershell
blender --background --factory-startup --disable-autoexec ../Zaobo-Orbita-Garden/Orbita-Room.blend --python-exit-code 1 --python src/flat.py
```
