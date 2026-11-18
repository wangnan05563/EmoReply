# T06065 模拟器运行记录

## 设备与构建

- AVD：`ocr_bench`（新建干净 AVD；未修改原 `airmirror_oneui` 数据）
- 设备：`sdk_gphone64_x86_64`
- ABI：`x86_64`（系统声明 `x86_64,arm64-v8a`）
- Android：14 / API 34
- 显示：1080×2340，440dpi
- 内存：3GB
- 加速：WHPX；无 NPU/GPU 直通，GPU 使用 SwiftShader
- APK：`com.paddle.ocr.demo` debug，内置 tiny/small/v5 三套模型 + 5 张测试图
- 推理：ONNX Runtime Android 1.21.1，`numThreads=4`，`OptLevel.ALL_OPT`
- 图像处理：OpenCV 4.11.0（官方 Demo 默认 4.5.3 在 x86_64/API34 缺 `__lttf2`，已升级）
- Benchmark：`BenchmarkActivity`，5 张图 × 5 轮交错，第 1 轮热身丢弃

## 执行命令

```powershell
adb install -r -t app-debug.apk
adb shell am force-stop com.paddle.ocr.demo
adb shell am start -W -n com.paddle.ocr.demo/.BenchmarkActivity --es variant tiny
adb pull /sdcard/Android/data/com.paddle.ocr.demo/files/ocr-bench-tiny.json results/
# small / v5 同样执行，只替换 --es variant
```

## 运行结果

| variant | 文件落盘 | 结果文件大小 | 结束状态 |
|---|---|---:|---|
| tiny | `ocr-bench-tiny.json` | 12,472 B | 正常 finish，回到 Launcher |
| small | `ocr-bench-small.json` | 12,526 B | 正常 finish，回到 Launcher |
| v5 | `ocr-bench-v5.json` | 12,500 B | 正常 finish，回到 Launcher |

- 三次运行均无 `FATAL EXCEPTION`、无 `AndroidRuntime` 崩溃、无 ANR。
- 每模型均完成 25 次 OCR 调用（5 图 × 5 轮）；第 1 轮热身，统计第 2–5 轮中位数。
- 结果文件包含每次调用的 `detMs`、`recMs`、`totalMs`、`lines`、`pssKb`、`text`、`detShape`，可直接复核。

## 关键日志/时间点

- tiny：`am start` 冷启动约 2.1s；benchmark 完成约 90s（含模型加载、25 次 OCR、文件落盘）。
- small：benchmark 完成约 150s；冷加载 1823ms。
- v5：benchmark 完成约 180s；冷加载 2420ms。
- 三次 PSS 峰值：tiny 535.9MB / small 695.5MB / v5 687.9MB。
- 无模型加载失败；唯一环境错误为 OpenCV 4.5.3 的 `__lttf2`，升级 4.11.0 后消失。

## 说明

本 Activity 为无界面基准入口（headless），运行期间没有可展示的 UI 画面，因此不提供无意义的黑屏截图；证据以 `adb logcat` 结构化 JSON、文件落盘记录和可复跑脚本为准。若需要视频证据，可在后续接入 Demo UI（图片选择+结果绘制）后补录。
