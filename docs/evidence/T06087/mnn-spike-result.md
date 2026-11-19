# T06087 MNN 瘦身 spike 阶段回传

日期：2026-11-19  
状态：阶段完成（体积 + 模型有效性 + 截图集）；真实截图 CER / arm64 真机性能仍待做。

## 根因 / 目标

T06066 已证明 ONNX Runtime + OpenCV 的 OCR 直接成本约 48.30MB，是 ML Kit OCR 资产 13.56MB 的 3.56 倍。T06087 第一目标是量 MNN 替代后的 arm64 体积增量，判断是否能压到 13.56MB 以内。

## 影响范围

仅 `release/mnn-spike/` 实验目录；未改 Android App 的 OCR 默认实现，未改生产依赖，未接入 MNN 推理。真实截图集在 `release/mnn-spike/real-samples/`，只用于测试。

## 实现 / 产物

- 用 MNN 3.6.2 转换 det/rec ONNX 为 base / FP16 / W8 三档共 6 个模型。
- 用 NDK r27c 源码构建 arm64 `libMNN.so`，Release，`MNN_SEP_BUILD=OFF`，关闭 OpenCV/test/benchmark/converter/quantools。
- 手工 `llvm-strip` 预编译库；用最小 arm64 probe APK 实测 APK 增量。
- 采集 65 条公开微信/钉钉截图 URL，下载 63 张，pHash 去重后保留 60 张（11 深色 / 49 浅色），裁掉状态栏/标题栏/输入栏。

## 验证

- 6 个 `.mnn` 全部加载成功；det/rec 的 FP16 与 W8 均跑通一次前向。
- `libMNN.so`：79,384,272 B（未 strip）→ 3,043,456 B（strip 后）。
- probe APK：baseline 5,627 B；MNN + FP16 模型 + STL 7,776,064 B；增量 7,770,437 B（7.41 MiB）。
- 当前 App 已带 `libc++_shared.so`，FP16 实际新增约 5,975,661 B（5.70 MiB）。
- 对比：48.30MB → 5.98MB，少 42.32MB（-87.6%）；为 ML Kit 13.56MB 的 0.44×。
- 截图集：60 张，19.5MB；manifest + CSV + 联系表齐全。

## 本次回写

- T06087 进度：MNN arm64 体积 spike 完成；公开截图集完成。
- 未完成：MNN Android OCR 前后处理接入、60 张真实截图 CER、arm64 真机延迟/PSS；因此不能标 done/verified，也不把 PP-OCR MNN 设为生产默认。

## 下一步建议

1. 接 MNN OCR engine（预处理/后处理复用现 PaddleOCR 逻辑），先用 60 张真实截图跑通识别与耗时。
2. 在 E 盘 x86_64 模拟器做 UI 批量回归；再上 arm64 真机测冷加载、P90、PSS。
3. 若 FP16 精度不足再评估 W8；W8 体积约 4.72MB，但必须补精度门槛。
