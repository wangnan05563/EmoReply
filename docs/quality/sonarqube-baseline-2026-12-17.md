# EmoReply SonarQube 修复前基线扫描报告（2026-12-17）

## 扫描信息

- SonarQube：`http://127.0.0.1:9200`，Community Build `26.1.0.118079`（独立本地实例，数据目录 `E:/sonar-emoreply-data`）
- 项目 Key：`EmoReply`
- 扫描器：SonarScanner CLI `8.0.1.6346` + `sonar-project.properties`
- 扫描时间：`2026-12-17 02:01:39 +0800`
- CE Task：`2c4aa420-2e51-4387-bb51-a2271ea1f8d3`，状态 `SUCCESS`（`2026-12-17 02:36:17 +0800`）
- Analysis ID：`23067aa1-79db-4c16-8034-b54858f9ab18`
- 分析版本：Git `afbb22daf296328b23bc86e2cc686199c3c5d264`（`afbb22d`）
- 说明：原 SonarQube 服务受并发任务与磁盘水位影响不可用，本次按历史做法起独立数据目录实例完成全量扫描；代码版本为同步远程 `origin/main` 后的最新提交。

## 结果摘要

- 未解决 Issues：**0**（BLOCKER 0 / CRITICAL 0 / MAJOR 0 / MINOR 0 / INFO 0）
- 类型：BUG 0 / VULNERABILITY 0 / CODE_SMELL 0
- 质量门：**OK**（`new_violations` 0、`new_duplicated_lines_density` 1.0、`new_security_hotspots_reviewed` 满足、`new_coverage` 空新代码周期判定 OK）
- ncloc：25545（182 个文件）；复杂度：6210；认知复杂度：4124
- 覆盖率：0.0%；重复行密度：1.0%
- 安全热点：13 个，扫描后状态均为 `TO_REVIEW`（已审比例 0.0%）

> 结论：代码本身已处于 2026-12-09 治理后的零违规状态（该轮 56 个问题已修复并推送），本次扫描未发现新增的代码规范、Bug、漏洞或复杂度问题；待处理项为 13 个待评审安全热点。

## 安全热点清单（待评审）

| 规则 | 数量 | 位置 |
|---|---:|---|
| python:S5852 | 3 | `m1-core/scripts/collect_baseline_device.py`（2）、`scripts/api_push.py`（1） |
| python:S2245 | 3 | `m1-core/scripts/gen_baseline_corpus.py` |
| python:S5332 | 4 | `m1-core/tests/test_t05730_correction_poc.py` |
| javascript:S4036 | 3 | `desktop-app/scripts/close-ask-e2e.js`（2）、`desktop-app/scripts/ui-fp-batch.js`（1） |

## 质量门条件

| 指标 | 状态 | 阈值 |
|---|---:|---:|
| new_coverage | OK | < 80 |
| new_duplicated_lines_density | OK | > 3 |
| new_security_hotspots_reviewed | OK | < 100 |
| new_violations | OK | > 0 |

> 说明：质量门 OK 不代表覆盖率达标；本项目全量覆盖率仍为 0.0%（测试以 smoke / E2E 为主，未收集 Python 覆盖率）。

## 附件

- 原始未解决 Issue 清单与热点快照：`sonarqube-baseline-issues-2026-12-17.json`