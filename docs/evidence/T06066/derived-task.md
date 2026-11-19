来源：T06066

承接 T06066 阶段结论中尚未闭环的三项，当前 T06066 保持 todo、未标 verified：

1. **MNN / 去 OpenCV 运行时瘦身 spike**
   - 用 det/rec ONNX 转 MNN，量 arm64 `.so` + 模型 + 纯 Kotlin 预处理的实际 APK 增量；
   - 目标 ≤ ML Kit OCR 资产 13.56MB；若 MNN 也超，明确记录差距，不进入正式接入。
2. **真实微信/钉钉截图 CER**
   - 50–100 张脱敏截图，覆盖小字、深色、表情、图片消息；
   - 用 `docs/evidence/T06066/compute_cer.py` 同一口径重跑，并补 tiny/small/ML Kit 对照。
3. **arm64 复测**
   - 目标机型冷加载、50 张稳态耗时、PSS、崩溃率；
   - 本轮只有 E 盘 x86_64 模拟器数据，不能充当 arm64 证据。

验收：给出 MNN/瘦身后 arm64 整包体积表、真实截图 CER 表、arm64 性能表，并明确是否进入正式接入。未完成前不得把 PP-OCR 设为生产默认，也不得回退/覆盖现有 ML Kit 主线；需要 feature flag 隔离。
