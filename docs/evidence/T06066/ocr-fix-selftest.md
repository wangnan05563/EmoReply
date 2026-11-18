# T06066 OCR 固定化改后自检（PP-OCRv6-tiny）

- 设备：`emulator-5554`（Android 14 / API34，x86_64，4 vCPU，6GB RAM）
- APK：`release/build/app/outputs/apk/debug/app-debug.apk`，`82,535,382B`，`com.emoreply.poc`
- 入口：`adb shell am start -n com.emoreply.poc/.DebugOcrActivity`
- 自检图：`app/src/debug/assets/ocr-selftest/chat.png`，1080×1500
- 关键改动：`PaddleOcrEngine` 的 `PaddleOCRConfig`
  `detLimitSideLen=640 / detLimitType="max" / detMaxSideLimit=960`
- 日志 tag：`OcrSelfTest`、`PaddleOCR`

## 实测日志（640 长边，宿主无并发构建）

```
I PaddleOCR: loaded tiny cold=1975ms
I OcrSelfTest: round=0 lines=4 detShape=1x3x640x448 detPre=55 detInf=1873 detPost=109 recPre=10 recInf=859 recPost=64 pipe=20 detMs=2037 recMs=933 totalMs=2990 pssKb=137710 body=对方：你到哪了？我在地铁上，马上到。 | 我：好，我在A口等你。 | 对方：今天中午吃什么？楼下新开了一家面馆。 | 我：可以，十二点楼下见。
I OcrSelfTest: round=1 lines=4 detShape=1x3x640x448 detPre=31 detInf=1615 detPost=9 recPre=22 recInf=924 recPost=4 pipe=7 detMs=1655 recMs=950 totalMs=2612 pssKb=169245 body=对方：你到哪了？我在地铁上，马上到。 | 我：好，我在A口等你。 | 对方：今天中午吃什么？楼下新开了一家面馆。 | 我：可以，十二点楼下见。
I OcrSelfTest: round=2 lines=4 detShape=1x3x640x448 detPre=23 detInf=2401 detPost=7 recPre=9 recInf=1022 recPost=5 detMs=2431 recMs=1036 totalMs=3474 pssKb=165525 body=对方：你到哪了？我在地铁上，马上到。 | 我：好，我在A口等你。 | 对方：今天中午吃什么？楼下新开了一家面馆。 | 我：可以，十二点楼下见。
I OcrSelfTest: elapsedMs=12796
```

## 结论

- 功能闭环：4 行聊天文本全部正确；`detShape` 为 `1×3×640×448`，640 长边限缩生效。
- 性能：稳态 det 1.6–2.4s、rec 0.9–1.0s、总 **2.6–3.5s**，PSS 137–169MB；瓶颈仍是 det inference，
  pre/post 仅 10–174ms。对 1080×1500 自检图，已进入读屏链路可接受区间。
- 口径限制：本结果只覆盖合成自检图（1080×1500），**未覆盖真实 1080×2340 全屏微信/钉钉页面**的
  小字、多行、表情混排，不能据此判定“真实页面生产性能已达标”。
- 复测备注：重建 APK 后曾在宿主 Gradle 构建/Defender 扫描并发时出现 detInf 5.9s、recInf 5.0–6.0s、
  总 10–12.5s 的污染数据；该组数据不作为性能证据。复测前需保证宿主无构建并发，并将模拟器
  qemu 进程设为 High 优先级。

## 最近一次复测（同一 APK，llama-server 已停止）

```
I PaddleOCR: loaded tiny cold=2023ms
I OcrSelfTest: round=0 lines=4 detShape=1x3x640x448 detPre=145 detInf=5558 detPost=194 recPre=45 recInf=4709 recPost=47 pipe=154 detMs=5897 recMs=4801 totalMs=10852 pssKb=235872
I OcrSelfTest: round=1 lines=4 detShape=1x3x640x448 detPre=91 detInf=5272 detPost=17 recPre=41 recInf=4738 recPost=5 pipe=76 detMs=5380 recMs=4784 totalMs=10240 pssKb=260740
```

- 功能仍正确（4 行文本、`detShape=1×3×640×448`），但 **总耗时 10.2–10.9s**，与历史干净窗口
  的 2.6–3.5s 差距明显；det/rec inference 同时变慢（detInf 5.2–5.6s、recInf 4.7s），说明是
  模拟器/宿主整体变慢，不是 640 配置退化。
- 当前宿主仍有 Defender/Doubao/explorer 争抢 CPU；把 qemu 设为 High、停止 llama-server 后仍未恢复。
  因此 **不能把 2.6–3.5s 当作当前可复现性能**，只能作为“宿主空闲窗口的历史观测”。
- 结论：OCR 固定化与功能验证通过；**性能验收未闭环**，需在无宿主争抢的干净环境或 arm64 真机复测。

