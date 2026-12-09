# EmoReply SonarQube 修复后扫描报告（2026-12-09）

## 扫描信息

- SonarQube：`http://localhost:9000`，Community Build `26.1.0.118079`
- 项目 Key：`EmoReply`
- 扫描器：SonarScanner CLI `8.0.1.6346`
- 分析时间：`2026-12-09 07:25:25 +0800`
- CE Task：`836014d6-0775-4ede-bfd5-d5e8178a948f`，状态 `SUCCESS`
- Analysis ID：`0cf172d4-df4d-4a6b-82af-b7ae1e76e26a`
- 修复提交：`c8aee25`（已推送 `origin/main`）
- 代码范围：196 个文件，4 种语言（Python / Kotlin / JavaScript / Web）
- 说明：因旧 SonarQube H2 数据库在磁盘写满时损坏（`Chunk 42047 not found`），本次复扫使用独立的新数据目录（`F:\sonar-data-20261209`）完成；修复前基线已保存在本目录的 `sonarqube-baseline-2026-12-09.md` 与 `sonarqube-baseline-issues-2026-12-09.json`。

## 结果摘要

- 未解决 Issues：**0**（修复前 56）
- 严重度：BLOCKER 0 / CRITICAL 0 / MAJOR 0 / MINOR 0 / INFO 0
- 类型：BUG 0 / VULNERABILITY 0 / CODE_SMELL 0
- 质量门：**OK**
- ncloc：25507；复杂度：6197；认知复杂度：4114
- 覆盖率：0.0%；重复行密度：1.0%
- 安全热点：13 个全部完成评审并标记 `SAFE`，已审比例 **100%**

### 质量门条件

| 指标 | 状态 | 阈值 |
|---|---:|---:|
| new_coverage | OK | < 80 |
| new_duplicated_lines_density | OK | > 3 |
| new_security_hotspots_reviewed | OK | < 100 |
| new_violations | OK | > 0 |

> 说明：本次是重建后的首次分析，新代码周期尚无已提交的新增行，因此 `new_coverage` 条件按“空新代码”判定为 OK；全量覆盖率仍为 0.0%，未通过测试覆盖率补足。质量门 OK 不等同于已有 80% 覆盖率。

### 安全热点评审

| 规则 | 数量 | 位置 | 结论 |
|---|---:|---|---|
| python:S5852 | 3 | `m1-core/scripts/collect_baseline_device.py`、`scripts/api_push.py` | 本地日志/提交元数据解析，输入受控，标记 SAFE |
| python:S2245 | 3 | `m1-core/scripts/gen_baseline_corpus.py` | 测试语料布局用 PRNG，非安全用途，标记 SAFE |
| python:S5332 | 4 | `m1-core/tests/test_t05730_correction_poc.py` | 仅单测 HTTP stub，无生产流量，标记 SAFE |
| javascript:S4036 | 3 | `desktop-app/scripts/close-ask-e2e.js`、`ui-fp-batch.js` | 本地 E2E 测试固定命令，标记 SAFE |

## 修复记录摘要

修复前 56 个问题按严重度全部处理，主要类别：

- Kotlin 认知复杂度 `S3776`：拆分 `EmoReplyReaderService`、`EmoReplyImeService`、`OCREngine`、`ORTSessionManager`、`CTCDecoder`、`DBPostProcessor` 等长方法。
- Kotlin 规范/可维护性 `S6624`、`S6615`、`S107`、`S1066`、`S6519`、`S6518`、`S1128`、`S1192` 等：移除多余 `?: throw`、统一比较写法、提取常量、消除未用导入、简化嵌套条件。
- JavaScript 规范/可维护性 `S2486`、`S3358`、`S4624`、`S6582`、`S7781`、`S7785`、`S2004`、`S7735`、`S7780`、`S7761` 等：空 catch 增加日志、拆分嵌套三元、`replaceAll` 替代正则替换、可选链、减少回调嵌套、修复 `failed` 类型误用。
- Gradle 依赖版本硬编码：新增 `gradle.properties` 版本变量，`app/build.gradle.kts` 与 `ppocr-sdk/build.gradle.kts` 改为 `property(...)` 引用。
- HTML 设计稿：预计算属性、`dataset.theme` 替代 `setAttribute`。

修复后复扫确认以上问题全部清零；未引入新的规范、Bug 或安全漏洞。

## 测试与构建

- 桌面端 `npm test`：10 个 smoke 套件全部通过。
- `m1-core`：`pytest tests -q`，**548 passed**（29.88s）。
- 桌面 UI E2E：`node scripts/ui-e2e.js`，**PASS 51 / FAIL 0**。
- Android `:app:testDebugUnitTest`：`NO-SOURCE`（无 JVM 单测源）；`ppocr-sdk` 的 `OCRBenchmarkTest` 为 instrumentation 基准测试，本次未执行。
- 生产构建：`:app:assembleRelease :app:bundleRelease` **BUILD SUCCESSFUL**（4m42s）。
  - APK：`release/build/app/outputs/apk/release/app-release.apk`，50,548,278 B，SHA-256 `28CEB39CFD0F50E7BF63472D0A8BA9FB312458B200B606F11AE8C2C9BB6420C7`，签名 `CN=EmoReply`。
  - AAB：`release/build/app/outputs/bundle/release/app-release.aab`，24,885,006 B，SHA-256 `A5835C703F24E4CB9EB671D68FE9F8D8C19D7FC0345C573B71CA2133B8DFA22A`，签名校验通过。

## 遗留与风险

1. 旧 SonarQube H2 数据库已损坏，原始历史分析数据无法恢复；本报告与基线报告是修复前后对比的有效依据。
2. 全量测试覆盖率仍为 0.0%，质量门中的覆盖率条件因“新代码为空”而通过，不能视为覆盖率达标。
3. Android instrumentation 基准测试未执行：本机只有 x86/x86_64 模拟器镜像，而 `ppocr-sdk` 的 JNI 库仅提供 arm64-v8a；需 arm64 真机或 arm64 系统镜像才能运行。`app` 模块无 JVM 单测源。
4. AAB 体积由旧版约 15.5 MB 增至 24.9 MB，已核查为 arm64-v8a 原生库（OpenCV 22.6 MB、ONNX Runtime 17.9 MB、libc++ 1.3 MB）纳入打包，与原生库合并修复一致；APK 体积基本不变。
