# T06066 PP-OCRv6-tiny 生产化整包与模拟器验证

> 结论先行：**当前 ONNX Runtime + OpenCV 方案 No-Go。** OCR 功能可用，但 arm64 包的 OCR 直接成本约 **48.30MB**（模型仅 6.30MB），是 ML Kit OCR 资产 **13.56MB** 的 **3.56 倍**；50 张合成聊天布局样本平均 CER **6.83%**，深色小字混排 **16.12%**，不足以替换现有 OCR 主线。建议先做 MNN 或纯 Kotlin 图像预处理 spike，并补齐真实微信/钉钉截图后再评审。

- 日期：2026-11-19
- 设备：`E:\Android\avd\ocr_bench`，`emulator-5554`，Android 14 / API 34，x86_64，4 vCPU，6GB RAM
- 用户口径：**用 E 盘模拟器代替真机验证**；本轮没有真实 arm64 手机数据
- 工程：`D:\code\otherProjects\EmoReply`
- 任务：MTask T06066（来源 T06065）

---

## 1. 本轮做了什么

1. 用当前代码构建 x86_64 debug APK，安装到 E 盘模拟器；
2. 复跑 `DebugOcrActivity` 三轮，采集冷加载、det/rec、总耗时与 PSS；
3. 新增**仅 debug**批量评测入口 `DebugOcrBatchActivity`，读取应用内部 `files/ocr-samples`；
4. 生成 50 张 1080×2340 聊天布局样本（10 个场景 × 浅色/深色/小字/大字/深色小字含表情图片），逐张跑 OCR，计算 CER；
5. 拆解 arm64/x86_64 APK 的 models、OpenCV、ONNX Runtime、dex 体积，给出 go/no-go。

样本是**合成聊天布局代理样本**，不是用户真实微信/钉钉聊天记录；这一点在结论里按缺口处理，不能当作“真实样本验收通过”。

---

## 2. 整包体积表

### 2.1 实测 APK

| 指标 | arm64-v8a debug | x86_64 debug | 说明 |
|---|---:|---:|---|
| APK 文件大小 | **54,576,798 B / 52.05 MiB** | **91,226,359 B / 87.00 MiB** | x86 包只用于模拟器 |
| zip 解压总量 | 62,185,326 B / 59.30 MiB | — | 未压缩条目总量 |
| dex | 11.14 MiB | 11.15 MiB | 14 个 dex |
| OCR models | **6.01 MiB** | **6.01 MiB** | det 1.78MB + rec 4.46MB + yml 0.05MB |
| `libopencv_java4.so` | **21.61 MiB** | **53.21 MiB** | 最大单项 |
| `libonnxruntime.so` | **17.08 MiB** | **20.43 MiB** | 第二大项 |
| `libc++_shared.so` | 1.27 MiB | 1.22 MiB | 可能被其他 native 依赖共享 |
| OCR JNI | 0.10 MiB | 0.09 MiB | `libonnxruntime4j_jni.so` |
| **OCR 直接成本**（models+OpenCV+ORT+JNI+libcxx） | **46.06 MiB / 48.30MB** | **80.95 MiB / 84.88MB** | 不含 dex/res |
| OCR 直接成本 / ML Kit 13.56MB | **3.56×** | 6.26× | 单位统一按十进制 MB |

> 口径：APK 文件大小是压缩后的文件；各分项是 zip 内未压缩大小。`libc++_shared.so` 不是 OCR 独占，列入“直接成本”偏保守。

### 2.2 与 ML Kit OCR 资产对比

- ML Kit OCR 资产基线：**13.56MB**。
- 当前 PP-OCR 模型文件：**6.30MB**（实际只占小头）。
- 当前 arm64 OCR 直接成本：**48.30MB**，是基线的 **3.56 倍**。
- 结论：**“模型 6.3MB、整包反而更大”成立**；体积问题不在模型，而在 OpenCV（21.61MiB）和 ONNX Runtime（17.08MiB）两个 native 运行时。

### 2.3 瘦身路径评估（估算，未实测）

| 方案 | OCR 直接成本估算 | 结论 |
|---|---:|---|
| 现状（ORT + OpenCV） | 48.30MB | 已实测，No-Go |
| 去 OpenCV、保留当前 ORT | 约 24–26MB（ORT 17.9 + 模型 6.3 + 纯 Kotlin 预处理） | 仍约 1.8× 基线；需要重写旋转/裁剪/轮廓等预处理，工作量大，不能直接验收 |
| MNN + 转换后的 det/rec | **约 10–14MB（待 spike 实测）** | 唯一有机会接近 13.56MB 的方向；`libMNN` 与模型转换后的实际体积必须实测，不能先承诺 |
| 定制 ORT（裁剪算子/无 OpenCV） | 约 10–16MB（待实测） | 也可能接近基线，但定制构建/维护成本高，优先级低于 MNN |

> 表内“约”均为**工程估算**，不是 APK 实测；T06066 的整包验收不能拿估算当结论。若走 MNN，需要先做一个最小 demo：det/rec ONNX 转 MNN、arm64 `.so` + 模型 + 纯 Kotlin 预处理一起打包，量实际 APK 增量。

---

## 3. 50 张聊天布局样本 CER

### 3.1 样本口径

- 50 张，1080×2340，聊天区从 y=260 裁到 y=2150；每张 10 条短消息；
- 10 个场景：迟到、午饭、快递、加班、房租、孩子作业、医院挂号、旅游改期、购物退款、邻居噪音；
- 5 种样式：浅色 28px、深色 28px、浅色小字 22px、浅色大字 34px、深色小字 22px 含表情/图片消息；
- 每张图有逐行 ground truth；CER 采用 NFKC 归一化、去空白、字符级 Levenshtein。

### 3.2 结果

| 样式 | 样本数 | CER 均值 | 过滤后 CER 均值 | 平均耗时 | PSS 峰值 |
|---|---:|---:|---:|---:|---:|
| 浅色 | 10 | **1.76%** | 0.48% | 1574ms | 147,820KB |
| 深色 | 10 | **11.55%** | 3.14% | 1779ms | 141,000KB |
| 浅色小字 | 10 | **4.26%** | 0.63% | 1641ms | 154,700KB |
| 浅色大字 | 10 | **0.49%** | 0.15% | 1260ms | 149,864KB |
| 深色小字含表情图片 | 10 | **16.12%** | 11.02% | 1673ms | 149,285KB |
| **总体** | **50** | **6.83%** | **3.09%** | **1585ms** | **154,700KB** |

补充指标：

- 逐字完全正确：**12/50（24%）**；
- CER ≤5%：**26/50（52%）**；
- CER ≤10%：**31/50（62%）**；
- 总体中位 CER：**4.49%**；P90：**15.38%**；最大：**24.62%**。

### 3.3 错误模式

1. **深色模式孤立噪声**：深色图常出现 `2`、`9`、`A`、`e`、`0` 等 1 字符误检；这些行在 raw CER 里被计为插入错误，过滤后 CER 从 11.55% 降到 3.14%。生产链路若保留 `recScoreThresh=0.0f`，需要补低置信/单字符过滤，否则会污染回复上下文。
2. **深色小字 + 表情/图片**：22px 深色背景、表情和图片缩略图同时出现时 CER 最高（平均 16.12%，最大 24.62%）；部分消息被拆成两行或漏字（如“带伞了吗”“别担心”）。
3. **标点/全半角**：`？`/`?` 等差异贡献少量 CER；NFKC 后仍保留部分差异。
4. **浅色/大字**：大字 34px 的 CER 0.49%，是最稳的场景；浅色 28px 1.76%，可用于上线前回归基线。

> 重要限制：这 50 张是**合成聊天布局代理样本**，不是从用户微信/钉钉账户导出的真实截图。它能暴露小字、深色、表情、图片消息的下限，但**不能替代 50–100 张真实截图验收**。T06066 的“真实样本 CER 表”仍为缺口。

---

## 4. 模拟器性能表

### 4.1 自检图（`DebugOcrActivity`，1080×1500）

| 轮次 | det | rec | 总耗时 | PSS |
|---|---:|---:|---:|---:|
| 冷加载 | — | — | cold=**550ms** | — |
| round 0 | 4395ms | 6818ms | **11,237ms** | 128,166KB |
| round 1 | 5814ms | 2891ms | **8,772ms** | 159,124KB |
| round 2 | 5279ms | 2085ms | **7,783ms** | 159,232KB |

- `detShape=1x3x640x448`，4 行文本全部正确；
- 同一 APK 在批量任务中首张 6.4s、后续 0.5–2.6s；自检三轮仍偏高，属于宿主/模拟器争抢下的单图重复观测，不作为稳态吞吐。

### 4.2 50 张批量任务（稳态）

| 指标 | 值 |
|---|---:|
| 平均总耗时 | **1585ms** |
| 中位耗时 | 1288ms |
| P90 | 2515ms |
| 最大 | 6429ms（首张冷启动） |
| 最小 | 521ms |
| 平均 PSS | 129,182KB（约 126MB） |
| PSS 峰值 | **154,700KB（约 151MB）** |
| 总批次耗时 | 96,522ms（含 50 张解码/裁剪/识别） |

- 设备是 **x86_64 模拟器**，不是 arm64 真机；不能据此承诺 arm64 冷加载、稳态 PSS、崩溃率。
- 已把 qemu 设为 High 优先级；构建/宿主并发会显著抬高 det/rec，性能数据需在干净宿主复测。

---

## 5. Go / No-Go

### 5.1 结论：**No-Go（当前运行时）**

不满足进入正式接入的三个硬条件：

1. **体积**：arm64 OCR 直接成本 48.30MB，是 ML Kit 13.56MB 的 3.56×；模型只占 6.30MB，OpenCV+ORT 占 38.8MB。
2. **真实样本**：只有 50 张合成代理样本；没有真实微信/钉钉 50–100 张截图和真实标注，不能证明线上分布可用。
3. **设备形态**：只有 x86_64 模拟器；没有 arm64 冷加载/稳态 PSS/崩溃率。

### 5.2 可以做的前置动作

- **MNN spike（优先）**：ONNX → MNN，测 `libMNN.so` + 转换模型 + 纯 Kotlin 预处理的实际 arm64 增量；目标 ≤13.56MB，达不到就不进入主线。
- **去 OpenCV 的纯 Kotlin 预处理**：先量工作量和精度损失，再决定是否作为 MNN 失败后的备选。
- **低置信过滤**：至少过滤 1–2 个 ASCII 字符的孤立检测行，解决深色模式的 raw CER 噪声；过滤后 CER 3.09%，但仍不能替代真实样本。
- **真实截图集**：请提供 50–100 张脱敏微信/钉钉截图（覆盖小字、深色、表情、图片消息），补 CER 表。
- **arm64 复测**：在目标机型上用同一 50 张图跑冷加载/稳态/ PSS/崩溃率；本轮模拟器结果只能作为 x86 参考。

### 5.3 Feature flag 口径

T06066 原描述要求“不改动现有 ML Kit 主线，feature flag 控制”。当前代码已在 T06065/T06072 将 `ppocr-sdk` 接入主包，严格按原约束应补一个构建开关/flavor，默认不替换 ML Kit；在 MNN 体积、真实样本、arm64 三项未通过前，不应把 PP-OCR 设为生产默认。本轮**没有改动生产识别链路**，只新增 debug 评测入口和证据脚本。

---

## 6. 代码与证据

### 6.1 代码改动（仅 debug 评测）

- `android-app/app/src/debug/java/com/emoreply/poc/DebugOcrBatchActivity.kt`
  - 读取 `files/ocr-samples/manifest.json`，逐张裁剪聊天区、调用 `PaddleOcrEngine.recognize`，写 `results.json`；不进入正式读屏流程。
- `android-app/app/src/debug/AndroidManifest.xml`
  - 增加 `DebugOcrBatchActivity`，release 包不包含。

### 6.2 脚本

- `docs/evidence/T06066/generate_chat_samples.py`：生成 50 张合成聊天布局样本与 manifest；
- `docs/evidence/T06066/compute_cer.py`：CER / 延迟 / PSS 汇总；
- `docs/evidence/T06066/apk_size_report.py`：APK 分项体积表。

### 6.3 产物

- `release/ocr-bench/app-debug-arm64-v8a.apk`（52.05 MiB）
- `release/ocr-bench/app-debug-x86_64-batch.apk`（87.00 MiB）
- `release/ocr-bench/ocr-samples/manifest.json`
- `release/ocr-bench/ocr-samples/results.json`
- `release/ocr-bench/ocr-samples/cer-summary.json`
- `release/ocr-bench/apk-size.json`
- `release/ocr-bench/gradle-x86_64.out.log` / `gradle-batch2.out.log`

### 6.4 构建命令

```powershell
$env:JAVA_HOME='E:\Android\jdk17\jdk-17.0.20.1+1'
$env:GRADLE_USER_HOME='D:\code\Data_Gradle'
$env:ANDROID_HOME='E:\Android\sdk'
E:\Android\gradle-8.9\bin\gradle.bat -p D:\code\otherProjects\EmoReply\android-app `
  assembleDebug -PtargetAbi=x86_64 -Pkotlin.compiler.execution.strategy=in-process --offline
```

- `DebugOcrActivity`：`adb shell am start -n com.emoreply.poc/.DebugOcrActivity`
- 批量评测：`adb shell am start -n com.emoreply.poc/.DebugOcrBatchActivity`

---

## 7. 未闭环项（T06066 不能标 verified）

- [ ] 真实微信/钉钉 50–100 张截图 CER（本轮只有合成代理样本）；
- [ ] arm64 真机/arm64 模拟器的冷加载、稳态 PSS、崩溃率（本轮只有 x86_64 模拟器）；
- [ ] MNN 或去 OpenCV 的 arm64 实测整包增量（本轮只有估算）；
- [ ] release APK 的最终体积（debug 包已量；release 构建在本机 Gradle 任务 `ppocr-sdk:generateReleaseLintModel` 失败，原因是离线仓库缺少 `androidx.profileinstaller:profileinstaller:1.3.0` 的 AAR，未取得 release 产物）。

> 因此本轮只回写阶段结论与证据，**不把 T06066 标 done/verified**；先按上述前置动作继续收敛。
