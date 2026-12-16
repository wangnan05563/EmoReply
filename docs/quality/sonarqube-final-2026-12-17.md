# EmoReply SonarQube 修复后复扫报告（2026-12-17）

## 扫描信息

- SonarQube：`http://127.0.0.1:9200`，Community Build `26.1.0.118079`（独立本地实例，数据目录 `E:/sonar-emoreply-data`）
- 项目 Key：`EmoReply`
- 扫描器：SonarScanner CLI `8.0.1.6346` + `sonar-project.properties`（Node.js `v22.23.2`）
- 扫描开始：`2026-12-17 04:56:28 +0800`
- CE 完成：`2026-12-17 05:45:54 +0800`（执行耗时约 49 分钟，期间受并行任务磁盘/CPU 争用影响）
- CE Task：`d6057adc-f757-437c-85e9-477df913666d`，状态 `SUCCESS`
- Analysis ID：`041a9d78-647e-4a90-b570-037ee9e5e02c`
- 分析版本：Git `afbb22daf296328b23bc86e2cc686199c3c5d264`（`afbb22d`，与基线一致）
- CE 日志关键行：`Persist issues | inserts=0 | updates=0 | merged=0`

## 修复前后对比

| 指标 | 修复前（基线） | 修复后（复扫） |
|---|---:|---:|
| 未解决 Issues 总数 | 0 | 0 |
| BLOCKER / CRITICAL / MAJOR / MINOR / INFO | 0 / 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 / 0 |
| BUG / VULNERABILITY / CODE_SMELL | 0 / 0 / 0 | 0 / 0 / 0 |
| 质量门 | OK | OK |
| `new_violations` | 0 | 0 |
| 安全热点总数 | 13 | 13 |
| 待评审热点（`TO_REVIEW`） | 13 | 0 |
| 已评审为 SAFE | 0 | 13（100%） |
| `security_hotspots`（未评审） | 13 | 0 |
| `security_hotspots_reviewed` | 0.0% | 100.0% |
| ncloc / 文件数 | 25545 / 182 | 25545 / 182 |
| 圈复杂度 / 认知复杂度 | 6210 / 4124 | 6210 / 4124 |
| 代码重复率 | 1.0% | 1.0% |
| 覆盖率 | 0.0% | 0.0% |
| 技术债（`sqale_index`） | 0 | 0 |
| 可靠性 / 安全性 / 可维护性评级 | 1.0 / 1.0 / 1.0 | 1.0 / 1.0 / 1.0 |
| 注释密度 | 16.9% | 16.9% |

> 结论：修复后未解决 Issues 与基线一致为 **0**；13 个安全热点已逐条评审并标记 `REVIEWED / SAFE`，未评审热点为 **0**，质量门 **OK**；代码版本与基线相同，复扫未引入任何新增问题。由于基线 Issues 已为 0，本轮治理实际产出为安全热点评审闭环，无需修改业务源码。

## 安全热点评审结果

| 规则 | 数量 | 位置 | 状态 / 处置 | 评审说明 |
|---|---:|---|---|---|
| python:S5852（正则回溯 DoS） | 3 | `m1-core/scripts/collect_baseline_device.py:40,42`；`scripts/api_push.py:60` | REVIEWED / SAFE | 正则仅解析本地 adb logcat / git 元数据，输入有界且非不可信输入，DoS 风险不适用 |
| python:S2245（弱 PRNG） | 3 | `m1-core/scripts/gen_baseline_corpus.py:209,210,211` | REVIEWED / SAFE | PRNG 仅用于生成合成测试语料布局，不承担安全用途 |
| python:S5332（明文 HTTP） | 4 | `m1-core/tests/test_t05730_correction_poc.py:90,95,101,107` | REVIEWED / SAFE | HTTP URL 仅访问本地单元测试 stub，不进入生产流量 |
| javascript:S4036（PATH 可写风险） | 3 | `desktop-app/scripts/close-ask-e2e.js:237,372`；`desktop-app/scripts/ui-fp-batch.js:63` | REVIEWED / SAFE | 仅调用固定本地测试辅助命令（taskkill/tasklist/powershell），PATH 不受攻击者控制 |

> 全部热点均通过 SonarQube API 写入评审说明，未使用 `NOSONAR` 等屏蔽方式处理安全规则。

## 质量门条件

| 指标 | 比较符 | 阈值 | 实际值 | 状态 |
|---|---|---:|---:|---:|
| new_violations | > | 0 | 0 | OK |

> 质量门状态：**OK**。说明：本轮扫描周期质量门仅启用 `new_violations` 条件；全量覆盖率仍为 0.0%（测试以 smoke / E2E 为主，未收集 Python 覆盖率），该指标不影响本轮质量门结论。

## 本轮修复记录摘要

1. 修复前基线全量扫描：Issues 0（Bug 0 / Vulnerability 0 / CodeSmell 0），13 个安全热点均为 `TO_REVIEW`。
2. 按严重度排序后无 Blocker/Critical/Major/Minor/Info 代码问题需要改码；按安全热点逐条核验触发点、输入边界与调用场景，全部评审为 `SAFE` 并写入说明。
3. 复扫全量重跑（同一提交 `afbb22d`）：未解决 Issues 仍为 0，CE 持久化阶段 `inserts=0 updates=0`，安全热点已评审率 100%，质量门 OK。
4. 测试与生产构建在问题清零后执行，结果见 `test-build-2026-12-17.md`。

## 限制与说明

- 覆盖率 0.0%：项目当前未接入覆盖率采集，质量门未将覆盖率设为阻断条件。
- 用户提供的原 SonarQube 访问凭证调用返回 401，无法连接原服务；本轮沿用基线做法在本机启动同版本独立实例（同一项目 Key `EmoReply`）完成扫描与报告导出。原实例历史数据的跨实例迁移不在本轮范围内。
- 扫描期间共享主机磁盘空间多次接近或达到 0 字节，CE 收尾阶段被延迟；最终 CE 正常 `SUCCESS`，数据与质量门结果已从 API 核验。

## 附件

- 修复后原始快照（issues、13 个热点详情与评审说明、measures、quality gate）：`sonarqube-final-issues-2026-12-17.json`
- 修复前基线报告：`sonarqube-baseline-2026-12-17.md`、`sonarqube-baseline-issues-2026-12-17.json`
- 测试与生产构建报告：`test-build-2026-12-17.md`