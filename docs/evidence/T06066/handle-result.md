# T06066 阶段处理结果（部分完成，任务保留 todo）

## 根因 / 现状

T06066 的原始验收是“PP-OCRv6-tiny 生产化整包体积 + 50–100 张真实截图 CER + arm64 真机性能”。
本轮先完成了 OCR 引擎固定化、640 长边优化和端侧离线回复 LLM 的小样本 A/B，但**整包瘦身、真实截图 CER、
arm64 真机三项仍未完成**，因此不能把 T06066 标 done。

## 已完成（可复核）

1. **PP-OCRv6-tiny 固定为唯一 OCR 引擎**
   - 官方 PaddleOCR Android SDK 复制为工程内模块 `android-app/ppocr-sdk`，包名 `com.paddle.ocr`。
   - `settings.gradle.kts` 引入 `:ppocr-sdk`；`app/build.gradle.kts` 增加模块依赖，移除
     `com.google.mlkit:text-recognition-chinese`。
   - `PaddleOcrEngine.kt`：进程内单例，`detLimitSideLen=640 / detLimitType="max" /
     detMaxSideLimit=960`，`recBatchSize=1`，`recScoreThresh=0.0f`。
   - `EmoReplyReaderService.kt`：读屏路径改调 `PaddleOcrEngine.recognize`，Paddle 四边形转轴对齐 bbox；
     `onServiceConnected` 后台 `warmUp()`，`onDestroy()` `close()`。

2. **OCR 自检（合成 1080×1500 图，emulator-5554）**
   - `detShape=1×3×640×448`，4 行文本全部正确（一条句末句号被裁，语义不受影响）。
   - 宿主空闲窗口历史数据：det 1.6–2.4s、rec 0.9–1.0s、总 **2.6–3.5s**，PSS 137–169MB；
     但**最近一次同 APK 复测为 10.2–10.9s**（detInf 5.2–5.6s、recInf 4.7s，PSS 235–260MB），
     停止 llama-server、qemu High 后仍未恢复，说明宿主/模拟器整体变慢，历史 2.6–3.5s 当前不可复现。
   - 证据：`docs/evidence/T06066/ocr-fix-selftest.md`。
   - 结论：OCR 功能正确；性能验收未闭环，需干净宿主或 arm64 真机复测。

3. **APK 构建与安装**
   - `assembleDebug -Pabi=x86_64 --offline` 通过；
   - 产物 `release/build/app/outputs/apk/debug/app-debug.apk`，`82,535,382B`；
   - 已安装到 `emulator-5554`，`DebugOcrActivity` 可启动。

4. **端侧离线回复 LLM 小样本 A/B（24 条脱敏样本）**
   | 模型 | 严格可用 | 轻改可用 | 平均延迟 | 峰值 VmHWM |
   |---|---:|---:|---:|---:|
   | Qwen2.5-1.5B Q4_K_M | 7/24（29.2%） | 19/24（79.2%） | 8.58s | 1163.5MB |
   | Qwen2.5-1.5B few-shot 优化版 | 5/24（20.8%） | 18/24（75.0%） | 11.11s | 1217.1MB |
   | Qwen2.5-0.5B Q4_K_M | 0/24 | 6/24（25.0%） | 4.39s | 544.8MB |
   | Gemma 3 270M Q8_0 | 0/24 | 4/24（16.7%） | 1.54s | 399.6MB |

   - 结论：**三个候选都不正式接入**；1.5B 只适合“预取草稿 + 人工确认”，0.5B/Gemma 质量不成立。
   - 优化版加入 2 条 few-shot 后质量未升、延迟反升至 11.1s，作为负结果保留。
   - 性能拆解：优化版 prefill 平均 8.32s（48.4 token，约 5.8 tok/s）、生成 2.72s（12.2 token，
     约 4.4 tok/s）；瓶颈是 prefill + 模拟器/宿主争抢，不是内存或模型加载。
   - 报告：`docs/T06066-端侧离线回复模型小样本AB评估.md`；
     证据：`docs/evidence/T06066/`。

## 未完成 / 阻塞

- **整包体积表未完成**：当前 APK 82.5MB（含 Paddle OCR SDK/OpenCV/ONNX Runtime），尚未做 MNN 或
  去 OpenCV 的运行时瘦身；没有给出“相对 ML Kit 13.56MB 资产”的 arm64 增量表。
- **50–100 张真实微信/钉钉截图 CER 未做**：本轮只有 24 条**脱敏改写文本对话**，不是真实截图，
  也没有 tiny/small/ML Kit 的 CER 对比。
- **arm64 真机补测未做**：当前只有 x86_64 模拟器数据，不能代表目标机型；无冷加载/稳态 PSS/崩溃率。
- **LLM 性能未达 5s**：1.5B 在模拟器 8.6–11.1s；真实手机是否达标未实测，不能宣称已解决。

## 验证（实测证据）

- OCR 640 自检日志：`docs/evidence/T06066/ocr-fix-selftest.md`；
- LLM 原始结果：`docs/evidence/T06066/results/ab-*.json`；
- 人工评分：`manual_scores.json`（原版三模型）、`manual_scores_opt.json`（1.5B 优化版）；
- 汇总：`ab-summary.json`、`ab-summary-opt.json`；
- 构建命令：`E:\Android\gradle-8.9\bin\gradle.bat -p D:\code\otherProjects\EmoReply\android-app
  assembleDebug -Pabi=x86_64 --offline`（`GRADLE_USER_HOME=D:\code\Data_Gradle`，JDK17）。

## 本次回写

- 独立 commit：`1c79afbc2b92f1574d2df78b35f86f86a7836b22`（T06066 固定 PP-OCRv6-tiny 并完成
  端侧 LLM 小样本 A/B 评估）。
- MTask git link：`linked=1`（已关联 T06066）。
- 已建派生单 **T06072**：`【AI回写待审核】端侧离线回复模型预取与真机复测`（来源 T06066），
  覆盖“预取草稿/3s 超时兜底/压 prefill/arm64 真机复测”。
- **T06066 保持 todo**：原始验收的整包体积、真实截图 CER、arm64 真机三项未闭环；本轮只回写阶段结果，
  不标 done、不标 verified。

## 下一步建议

1. 先做整包瘦身 spike（MNN 或去 OpenCV），补 arm64 体积表；再拿 50–100 张真实截图跑 CER。
2. 在目标 arm64 真机上用同一 24 条复跑 LLM，记录 prefill/generation 分项；未实测前不承诺 ≤5s。
3. 产品侧按 T06072 做“预取草稿 + 3s 模板兜底”，不要做同步等待或自动发送。
