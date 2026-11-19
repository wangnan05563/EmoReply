# EmoReply 真机全面测试（Samsung S21 Ultra / arm64）

- 日期：2026-11-19
- 设备：Samsung SM-G9980（S21 Ultra），Android 15 / SDK 35，arm64-v8a，1440×3200，density 450（override 560）
- 包：`com.emoreply.poc`，versionCode `251302`，versionName `0.1.0-poc`
- APK：`release/build/app/outputs/apk/debug/app-debug.apk`，54,593,206 B
- 连接：无线调试，serial `adb-R5CR716VVEM-WUdLKV._adb-tls-connect._tcp`
- 结论：安装、首启、权限、设置、云端连通、PP-OCRv6-tiny 单图/12 张群聊批量、主题/关于页、10 次重启稳定性均通过；12 张 OCR 文本与模拟器基线逐字一致，arm64 批量平均约 285–290 ms/张、P90 444–484 ms。未触发真实微信/钉钉新通知捕获，未做真实聊天端到端 IME 生成（避免把真实会话发往云端）；云端生成器最小生成请求实测成功。

## 安装与首启

- `adb install -r -d` 覆盖旧 versionCode 251201，primaryCpuAbi=arm64-v8a，无安装失败。
- 清数据后进入 `OnboardingActivity`，4 页走马灯全部走通，末页“开始使用”回主界面。
- 首次授权引导三步全部走通：启用 EmoReply 键盘、通知/无障碍授权、完成第一次生成。
- 通知监听通过 `cmd notification allow_listener com.emoreply.poc/com.emoreply.poc.capture.NotifyCaptureService` 授权；无障碍通过 `enabled_accessibility_services` 追加 `com.emoreply.poc/com.emoreply.poc.capture.EmoReplyReaderService`。
- 应用数据从 `release/real-device/emoreply-data-backup.tar`（106,496 B）恢复：`shared_prefs/`、`databases/persona.db` 等恢复；云端配置恢复为 `https://api.deepseek.com/v1` / `deepseek-flash`，Key 已保存（未在证据中记录明文）。

## 权限与主界面状态

设置 EmoReply 为默认输入法后，按 Home 再回 `MainActivity`，状态显示：

```text
通知监听 ✓ · 输入法已启用 ✓ · 已设为默认 ✓
```

- 证据：`30-status-after-ime.xml`、`42-main-final-real.png`（截图含“输入法已启动”）。
- API Key 密码框聚焦时系统切到 Samsung HoneyBoard；普通文本输入框（模型名）聚焦时 EmoReply 自定义键盘正常显示（`26-ime-model-field-real.png`）。
- `adb shell ime set com.emoreply.poc/.ime.EmoReplyImeService` 可稳定设为默认；但 **force-stop 应用后系统默认输入法会回落 Samsung HoneyBoard**，这是系统对“被强制停止的默认 IME”的回退行为，不是应用崩溃；重新 `ime set` 后状态恢复全绿。

## 云端生成

- 主界面“测试连接”实际调用 `CloudLlmGenerator.generate(...)` 发起最小生成请求（system=“你是连通性测试”，current=“回复：OK”），不是只做 HTTP 探活。
- 真机结果：`连接成功：deepseek-flash · 4940ms`。
- 证据：`43-cloud-test-result-real.png`；恢复数据前的成功记录 `02-cloud-test.png`。
- 说明：没有把真实微信/钉钉会话送入云端，因此未做“真实聊天 → IME 读屏 → 候选 → 注入”的完整端到端生成；云端生成器链路的鉴权、请求、响应与耗时已实测。

## PP-OCRv6-tiny 单图

真机 `DebugOcrActivity` 连续 3 轮，内置 `ocr-selftest/chat.png`：

| 轮次 | detInferenceMs | recInferenceMs | totalMs | PSS KB | 行数 |
|---|---:|---:|---:|---:|---:|
| 0 | 56 | 52 | 170 | 224,713 | 4 |
| 1 | 123 | 74 | 200 | 236,943 | 4 |
| 2 | 72 | 61 | 135 | 237,156 | 4 |

三轮文本均为：

```text
对方：你到哪了？我在地铁上，马上到。
我：好，我在A口等你。
对方：今天中午吃什么？楼下新开了一家面馆
我：可以，十二点楼下见。
```

首轮 Activity elapsed 1,389 ms（含初始化）。

## PP-OCRv6-tiny 12 张真实群聊

- 样本：`release/mnn-spike/real-samples/group-samples` 的 12 张群聊 padded 图，运行时复制到 `files/ocr-samples/group-*.png`。
- 第一轮 Activity 总 elapsed **4,646 ms**，12/12 有结果，共 **285 行**；逐张 totalMs 为 444、266、226、274、420、600、302、201、137、135、273、144，平均 285 ms，P90 444 ms，PSS 峰值 259,902 KB。
- 连续复测 6 轮全部 12/12、每轮 285 行；后续每轮总 OCR totalMs 与 PSS：

| 轮次 | 总 totalMs | 平均 ms/张 | P90 ms | PSS 峰值 KB |
|---|---:|---:|---:|---:|
| 1 | 3,422 | 285 | 444 | 259,902 |
| 3 | 3,484 | 290 | 484 | 310,272 |
| 4 | 3,319 | 277 | 423 | 315,729 |
| 5 | 3,343 | 279 | 418 | 346,077 |
| 6 | 3,473 | 289 | 419 | 308,907 |

- 第 3 轮 Activity 端到端 elapsed 4,117 ms；后续 3 轮启动+完成的脚本观测约 6.8–7.8 s（包含切换 Activity / 结果页导航），OCR 本身仍在 3.3–3.5 s。
- 与模拟器基线 `group-results-final.json` 对比：**12/12 行数相等、12/12 recognized 文本逐字完全相等**；模拟器 57,804 ms，真机 4,646 ms，约快 12.4 倍。
- 证据：`group-results-real.json`、`group-results-real-round3.json`、`group-results-real-round4.json`、`group-results-real-round5.json`、`group-results-real-round6.json`、`27-ocr-real-rounds.png`、`28-group-batch-real.png`、`40-ocr-batch-round3-real.png`、`41-ocr-batch-round6-real.png`。

## 稳定性 / 热状态

- `force-stop` + `am start -W` 连续 10 次：10/10 `Status: ok`，进程 PID 每次更新，`FATAL EXCEPTION` 计数 **0**。
- 连续 6 轮 12 张 OCR 无崩溃；PSS 在 253–338 MB 间波动，未见单调泄漏（第 5 轮 346,077 KB 后第 6 轮回落 308,907 KB）。
- 热状态：`Thermal Status: 0`；AP 34.9°C、BAT 31.8°C、SKIN 33.4°C，未触发温控。
- 证据：`42-main-final-real.xml`（全绿状态）；OCR 轮次结果 JSON 见上。

## UI / 设置

- 设置页完整滚动到底：生成质量、语气强度、按关系自动调节、多风格候选、读屏范围、表情、深色模式、AMOLED、主题预设、动态取色、自定义强调色、触觉反馈、人设与关系、RAG 知识库、关于与更新、清除本地数据均可见且可交互，无崩溃。
- 深色模式：点“深色”后 Activity 重建为深色界面，状态卡/云端设置/生成质量均正确换肤；随后点“跟随系统”恢复，最终截图 `37-theme-restored-real.png`。
- 关于与更新：展开后显示 `0.1.0-poc`、内置仓库 `wangnan05563/EmoReply（GitHub releases）`、检查更新/立即更新入口；未执行安装更新。证据 `31-settings-bottom-real.png`、`33-settings-appearance-real.png`、`34-dark-mode-real.png`、`39-about-expanded-real.png`。

## 通知监听

`dumpsys notification` 显示监听器已注册并绑定：

```text
ComponentInfo{com.emoreply.poc/com.emoreply.poc.capture.NotifyCaptureService} (user 0):
android.service.notification.INotificationListener$Stub$Proxy@...
```

设备上存在 WeChat/DingTalk 的历史通知，但本轮没有新消息进入；为避免向真实联系人发消息，没有主动触发新的微信/钉钉通知，因此“收到新通知 → 自动出现候选”这一步未实测，仅确认监听器绑定与主界面“通知监听 ✓”。

## 结论与限制

- **通过**：arm64 debug 包安装/启动、首启引导、通知/无障碍/IME 权限、主界面三绿状态、云端生成器最小请求、PP-OCRv6-tiny 单图与 12 张真实群聊、6 轮 OCR 稳定性、10 次重启、设置页/深色/关于页。
- **性能**：真机 12 张群聊 OCR 平均 285–290 ms/张、P90 444–484 ms，远优于模拟器；PSS 253–338 MB，热状态正常。
- **未覆盖**：真实微信/钉钉新通知捕获；真实聊天 → IME 读屏 → 候选 → 注入的完整端到端生成；AMOLED 开关单独切换（仅验证深色模式，模拟器已覆盖 AMOLED）。
- **已知行为**：force-stop 应用会让系统默认 IME 回落 Samsung；重新设置后恢复。密码框聚焦时 Samsung 键盘接管，普通输入框 EmoReply 正常。

## 截图索引

`release/real-device/` 下：`30-status-after-ime.xml`、`31-settings-bottom-real.png`、`32-settings-middle-real.png`、`33-settings-appearance-real.png`、`34-dark-mode-real.png`、`35-theme-restored-real.png`、`37-theme-restored-real.png`、`38-cloud-test-restored-real.png`、`39-about-expanded-real.png`、`40-ocr-batch-round3-real.png`、`41-ocr-batch-round6-real.png`、`42-main-final-real.png`、`43-cloud-test-result-real.png`；此前截图 `01`–`29` 仍在同目录。
