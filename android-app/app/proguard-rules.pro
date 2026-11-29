# EmoReply release 混淆规则（T05741 / SonarQube S7204）
#
# R8 默认规则已覆盖 AndroidX / Kotlin；端侧离线 LLM（MediaPipe）与 ML Kit 已移除，
# 不再保留对应 JNI 规则，避免无依赖的 keep 规则掩盖后续问题。
