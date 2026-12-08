# EmoReply SonarQube 基线扫描报告（2026-12-09）

## 扫描信息

- SonarQube：`http://localhost:9000`，版本 `26.1.0.118079`
- 项目 Key：`EmoReply`
- 扫描方式：SonarScanner CLI 8.0.1 + `sonar-project.properties`
- 分析版本：Git `762bb9f91b7dc2edf20d82a0c3334f560dcf55ab`
- 报告来源：SonarQube MCP Server 1.14.0.2351（issues / quality gate / measures）

## 结果摘要

- 未解决 Issues：**56**
- 严重度：CRITICAL **14** / MAJOR **29** / MINOR **13** / BLOCKER 0
- 质量门：**ERROR**
- ncloc：25269；复杂度：6162；认知复杂度：4206
- 覆盖率：0.0%；重复行密度：1.1%；安全热点：13（已审 0.0%）

### 质量门条件

| 指标 | 状态 | 实际值 | 阈值 |
|---|---:|---:|---:|
| new_coverage | ERROR | 0.0 | 80 |
| new_duplicated_lines_density | OK | 1.23073 | 3 |
| new_security_hotspots_reviewed | ERROR | 0.0 | 100 |
| new_violations | ERROR | 56 | 0 |

### 按规则统计

| 规则 | 数量 |
|---|---:|
| kotlin:S3776 | 12 |
| javascript:S2486 | 7 |
| kotlin:S6624 | 5 |
| javascript:S3358 | 4 |
| javascript:S4624 | 4 |
| kotlin:S6615 | 4 |
| javascript:S6582 | 3 |
| javascript:S7781 | 3 |
| kotlin:S107 | 2 |
| kotlin:S1066 | 1 |
| javascript:S7785 | 1 |
| javascript:S2004 | 1 |
| javascript:S7735 | 1 |
| javascript:S7780 | 1 |
| kotlin:S6619 | 1 |
| kotlin:S6519 | 1 |
| kotlin:S1128 | 1 |
| kotlin:S6532 | 1 |
| kotlin:S1192 | 1 |
| kotlin:S6518 | 1 |
| javascript:S7761 | 1 |

### 按文件统计

| 文件 | 数量 |
|---|---:|
| `desktop-app/scripts/ui-fp-merge.js` | 9 |
| `desktop-app/scripts/ui-fp-batch.js` | 8 |
| `android-app/ppocr-sdk/src/main/java/com/paddle/ocr/engine/ORTSessionManager.kt` | 6 |
| `android-app/app/src/main/java/com/emoreply/poc/capture/EmoReplyReaderService.kt` | 5 |
| `android-app/app/src/main/java/com/emoreply/poc/ime/EmoReplyImeService.kt` | 5 |
| `desktop-app/scripts/ui-fp-lib.js` | 4 |
| `android-app/ppocr-sdk/build.gradle.kts` | 4 |
| `android-app/ppocr-sdk/src/androidTest/java/com/paddle/ocr/benchmark/OCRBenchmarkTest.kt` | 3 |
| `docs/ui/设置-OneUI7设计稿.html` | 3 |
| `android-app/ppocr-sdk/src/main/java/com/paddle/ocr/engine/OCREngine.kt` | 2 |
| `android-app/ppocr-sdk/src/main/java/com/paddle/ocr/postprocess/DBPostProcessor.kt` | 2 |
| `android-app/app/build.gradle.kts` | 1 |
| `desktop-app/kb.js` | 1 |
| `desktop-app/renderer.js` | 1 |
| `android-app/ppocr-sdk/src/debug/java/com/paddle/ocr/engine/MnnSessionManager.kt` | 1 |
| `android-app/ppocr-sdk/src/main/java/com/paddle/ocr/postprocess/CTCDecoder.kt` | 1 |

## 问题清单

| 严重度 | 规则 | 文件:行 | 问题 | Issue Key |
|---|---|---|---|---|
| CRITICAL | kotlin:S3776 | `android-app/app/src/main/java/com/emoreply/poc/capture/EmoReplyReaderService.kt:188` | Refactor this method to reduce its Cognitive Complexity from 34 to the 15 allowed. | `90a07b63-c113-4fa0-96fc-9220b1628643` |
| CRITICAL | kotlin:S3776 | `android-app/app/src/main/java/com/emoreply/poc/capture/EmoReplyReaderService.kt:590` | Refactor this method to reduce its Cognitive Complexity from 20 to the 15 allowed. | `1ee22b4e-6fe9-48c2-941c-541e9540f11d` |
| CRITICAL | kotlin:S3776 | `android-app/app/src/main/java/com/emoreply/poc/capture/EmoReplyReaderService.kt:845` | Refactor this method to reduce its Cognitive Complexity from 18 to the 15 allowed. | `ea5f5c6d-deb8-40d9-9057-b5742238e2b3` |
| CRITICAL | kotlin:S3776 | `android-app/app/src/main/java/com/emoreply/poc/capture/EmoReplyReaderService.kt:1092` | Refactor this method to reduce its Cognitive Complexity from 21 to the 15 allowed. | `73abab77-d5c8-4912-9de1-170efee4afc4` |
| CRITICAL | kotlin:S3776 | `android-app/app/src/main/java/com/emoreply/poc/ime/EmoReplyImeService.kt:784` | Refactor this method to reduce its Cognitive Complexity from 37 to the 15 allowed. | `3c2a2b78-6c9b-4fb0-af4b-a3ca73d82852` |
| CRITICAL | kotlin:S3776 | `android-app/app/src/main/java/com/emoreply/poc/ime/EmoReplyImeService.kt:1143` | Refactor this method to reduce its Cognitive Complexity from 31 to the 15 allowed. | `e13a215c-10ff-40b6-b759-fcc43d5796aa` |
| CRITICAL | kotlin:S3776 | `android-app/app/src/main/java/com/emoreply/poc/ime/EmoReplyImeService.kt:1565` | Refactor this method to reduce its Cognitive Complexity from 28 to the 15 allowed. | `fcf78deb-7bdc-4d6a-a4d7-cef82e6cf7d6` |
| CRITICAL | kotlin:S3776 | `android-app/app/src/main/java/com/emoreply/poc/ime/EmoReplyImeService.kt:1994` | Refactor this method to reduce its Cognitive Complexity from 17 to the 15 allowed. | `547df6cf-b6a3-4131-a63f-e3ff16a119d2` |
| CRITICAL | kotlin:S3776 | `android-app/app/src/main/java/com/emoreply/poc/ime/EmoReplyImeService.kt:2047` | Refactor this method to reduce its Cognitive Complexity from 17 to the 15 allowed. | `2bd22f44-ae67-4e84-b42c-8f8c804d8edd` |
| CRITICAL | kotlin:S3776 | `android-app/ppocr-sdk/src/main/java/com/paddle/ocr/engine/OCREngine.kt:119` | Refactor this method to reduce its Cognitive Complexity from 22 to the 15 allowed. | `2d155eaa-b397-4718-ac8b-b38022911e8c` |
| CRITICAL | kotlin:S1192 | `android-app/ppocr-sdk/src/main/java/com/paddle/ocr/engine/ORTSessionManager.kt:61` | Define a constant instead of duplicating this literal "Environment not initialized" 3 times. | `2844d66a-d623-4c28-b0fb-34bb577512f0` |
| CRITICAL | kotlin:S3776 | `android-app/ppocr-sdk/src/main/java/com/paddle/ocr/postprocess/CTCDecoder.kt:20` | Refactor this method to reduce its Cognitive Complexity from 23 to the 15 allowed. | `6464b9c4-7856-4b95-b55b-86d5aab40504` |
| CRITICAL | kotlin:S3776 | `android-app/ppocr-sdk/src/main/java/com/paddle/ocr/postprocess/DBPostProcessor.kt:33` | Refactor this method to reduce its Cognitive Complexity from 16 to the 15 allowed. | `e4aea74f-33fc-4cad-9f3b-27921e4bc286` |
| CRITICAL | javascript:S2004 | `desktop-app/scripts/ui-fp-lib.js:74` | Refactor this code to not nest functions more than 4 levels deep. | `788f126e-9f31-4344-9527-88c1b3ef0822` |
| MAJOR | kotlin:S6624 | `android-app/app/build.gradle.kts:149` | Do not hardcode version numbers. | `3f1e2a3b-f294-4a94-b371-5989bc83e5b8` |
| MAJOR | kotlin:S1066 | `android-app/app/src/main/java/com/emoreply/poc/capture/EmoReplyReaderService.kt:610` | Merge this "if" statement with the nested one. | `07228fa1-1233-46ef-9cc5-345afebecb70` |
| MAJOR | kotlin:S6624 | `android-app/ppocr-sdk/build.gradle.kts:32` | Do not hardcode version numbers. | `13094740-d527-478c-8090-aa5a57cd05dd` |
| MAJOR | kotlin:S6624 | `android-app/ppocr-sdk/build.gradle.kts:33` | Do not hardcode version numbers. | `125c131f-4e74-4d56-8fe5-141eea4d9c32` |
| MAJOR | kotlin:S6624 | `android-app/ppocr-sdk/build.gradle.kts:34` | Do not hardcode version numbers. | `63fd0f45-f7c4-46c3-a70f-f19d039e9366` |
| MAJOR | kotlin:S6624 | `android-app/ppocr-sdk/build.gradle.kts:35` | Do not hardcode version numbers. | `cc04c36f-cbb3-44b1-87e7-2717d0364671` |
| MAJOR | kotlin:S107 | `android-app/ppocr-sdk/src/androidTest/java/com/paddle/ocr/benchmark/OCRBenchmarkTest.kt:207` | This function has 13 parameters, which is greater than the 7 authorized. | `b47fdc19-b533-4404-a443-a01507b9161a` |
| MAJOR | kotlin:S6532 | `android-app/ppocr-sdk/src/androidTest/java/com/paddle/ocr/benchmark/OCRBenchmarkTest.kt:308` | Replace this if expression with check(resId != 0) { "Missing ${BenchmarkFixtures.defaultReferenceImageName} " +
                        "(package=${context.packageName})" }. | `24d3602f-fcba-417d-ac59-25d7967feaa2` |
| MAJOR | kotlin:S6619 | `android-app/ppocr-sdk/src/debug/java/com/paddle/ocr/engine/MnnSessionManager.kt:79` | Remove this useless elvis operation ?:, it always succeeds. | `199ef7ac-ef0a-4342-95e6-fc7d14ddab38` |
| MAJOR | kotlin:S6519 | `android-app/ppocr-sdk/src/main/java/com/paddle/ocr/engine/OCREngine.kt:57` | Replace "equals" with binary operator "==". | `94f9b9de-8588-4e66-9567-5b87c0d83db8` |
| MAJOR | kotlin:S6615 | `android-app/ppocr-sdk/src/main/java/com/paddle/ocr/engine/ORTSessionManager.kt:144` | Remove this useless initializer. | `6015e7c3-dd5c-48a3-a918-3864e3a9fa11` |
| MAJOR | kotlin:S6615 | `android-app/ppocr-sdk/src/main/java/com/paddle/ocr/engine/ORTSessionManager.kt:156` | Remove this useless initializer. | `319a62be-82fa-436d-9f25-1d3ae6df1538` |
| MAJOR | kotlin:S6615 | `android-app/ppocr-sdk/src/main/java/com/paddle/ocr/engine/ORTSessionManager.kt:157` | Remove this useless initializer. | `32c0da87-ce43-42cc-b890-3a3d0d70e875` |
| MAJOR | kotlin:S6615 | `android-app/ppocr-sdk/src/main/java/com/paddle/ocr/engine/ORTSessionManager.kt:159` | Remove this useless initializer. | `cb2df691-162c-424b-9bab-18e243e76196` |
| MAJOR | kotlin:S6518 | `android-app/ppocr-sdk/src/main/java/com/paddle/ocr/engine/ORTSessionManager.kt:174` | Replace function call with indexed accessor. | `4c35bda3-5d2b-4dd0-901b-a3500e0441ff` |
| MAJOR | kotlin:S107 | `android-app/ppocr-sdk/src/main/java/com/paddle/ocr/postprocess/DBPostProcessor.kt:33` | This function has 11 parameters, which is greater than the 7 authorized. | `5e9bc118-a0df-4bef-9b92-738fc3872c3d` |
| MAJOR | javascript:S3358 | `desktop-app/kb.js:86` | Extract this nested ternary operation into an independent statement. | `7df7f8ea-2b71-498a-88e8-c77c74e62a1e` |
| MAJOR | javascript:S6582 | `desktop-app/renderer.js:424` | Prefer using an optional chain expression instead, as it's more concise and easier to read. | `e54626ba-131b-446a-986a-ac927945fc38` |
| MAJOR | javascript:S6582 | `desktop-app/scripts/ui-fp-batch.js:406` | Prefer using an optional chain expression instead, as it's more concise and easier to read. | `8e01da72-bc1f-43f8-8042-6b143568f4f4` |
| MAJOR | javascript:S6582 | `desktop-app/scripts/ui-fp-batch.js:1172` | Prefer using an optional chain expression instead, as it's more concise and easier to read. | `c07f79ee-e304-4754-b915-b88478e85718` |
| MAJOR | javascript:S7785 | `desktop-app/scripts/ui-fp-batch.js:1606` | Prefer top-level await over using a promise chain. | `b32a4f83-7729-41ac-ac1b-b7e2523c7102` |
| MAJOR | javascript:S4624 | `desktop-app/scripts/ui-fp-merge.js:102` | Refactor this code to not use nested template literals. | `978dc1e7-d4d8-4259-a5c9-1775f5f29aec` |
| MAJOR | javascript:S3358 | `desktop-app/scripts/ui-fp-merge.js:107` | Extract this nested ternary operation into an independent statement. | `e2e18eb6-96f9-4d00-a668-b541beba48a5` |
| MAJOR | javascript:S4624 | `desktop-app/scripts/ui-fp-merge.js:110` | Refactor this code to not use nested template literals. | `728e9f89-d481-4cec-ba15-e49680162e28` |
| MAJOR | javascript:S3358 | `desktop-app/scripts/ui-fp-merge.js:113` | Extract this nested ternary operation into an independent statement. | `9478b45d-dcfa-43dd-9692-d8241fdfdf5b` |
| MAJOR | javascript:S3358 | `desktop-app/scripts/ui-fp-merge.js:120` | Extract this nested ternary operation into an independent statement. | `60ffc6ee-700a-4ec9-b6e6-9b1fbaef7a6d` |
| MAJOR | javascript:S4624 | `docs/ui/������-OneUI7���������.html:161` | Refactor this code to not use nested template literals. | `3bae47ed-aaa5-4f4e-a6e4-a38cdb7d5564` |
| MAJOR | javascript:S4624 | `docs/ui/������-OneUI7���������.html:161` | Refactor this code to not use nested template literals. | `463603eb-fe33-4206-80e0-fe3ed4b2eb97` |
| MAJOR | javascript:S7761 | `docs/ui/������-OneUI7���������.html:299` | Prefer `.dataset` over `setAttribute(���)`. | `0f1f61ea-9293-4999-a736-779981e05e04` |
| MINOR | kotlin:S1128 | `android-app/ppocr-sdk/src/androidTest/java/com/paddle/ocr/benchmark/OCRBenchmarkTest.kt:19` | Remove this unused import. | `21e1aaaa-9433-4aeb-90e9-8d186d3444f0` |
| MINOR | javascript:S2486 | `desktop-app/scripts/ui-fp-batch.js:115` | Handle this exception or don't catch it at all. | `9cd109d1-1621-4f33-9831-dce8d34e8ef8` |
| MINOR | javascript:S7781 | `desktop-app/scripts/ui-fp-batch.js:992` | Prefer `String#replaceAll()` over `String#replace()`. | `bd6daf51-1aa3-49e8-bb73-54be1d13f010` |
| MINOR | javascript:S2486 | `desktop-app/scripts/ui-fp-batch.js:1556` | Handle this exception or don't catch it at all. | `bdf14ff9-2612-4d63-a110-3a3d951fef20` |
| MINOR | javascript:S2486 | `desktop-app/scripts/ui-fp-batch.js:1596` | Handle this exception or don't catch it at all. | `eeafb7fa-e7fd-484a-993e-754028bdb208` |
| MINOR | javascript:S2486 | `desktop-app/scripts/ui-fp-batch.js:1598` | Handle this exception or don't catch it at all. | `007150c2-00cf-4f61-a7ba-db4249c05c82` |
| MINOR | javascript:S2486 | `desktop-app/scripts/ui-fp-lib.js:51` | Handle this exception or don't catch it at all. | `04a633fb-941c-4926-b75f-0d3946b0639c` |
| MINOR | javascript:S2486 | `desktop-app/scripts/ui-fp-lib.js:182` | Handle this exception or don't catch it at all. | `b540de57-d965-4858-8a66-4c148751cd95` |
| MINOR | javascript:S2486 | `desktop-app/scripts/ui-fp-lib.js:207` | Handle this exception or don't catch it at all. | `5c8fb338-f24b-4f16-9403-a15f83af1bf0` |
| MINOR | javascript:S7735 | `desktop-app/scripts/ui-fp-merge.js:17` | Unexpected negated condition. | `421752ab-6cd8-49a9-914b-54f80eaaaeb5` |
| MINOR | javascript:S7780 | `desktop-app/scripts/ui-fp-merge.js:68` | `String.raw` should be used to avoid escaping `\`. | `23fb14c7-f9f5-4b9b-8244-e77f7f17dfc5` |
| MINOR | javascript:S7781 | `desktop-app/scripts/ui-fp-merge.js:68` | Prefer `String#replaceAll()` over `String#replace()`. | `6673f5aa-696e-44a0-8aa6-052f6eb5750b` |
| MINOR | javascript:S7781 | `desktop-app/scripts/ui-fp-merge.js:68` | Prefer `String#replaceAll()` over `String#replace()`. | `fb150205-1c19-459f-9ac8-256218440722` |

> 本报告为修复前基线，后续以复扫报告为准。
