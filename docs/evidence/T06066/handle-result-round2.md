# T06066 第二轮阶段处理结果（整包 + 模拟器 CER，任务保留 todo）

## 根因 / 现状

PP-OCR 的体积不是“模型大”，而是 native 运行时大：arm64 debug APK 52.05MiB 中，**models 仅 6.01MiB**，`libopencv_java4.so` 21.61MiB、`libonnxruntime.so` 17.08MiB，OCR 直接成本 **46.06MiB / 48.30MB**，是 ML Kit OCR 资产 13.56MB 的 **3.56 倍**。x86_64 模拟器包为 87.00MiB，OpenCV 单项 53.21MiB。当前运行时无法满足 ≤13.56MB 的整包目标，“模型 6.3MB、整包反而更大”成立。

## 影响范围

- 只影响 **OCR 接入选型与包体**；未改动正式读屏/回复链路。
- 当前工程 `ppocr-sdk` 已在主包（T06065 起），与 T06066 原描述“不改动 ML Kit 主线、feature flag 控制”存在口径冲突；本轮没有回退或改主线，正式默认接入仍需开关隔离。
- 50 张样本是**合成聊天布局代理样本**，不是真实微信/钉钉截图，不能替代“真实样本”验收。

## 修复 / 改动（仅 debug 评测与证据）

- 新增 `android-app/app/src/debug/java/com/emoreply/poc/DebugOcrBatchActivity.kt`：读取内部 `files/ocr-samples/manifest.json`，裁剪聊天区后逐张 OCR，写 `results.json`；release 不包含。
- 修改 `android-app/app/src/debug/AndroidManifest.xml`：注册 `.DebugOcrBatchActivity`，仅 debug。
- 新增脚本：
  - `docs/evidence/T06066/generate_chat_samples.py`（50 张合成聊天布局样本）；
  - `docs/evidence/T06066/compute_cer.py`（CER/延迟/PSS 汇总）；
  - `docs/evidence/T06066/apk_size_report.py`（APK 分项体积）。
- 报告：`docs/T06066-PP-OCR生产化整包与模拟器验证.md`。

## 验证（实测证据）

### 1) 整包体积

| 项 | arm64-v8a debug | x86_64 debug |
|---|---:|---:|
| APK 文件 | 54,576,798B / 52.05MiB | 91,226,359B / 87.00MiB |
| OCR models | 6.01MiB | 6.01MiB |
| OpenCV | 21.61MiB | 53.21MiB |
| ONNX Runtime | 17.08MiB | 20.43MiB |
| OCR 直接成本 | 46.06MiB / 48.30MB | 80.95MiB / 84.88MB |
| vs ML Kit 13.56MB | **3.56×** | 6.26× |

Release 构建未取得产物：`ppocr-sdk:generateReleaseLintModel` 在 `--offline` 下缺少 `androidx.profileinstaller:profileinstaller:1.3.0` 的 AAR；体积表基于 debug 包，native 成本口径可参考，但不当作已签名 release 包数据。

### 2) 模拟器 OCR

设备：`E:\Android` 的 `ocr_bench` AVD，`emulator-5554`，Android 14 / x86_64 / 4 vCPU / 6GB（**不是 arm64 真机**）。

- 冷加载 **550ms**；
- `DebugOcrActivity` 三轮总耗时 **11,237 / 8,772 / 7,783ms**，PSS 128,166 / 159,124 / 159,232KB（宿主争抢下偏高）；
- 50 张批量：平均 **1,585ms**，中位 1,288ms，P90 2,515ms，最大 6,429ms（首张冷启动），PSS 平均 129,182KB、峰值 154,700KB。

### 3) 50 张 CER

| 样式 | CER 均值 | 过滤后 | 平均耗时 |
|---|---:|---:|---:|
| 浅色 28px | 1.76% | 0.48% | 1,574ms |
| 深色 28px | 11.55% | 3.14% | 1,779ms |
| 浅色小字 22px | 4.26% | 0.63% | 1,641ms |
| 浅色大字 34px | 0.49% | 0.15% | 1,260ms |
| 深色小字 + 表情/图片 | **16.12%** | 11.02% | 1,673ms |
| **总体** | **6.83%** | **3.09%** | **1,585ms** |

- 完全正确 12/50（24%）；CER ≤5% 26/50（52%）；≤10% 31/50（62%）；总体中位 4.49%，P90 15.38%，最大 24.62%。
- 深色模式主要误差是 1–2 个 ASCII 字符的孤立误检行（`2/9/A/e/0`），过滤后 11.55%→3.14%；深色小字混排仍有缺字/拆行（如“带伞了吗”“别担心”）。
- **样本为合成聊天布局，不是真实微信/钉钉截图**；真实样本 CER 仍是缺口。

## 结论：No-Go（当前运行时）

不满足正式接入三项硬条件：

1. arm64 OCR 直接成本 48.30MB，远超 13.56MB 基线；
2. 只有合成样本，没有真实 50–100 张微信/钉钉截图 CER；
3. 只有 x86_64 模拟器，没有 arm64 冷加载/PSS/崩溃率。

优先前置动作：MNN spike（ONNX→MNN，量实际 arm64 增量，目标 ≤13.56MB）；去 OpenCV 保留 ORT 的备选；低置信/单字符过滤；补真实脱敏截图；arm64 复测。Feature flag 默认保持 ML Kit，未过三项不把 PP-OCR 设为生产默认。

## 本次回写

- 独立 commit：`83ee58ed931948d970e7a0b412e211b59810992c`（`T06066 PP-OCR 整包体积与模拟器 50 样本 CER 验证`）。
- MTask git link：`linked=1`（T06066）。
- 已建派生单 **T06087**：`【AI回写待审核】PP-OCRv6-tiny MNN 瘦身与真实样本/arm64 复测`（来源 T06066）。
- **T06066 保持 todo、未标 verified**：真实样本、arm64 性能、瘦身后整包三项仍未闭环；本轮只回写阶段结论与证据。

## 下一步建议

1. 执行 T06087：先做 MNN spike 和真实截图集，再决定是否进入正式接入。
2. 若继续用当前 ORT+OpenCV，必须先补 feature flag，不得默认覆盖 ML Kit；当前 `ppocr-sdk` 已在主包，需产品/工程共同确认回退或开关方案。
3. 低置信过滤（过滤 1–2 字符 ASCII 噪声）可作为独立小改动，但必须用真实截图复验，不能只看合成样本。
