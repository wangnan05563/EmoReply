# T06087 release 真机验收与钉钉节点读屏修复（2026-11-26）

> 2026-11-27 文档清理：过程截图已归档到 `.tmp/docs-archive-2026-11-27/docs/`；下文截图文件名保留为证据索引，不再放在 `docs/` 内。

## 结论

- release debug-signed 真机冒烟 Pass：安装、冷启动、三项授权、钉钉 IME、读屏上下文、候选插入均完成；全程无 `FATAL EXCEPTION`。
- 发现并修复一个 P0 级钉钉读屏缺陷：`iv_water_mark` 全屏水印背景被当成图片消息区域，导致节点树读屏全部被过滤，系统永久回退到带水印的 OCR；水印再污染发送者/侧别，出现「对方：查看王南05563…」「对方：本群可编辑」，并把本人文件卡片判成对方。
- 修复后同一聊天页上下文干净：`对方：@见博 苏州投产，请个假哈`，候选与最后一条对方消息语义一致；BEMP 长机器人消息 5 条上下文/2 候选，release 插入文本逐字一致。
- 仍未完成：本人文件卡片/无「X说」节点消息进入上下文、同一 InputConnection 热切换聊天、3 秒撤销条稳定截图。当前 release 仍是 debug 证书签名，不可正式分发。

## 构建与安装

| 项目 | 值 |
|---|---|
| 设备 | SM-G9980，Android 15，arm64-v8a，1440×3200 |
| 连接 | 无线 ADB mDNS `adb-R5CR716VVEM-WUdLKV._adb-tls-connect._tcp` |
| release unsigned | `release/build/app/outputs/apk/release/app-release-unsigned.apk`，`50,444,973 B`，SHA-256 `7eed7b74121f7a20a3abdaf84f8eff4a5d4919d2ee14bdecd958132e0bba18a3` |
| release debug-signed | `release/artifacts/EmoReply-0.1.0-poc-arm64-debugsigned.apk`，`50,526,752 B`，SHA-256 `594a3c60340d38ce911a33c71fe7c36f4a88ba2fe9b4e9522c6dbdfed1611e63` |
| 签名 | Android Debug 证书；仅本地冒烟，不能正式发布 |
| 构建时间 | 2026-11-26 21:30（release 最终）、20:56（debug MNN 包） |

## release 冒烟结果

1. `adb install -r` 成功，`versionCode=251302`、`versionName=0.1.0-poc`。
2. 冷启动进入 `MainActivity`；补 `POST_NOTIFICATIONS`、通知监听、无障碍、默认 IME 后，首页显示「通知监听 ✓ · 输入法已启用 ✓ · 已设为默认 ✓」。
3. 钉钉 BEMP 群输入框呼出 EmoReply 工具栏（AI 生成 / 键盘 / 读上下文 / 更多）。
4. 点「读上下文」：`手动生成（会话上下文 5 条，候选 2 条）`，上下文首行是机器人长消息 `对方：[BEMP5.0 Release版本] …`，无截图水印串。
5. 点击第一条候选后，通过 `uiautomator` 读 `rich_edit_text`：
   `收到，沧州银行这个包我先记下了，需要配合随时喊我 😊`
   与候选文本逐字一致，未发送；验收后已清空该草稿。
6. `logcat` 搜 `FATAL EXCEPTION` 为 0；release 日志只保留 `capture: dingtalk node_spoken=1 result=1`，不含聊天正文或本人昵称。

证据：`final-home.png`、`final-read.png`、`final-insert.png`（已归档至 `.tmp/docs-archive-2026-11-27/docs/`）。

## P0：钉钉节点读屏被全屏水印拦截

### 复现（修复前）

票据业务交付团队，焦点输入框，点「读上下文」：

```text
对方：@见博苏州投产，请个假哈Q见博…
对方：查看王南05563王南05563王南05563王南05563 45人未读
对方：本群可编辑
```

候选因此生成「这条看着像是不小心发错群了…」「这条内容我没太看明白…」等错向回复。证据：`docs/chatA-read.png`（debug，修复前）。

### 根因

1. DingTalk 聊天背景 `com.alibaba.android.rimet:id/iv_water_mark` 的 bounds 为 `[0,270][1440,2173]`，是 `ImageView` 且 ≥ `IMAGE_REGION_MIN_PX=200`；`collect()` 把它加入 `imageRegions`。
2. `isInsideImage()` 用节点中心点判断，聊天区所有消息节点中心都落在该全屏矩形内 → `capture: result=0`。
3. 节点路径失败后走 OCR；截图水印 `王南 05563` / `恒生公司 王南 17680` 对角平铺，OCR 把多段水印并进同一行：
   `查看王南05563王南05563王南05563王…`，行框左缘被拉到 29px。
4. `dingTalkSenderLabels()` 只接受 2–4 个纯汉字，`王南05563` 不匹配 → 拿不到本人姓名侧别提示；`judgeDingTalkSides()` 看到 `left=29 ≤ 0.20*sw`，按「从最左起排=对方」兜底，于是本人文件卡片和「本群可编辑」全判成对方。

### 修复

- `EmoReplyReaderService.kt` `collect()`：跳过 `viewId` 含 `water_mark`/`watermark` 的 ImageView，不再把它登记为图片消息区域。
- `NodeLine` 增加 `avatarName` / `avatarMine`；钉钉头像节点 `chattting_avatar` 记录昵称，右缘头像（`left ≥ 0.6*sw`）识别为本人。
- `captureVisibleMessages()` 增加钉钉节点优先分支：解析消息节点 `content-desc` 的 `X说正文`，按 `X ∈ 右缘头像昵称` 标 `我：`，否则 `对方：`；解析到 ≥1 条即返回，不再走 OCR fallback。
- 常量 `DINGTALK_SPOKEN_LINE = ^([\u4e00-\u9fa5A-Za-z0-9_]{2,12})说([\s\S]+)$`。

### 修复后验证

- debug 票据业务群：`capture: dingtalk node_spoken=1 result=1 self=王南`；上下文只有 `对方：@见博 苏州投产，请个假哈`，候选「收到，苏州投产顺利哈，请假的事我这边知道了」等 2 条。证据：`docs/chatA-fixed.png`。
- debug BEMP 群：5 条上下文，长机器人消息完整保留，候选「收到，沧州银行的 BEMP5.0 版本包…」「收到，包名和下载地址都记下了…」。证据：`docs/bemp-fixed.png`。
- release BEMP 群：最终 21:30 构建同样 5 条/2 候选，插入成功。证据：`docs/final-read.png`、`docs/final-insert.png`（早一轮 `docs/release-read.png`、`docs/release-insert2.png` 行为一致）。

## 残余与边界

- 节点优先分支只收 `X说正文`；本人文件卡片、图片卡片等没有「说」的节点仍不会进入上下文（修复前是误判成对方，修复后是直接缺省）。下一版需要补文件卡片/本人消息的节点识别，而不是回到 OCR。
- 钉钉姓名标签：节点路径已识别本人头像昵称 `self=王南`，长机器人消息（BEMP）判「对方」；但本轮可见的本人文件卡片没有「X说」节点，未进入上下文，2–4 字本人姓名标签还没有真实「本人发言」样本。
- 未制造同一 `InputConnection` 内切换聊天的场景；已做的是「返回会话列表→打开另一聊天→新输入会话」的跨会话验证，BEMP/票据两页候选没有串。
- 3 秒撤销条未稳定截到；撤回失败路径仍未单独演证。
- MNN round3 已在同一真机 debug 包重跑恢复：12/12、`backend=mnn`、0 error、285 行，`totalMs` 平均 234.1、`wallMs` 平均 293.1，与 round2 文本 12/12 一致。细节见 [T06087 MNN 复核](T06087-MNN后端接入与12张真实截图复核_2026-11-25.md)，原始结果见 `evidence/T06087/results/results-arm64-mnn-round3.json`。
- `app-release-debugsigned.apk` 只是 debug 证书冒烟包；项目仍无生产 keystore，不能对外分发。
