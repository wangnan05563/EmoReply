# 端侧 LLM 自动下载与 APK 打包方案评估

> 任务：T06063（EmoReply 三期）  
> 范围：Android 端现有 MediaPipe GenAI 端侧 LLM 的模型分发、下载、校验、存储与 APK 打包方案  
> 证据口径：代码与构建产物为实测；模型体积为官方发布页/项目内既有实测留痕，标注「约」；未实测项显式标「待验证」。

## 0. 结论先行

| 问题 | 结论 |
| --- | --- |
| 是否把 2B 级模型打进 APK | **不建议**。Gemma 2 2B int8 约 2.7GB，远超 APK 主体 100–200MB 约束，且应用商店/分发链路无法承受 |
| 是否把 270M 级模型打进 APK | **默认不内嵌**。270M int8 约 0.3GB，仍会把 46MB 的 APK 推到约 350MB；即使 int4 压到约 150MB，也只剩很少余量，收益不抵成本 |
| 推荐分发方式 | **APK 只带推理引擎，模型全部动态下载**；首次使用端侧模型时由前台服务下载到 `filesDir/models/`，支持断点续传、校验、失败重试 |
| 轻量兜底 | 保留现有「本地模板桩」作为零模型兜底；不把模板/分类器包装成「轻量 LLM」内嵌，避免概念混淆 |
| 体积目标 | APK 维持当前约 46MB（debug，arm64-v8a）；模型独立计量，不纳入 APK 体积 |

一句话：**模型是「可更新的数据资产」，不是「安装包内容」；APK 负责推理引擎与下载器，模型负责按需下发。**

## 1. 现状基线

### 1.1 运行时与模型格式

- 运行时：`com.google.mediapipe:tasks-genai:0.10.35`，Android `LlmInference`，仅 `arm64-v8a`。
- 模型格式：MediaPipe `.task`（Gemma 系列）；`OnDevicePresets` 中还列出一个 `.bin`（Gemma 1.1 2B int4）作为备选。
- 当前模型**不随 APK 打包**：`MediaPipeOnDeviceGenerator` 从用户指定路径或应用私有目录加载 `.task`。
- 现有预制项（`OnDevicePresets.kt`）：

| 预制项 | 参数量 | 量化 | 文件 | 体积（约） | 备注 |
| --- | --- | --- | --- | --- | --- |
| Gemma 2 2B · int8 | 2B | int8 | `gemma2-2b-it-cpu-int8.task` | 2.7GB | 官方 MediaPipe 示例默认；内存门槛高 |
| Gemma 1.1 2B · int4 | 2B | int4 | `gemma-1.1-2b-it-cpu-int4.bin` | 1.5GB | 注意是 `.bin`，非 `.task` |
| Gemma 3 270M · int8 | 270M | int8 | `gemma-3-270m-it-int8.task` | 0.3GB | 最小、最快；需登录 Kaggle 获取 |
| Gemma 3n E2B · int4（评估项） | E2B | int4 | `.task` | 1.5GB | 多模态能力，但 6GB RAM 门槛；三期不默认启用 |

> 体积以官方发布页与项目内实测留痕为准；不同版本/量化档位会有差异，落地前以 `Content-Length` 与下载后 `length()` 双重核对。

### 1.2 当前下载实现（代码事实）

`MediaPipeOnDeviceGenerator.ensureDownloaded(dir, url, onProgress)`：

- 使用 `HttpURLConnection` GET，`connectTimeout/readTimeout` 未单独设置（依赖系统默认）；
- 目标文件名取 URL 末段，已存在且非空即复用；
- 下载中只回调累计字节数，**没有**：
  - Range 断点续传；
  - 前台服务/通知进度；
  - 进程死亡恢复；
  - SHA256/签名校验；
  -  WiFi/移动数据确认；
  - 并发去重与取消；
  - 磁盘空间预检。
- 失败时删除半成品（`discardPartial`），但进程被杀时 `.part` 残留可能被误判为成品。

`MainActivity` 的「下载模型」按钮在 `updateExecutor` 线程里直接调用上述方法，页面离开/进程后台时没有保活，长下载容易被系统回收。

### 1.3 APK 体积基线

| 产物 | 大小 | 说明 |
| --- | --- | --- |
| `app-debug.apk` | 48,355,495 B（约 46.1MB） | 含 ML Kit OCR、MediaPipe GenAI AAR、R8 未开启的 debug 包 |
| 模型 | 0.3–2.7GB | 不随包；当前全部外置 |

结论：APK 本身离 100MB 还有约 54MB 余量，但离「内嵌 270M int8」的 ~300MB 差距很大；内嵌 2B 更不可行。

## 2. 内嵌 vs 动态下载

| 维度 | 直接打包进 APK | 动态下载（推荐） |
| --- | --- | --- |
| 安装包体积 | +0.3–2.7GB；应用商店/侧载都难接受 | APK 保持 ~46MB |
| 首次启动 | 安装即用，离线可用 | 首次需下载；可先走云端/模板 |
| 下载/更新时间 | 随 APK 更新，全量重下 | 模型独立更新，可灰度、可回滚 |
| 存储占用 | 安装包 + 解压/复制可能双份 | 只在 `filesDir` 一份（安装包不含模型） |
| 低端机 | 安装即失败/存储不足 | 用户可选不下；不下载也能用云端/模板 |
| 应用商店合规 | 包体上限、审核、CDN 成本高 | 需说明下载行为与流量消耗 |
| 开发成本 | 低（asset 复制） | 中（下载器、校验、续传、前台服务、状态机） |
| 安全/完整性 | APK 签名保护 | 必须额外做 HTTPS + SHA256 + 大小校验 |
| 模型迭代 | 受 APK 发版节奏约束 | 模型清单可独立发版 |

### 2.1 内嵌的硬约束

1. **AAPT 压缩**：`.task` 是二进制资源，若被压缩，运行时需先复制到可读路径；必须在 `androidResources.noCompress += "task"` 或使用 `assets` + 首次复制，否则加载失败/启动变慢。
2. **双份存储**：APK 内 asset 不能被 MediaPipe 直接按文件路径读取，必须复制到 `filesDir`，安装包与运行时各占一份。
3. **ABI**：当前仅 `arm64-v8a`；x86 模拟器无法安装/运行，验证需真机或 arm64 AVD。
4. **商店限制**：Google Play 基包上限 200MB（可用 Asset Delivery/PAD），国内商店上限各异；2B 模型必然超限。
5. **更新成本**：模型每换一版都要重新发 APK，无法只换模型。

### 2.2 内嵌的适用边界

只有同时满足以下条件才考虑内嵌：

- 模型文件 ≤ 100MB（给 APK 主体留 ≤100MB）；
- 该模型能覆盖「无网首次启动」的核心场景；
- 模型许可允许随 APK 再分发；
- 有 `noCompress` + 首次复制 + 低存储机型降级方案；
- 应用商店明确允许该包体。

以当前 Gemma 3 270M int8（约 0.3GB）为例，不满足 ≤100MB；int4 约 150MB 也只能勉强落在 200MB 边缘，仍建议动态下载。

## 3. 动态下载方案设计

### 3.1 组件选择

| 方案 | 优点 | 缺点 | 结论 |
| --- | --- | --- | --- |
| `HttpURLConnection`（现状） | 无额外依赖 | 无续传、无通知、无进程恢复 | 仅保留为兜底 |
| OkHttp + Foreground Service | 可控 Range、超时、重试、取消；通知进度 | 需自建状态机与保活 | **推荐** |
| Android `DownloadManager` | 系统托管、断点续传、通知 | 无法直接回调细粒度进度；私有目录/校验控制弱 | 备选（大文件、可接受系统 UI） |
| WorkManager | 约束（WiFi/充电）、进程死亡恢复 | 大文件前台体验弱；需要 expedited/foreground | 与 Foreground Service 组合 |

推荐：**OkHttp 下载 + Foreground Service（`dataSync` 类型）**；若产品允许系统下载 UI，可用 `DownloadManager` 降低开发量。

### 3.2 模型清单（Manifest）

服务端/内置 JSON：

```json
{
  "schemaVersion": 1,
  "models": [
    {
      "id": "gemma-3-270m-it-int8",
      "displayName": "Gemma 3 270M int8",
      "fileName": "gemma-3-270m-it-int8.task",
      "url": "https://cdn.example.com/models/gemma-3-270m-it-int8.task",
      "sizeBytes": 314572800,
      "sha256": "…",
      "minRamMb": 3072,
      "quantization": "int8",
      "parameters": "270M",
      "license": "Gemma Terms",
      "minAndroidApi": 26
    }
  ]
}
```

清单本身用 HTTPS 获取，内置一份「已知模型」兜底；`sha256` 与 `sizeBytes` 必须来自可信发布流程，不能由客户端猜测。

### 3.3 状态机

```text
NOT_INSTALLED
  └─(用户确认/自动策略)→ QUEUED
        └→ DOWNLOADING ⇄ PAUSED
              ├→ VERIFYING → INSTALLED
              └→ FAILED（可重试）
INSTALLED → (新版本) UPDATE_AVAILABLE → DOWNLOADING…
```

状态持久化到 `SharedPreferences`/DataStore：`modelId`、`bytesDownloaded`、`totalBytes`、`etag`、`lastModified`、`sha256`、`updatedAt`。进程重启后从 `.part` + `bytesDownloaded` 恢复。

### 3.4 断点续传

- 首次请求记录 `ETag`/`Last-Modified`；
- 续传请求带 `Range: bytes=<existing>-`；
- 服务端返回 `206 Partial Content` 且 `Content-Range` 起点匹配才继续；返回 `200` 说明服务端不支持 Range，删除 `.part` 重下；
- 服务端 `416`（范围越界）→ 删除 `.part` 重下；
- 写入 `.part`，每 N MB `flush + fsync`（或 `FileOutputStream.fd.sync()`），完成后校验再原子 `rename` 为最终文件；
- 校验失败删除最终文件并回到 `FAILED`，禁止继续加载损坏模型。

### 3.5 网络与用户确认

- 默认 **WiFi-only**；移动网络首次下载弹确认（显示预计流量 = `sizeBytes`）；
- 可在设置中改为「允许移动网络下载」，但每次大文件仍提示；
- 漫游/计费网络默认拒绝；
- 下载中网络切换：暂停并提示，不静默失败；
- 低电量/省电模式：可暂停，避免被系统杀。

### 3.6 存储与目录

```text
filesDir/
  models/
    <modelId>/
      model.task          # 最终文件（只读）
      model.task.part     # 下载中
      manifest.json       # 版本/校验元数据
```

- 下载前检查 `StatFs` 可用空间 ≥ `sizeBytes * 1.2`；
- 磁盘不足：明确提示所需/可用，不进入下载；
- 卸载应用即清理；设置页提供「删除模型」与占用统计；
- 不写外部存储，避免 scoped storage 与权限问题。

### 3.7 前台服务与进度

- `ModelDownloadService : Service`，`startForeground` + `dataSync` 类型；
- 通知：模型名、百分比、已下载/总大小、暂停/取消；
- 通知渠道低优先级，不打扰；
- 进度通过 `StateFlow<ModelState>` 暴露给设置页；
- 用户取消：`Call.cancel()` + 删除 `.part` + 状态 `NOT_INSTALLED`；
- 重试：指数退避（1s/2s/4s/8s，最多 3 次），仅对 5xx/超时/网络中断重试；4xx 不重试并提示。

### 3.8 校验

- 下载前：`Content-Length` 与清单 `sizeBytes` 不一致 → 拒绝；
- 下载后：文件大小 + SHA256 双重校验；
- 校验在 IO 线程，进度显示「校验中…」；
- 校验失败：删除文件，记录 `FAILED_CHECKSUM`，允许重试/换源；
- 只允许 `https`；重定向最多 3 次，禁止降级到 http；
- 文件名由清单固定，不取 URL 末段（防路径穿越/覆盖）。

### 3.9 并发与幂等

- 同一 `modelId` 同时只允许一个下载任务（内存锁 + 数据库状态）；
- 重复点击「下载」直接订阅现有任务，不新建；
- 多模型队列串行下载，避免抢占带宽/存储；
- 已安装且校验通过 → 直接 `INSTALLED`，不重复下载。

## 4. 与现有代码的接入

### 4.1 新增 `ModelManager` 单例

```kotlin
data class ModelSpec(
    val id: String,
    val displayName: String,
    val fileName: String,
    val url: String,
    val sizeBytes: Long,
    val sha256: String,
    val minRamMb: Int,
    val quantization: String,
    val parameters: String,
)

sealed interface ModelState {
    data object NotInstalled : ModelState
    data class Queued(val modelId: String) : ModelState
    data class Downloading(
        val modelId: String,
        val bytes: Long,
        val total: Long,
        val etag: String?,
    ) : ModelState
    data object Verifying : ModelState
    data class Installed(val modelId: String, val file: File) : ModelState
    data class Failed(val modelId: String, val reason: String, val retryable: Boolean) : ModelState
}

interface ModelManager {
    fun observe(modelId: String): StateFlow<ModelState>
    suspend fun enqueue(spec: ModelSpec, allowMetered: Boolean): Result<File>
    fun pause(modelId: String)
    fun cancel(modelId: String)
    fun installedFile(modelId: String): File?
    fun verify(file: File, spec: ModelSpec): Boolean
    fun delete(modelId: String)
    fun diskUsageBytes(): Long
}
```

实现要点：

- `ModelManager.get(context)` 单例，内部持有 `OkHttpClient`、`CoroutineScope(SupervisorJob + Dispatchers.IO)`、`StateFlow`；
- `enqueue` 前检查 `spec.sizeBytes`、磁盘、网络、已安装；
- `installedFile` 返回最终路径，`GeneratorSettings.isOnDeviceReady` 改为调用它（不再只看用户手填路径）；
- `MediaPipeOnDeviceGenerator.create` 仍按文件路径加载；加载失败返回 null，管线回落云端/桩（现有逻辑保留）；
- 设置页的「下载模型」按钮改为 `ModelManager.enqueue`，删除旧的 `ensureDownloaded` 直接调用；旧方法保留为兼容/兜底；
- `OnDevicePresets` 保留为「推荐清单」，新增 `ModelSpec` 映射；用户仍可手动 `adb push` 并填路径（高级模式）。

### 4.2 兼容策略

| 场景 | 行为 |
| --- | --- |
| 旧版本已 `adb push` 模型并填了路径 | 继续按路径加载，不强制迁移 |
| 新下载模型 | 写入 `filesDir/models/<id>/model.task`，自动回填路径 |
| 模型损坏/校验失败 | 不加载，提示重新下载；云端/模板仍可用 |
| 无网络首次启动 | 云端不可用 → 本地模板桩；不阻塞输入 |
| 端侧与云端同时可用 | 维持现有「端侧优先」；设置页明确显示当前后端 |

## 5. 内嵌轻量模型的评估结论

| 候选 | 体积（约） | 内嵌后 APK | 结论 |
| --- | --- | --- | --- |
| Gemma 3 270M int8 | 0.3GB | ~350MB | 不满足 100–200MB，放弃 |
| Gemma 3 270M int4 | 0.15GB | ~196MB | 贴上限、风险高；仅当商店允许且无下载条件时评估 |
| Gemma 2 2B int8 | 2.7GB | ~2.75GB | 不可行 |
| 非 LLM 轻量分类/模板 | <10MB | ~56MB | 可作为「无模型兜底」，但不是 LLM，不纳入本任务 |

**推荐**：不内嵌 LLM；APK 保持 ~46MB；端侧模型全部动态下载；本地模板桩作为零模型兜底。若产品强要求「安装即离线可用」，再单独立项评估 270M int4 内嵌，并接受 ~196MB 包体与双份存储。

## 6. 验证计划（E:\Android）

### 6.1 构建验证

```powershell
$env:JAVA_HOME='D:\code\Java\zulu17.52.17-ca-jdk17.0.12-win_x64'
$env:GRADLE_USER_HOME='D:\UserData\Data_Gradle'
& 'E:\Android\gradle-8.9\bin\gradle.bat' -p 'D:\code\otherProjects\EmoReply\android-app' assembleDebug --offline
```

验收：

- `BUILD SUCCESSFUL`；
- APK 存在且可被 `aapt dump badging` 解析；
- APK 体积与基线差异 ≤5%（本任务不新增模型资产）。

### 6.2 下载器测试矩阵

| 用例 | 步骤 | 期望 |
| --- | --- | --- |
| 首次下载 | WiFi，点下载 | 进度通知、完成后 SHA256 通过、状态 INSTALLED |
| 断点续传 | 下载 50% 杀进程/断网，重进 | 从 `.part` 续传，不从头开始 |
| Range 不支持 | 服务端返回 200 | 删除 `.part` 重下，最终校验通过 |
| 校验失败 | 篡改文件/错误 sha256 | 状态 FAILED_CHECKSUM，不加载，可重试 |
| 磁盘不足 | 填充存储至 <1.2×size | 下载前明确提示，不写半成品 |
| 移动网络 | 仅移动网络，未确认 | 弹流量确认；拒绝则不下载 |
| 并发点击 | 连续点 3 次 | 只一个任务，其余订阅 |
| 进程死亡 | 下载中 `am force-stop` | 重启后可恢复/可重试，不残留损坏成品 |
| 模型加载 | 下载完成后开启端侧 | `MediaPipeOnDeviceGenerator.create` 成功；失败回落云端/桩 |
| 无网 + 无模型 | 飞行模式 | 不崩溃，走模板桩并提示 |

### 6.3 真机/模拟器边界

- 当前 APK 仅 `arm64-v8a`：x86_64 模拟器不能作为端侧推理验证环境；需 arm64 真机或 arm64 AVD。
- 低 RAM 机型（<4GB）：270M 可试，2B 不建议；加载失败必须回落，不得 OOM 崩溃。
- 存储 <1GB：下载前拒绝并提示清理。
- Android 13+ 通知权限：前台服务通知需 `POST_NOTIFICATIONS`，拒绝后仍应能下载（静默进度），不能阻塞。

## 7. 风险与待验证

| 风险 | 影响 | 缓解 |
| --- | --- | --- |
| 模型 CDN 不稳定/限速 | 下载失败、用户流失 | 多源、重试、断点续传、可恢复 |
| Kaggle 鉴权链接过期 | 无法下载 | 不把 Kaggle 页面链接当直链；用自有 CDN/带签名 URL |
| 模型许可 | 合规风险 | 下载前展示许可；仅允许清单内模型 |
| 校验缺失 | 加载损坏模型崩溃 | 强制 SHA256 + size；失败不加载 |
| 前台服务被厂商杀 | 下载中断 | 持久化 `.part`；WorkManager 兜底；重进恢复 |
| 包体/商店限制 | 上架失败 | 不内嵌大模型；APK 维持 ~46MB |
| 端侧优先导致云端“未生效” | 用户以为云端失败 | 设置页显示当前后端；日志记录 backend；本任务已在 IME 日志补 `backend=` |

## 8. 本次回写

- 本文件为 T06063 的方案评估与接口设计交付物；未修改运行时代码。
- 后续实施项（下载器、ModelManager、前台服务、校验、设置页接入）应建派生任务，不在本单直接铺开。
