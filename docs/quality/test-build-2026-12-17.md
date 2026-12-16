# EmoReply 测试与生产构建结果（2026-12-17）

## 结论

全部测试通过，生产构建成功，产物满足发布要求（Android 为生产签名，桌面端为 Windows NSIS 安装包 + 便携版）。

## 测试执行结果

| 范围 | 命令 | 结果 |
|---|---|---|
| m1-core 单元/集成测试 | `python -m pytest tests -q`（Python 3.14.3，pytest 9.1.1） | **548 passed**（32.48s） |
| 桌面端 smoke（10 个套件） | `npm test` | **10/10 套件通过**（generate / sanitize / llm / tone / kb / ocr / settings 28 / profile-guard 10 / updater 45 / tray-menu 8） |
| 桌面端 UI 端到端 E2E | `node scripts/ui-e2e.js`（Electron 33.4.11 + CDP） | **PASS 51 / FAIL 0** |
| Android 单元测试 | `gradle :app:testDebugUnitTest` | `NO-SOURCE`（app 模块无 JVM 单测源），`BUILD SUCCESSFUL` |

> 说明：项目未提供独立的 Web 集成测试或 Android instrumentation 真机测试环境；m1-core 的 pytest 覆盖核心逻辑与模块间集成，桌面 UI E2E 覆盖真实 Electron 进程的端到端链路。

## 生产构建产物

### Android（生产签名 CN=EmoReply）

- 构建命令：`gradle -p android-app :app:assembleRelease :app:bundleRelease --offline --no-daemon`，`BUILD SUCCESSFUL`
- APK：`release/android/app-release.apk`，51,178,246 B，SHA-256 `269C7CAC5050796BAEBDFB743771D22A79C9EC9780249BD2ABDCA146E9432187`，`apksigner verify` 通过
- AAB：`release/android/app-release.aab`，25,519,045 B，SHA-256 `59D15E4800C6522ED57913C8CE8AFB451428495EF6FD8C7D8F4BEADBA6CEDCBB`，`signReleaseBundle` 成功

### 桌面端（Electron 33.4.11，electron-builder 25.1.8）

- 构建命令：`EMO_REPLY_EB_OUTPUT=... npm run dist`（`node scripts/pkg-semver.js --win --x64`），退出码 0
- NSIS 安装包：`release/desktop-installer/EmoReply-0.1.0-20261215-001-x64.exe`，105,979,936 B，SHA-256 `A48ECCE0880D8130CB616AD6CDF62910A5E56D9EEDF35F032006E2971369087E`
- 便携版：`release/desktop-installer/EmoReply-0.1.0-20261215-001-x64-portable.exe`，105,480,803 B，SHA-256 `CDB90B6B21E24118471728D51D313D3427F68438310F22BA26E727243C60B163`
- blockmap：`release/desktop-installer/EmoReply-0.1.0-20261215-001-x64.exe.blockmap`

> 说明：桌面端构建使用本机 electron-builder 默认未配置代码签名证书，因此 exe 为未签名产物（日志 `no signing info identified, signing is skipped`）；Android 使用仓库配置的生产签名。构建期间因本机 D 盘被其他并行任务占满且空间波动，桌面端 electron-builder 临时输出与依赖目录放在 S 盘，最终安装包已回写项目 `release/desktop-installer/`。