# EmoReply 三期应用图标 · 扁平矢量稿 + 3D 毛绒渲染

> 任务：T08747 ｜ 日期：2026-12-11 ｜ 模型：Agnes Image 2.5 Flash（4K 图生图）
> 状态：已定稿并接入产品。`brand/` 全尺寸资源、`android-app` 启动器/自适应/商店图标、`desktop-app` 安装包/窗口/托盘/网页图标与两端 App 内品牌位均已替换为 3D 毛绒版。

## 1. 设计概念：暖语气泡

延续一期/二期「对话气泡 + 爱心 + 星光」的语义骨架，针对三期「端侧 AI、日常陪伴」的亲和感做三点升级：

| 元素 | 语义 | 本次调整 |
| --- | --- | --- |
| 超椭圆徽标（深蓝 → 青） | 可信的容器 / 产品底色 | 保留品牌渐变，作为 Android 自适应图标底 |
| 圆角方形对话气泡（左下尾） | 聊天与回复 | 由椭圆改为圆角方形，更贴合系统图标语言，小尺寸边界更清晰 |
| 暖珊瑚爱心 | 共情与温度 | 由浅蓝 `#8DB9D5` 升级为暖珊瑚 `#FF8A73`，强化「高情商」的温度感 |
| 薄荷青四角星光 | AI 生成 | 保留 `#C5FEF5`，位置固定在右上，不与爱心抢焦点 |
| 暖白气泡 | 柔和触感 | 由纯白改为暖白 `#FFF7EF`，与毛绒材质天然亲和 |

## 2. 色彩规范

| 用途 | HEX | RGB |
| --- | --- | --- |
| 品牌深蓝（渐变起点） | `#08275E` | 8, 39, 94 |
| 渐变中段 | `#10517A` | 16, 81, 122 |
| 品牌青（渐变终点） | `#21AFAF` | 33, 175, 175 |
| 气泡暖白 | `#FFF7EF` | 255, 247, 239 |
| 爱心暖珊瑚 | `#FF8A73` | 255, 138, 115 |
| 星光薄荷青 | `#C5FEF5` | 197, 254, 245 |

渐变方向为垂直：`#08275E`（0%）→ `#10517A`（55%）→ `#21AFAF`（100%）。

## 3. 网格参数（1024 画布）

| 项目 | 数值 |
| --- | --- |
| 画布 | 1024 × 1024 |
| 超椭圆徽标 | 900 × 900，四边留 62，圆角 250 |
| 气泡主体 | 520 × 410（x 240–760，y 272–682），圆角 150 |
| 气泡尾 | 底部左侧，尖端约 (272, 742)，圆角收口 |
| 爱心 | 252 × 226（x 374–626，y 386–612） |
| 星光 | 中心 (782, 252)，直径 120 |
| 安全区 | 徽标四周 ≥ 112（沿用品牌规范） |

## 4. 交付文件

| 文件 | 说明 |
| --- | --- |
| `emoreply-icon-phase3-flat.svg` | 扁平矢量源文件（1024 画布，可无损缩放） |
| `emoreply-icon-phase3-flat.png` | 扁平稿位图，1024 × 1024，透明背景 RGBA |
| `emoreply-icon-phase3-3d-4k.png` | 3D 毛绒渲染成图，4096 × 4096，RGB，交付主图 |
| `emoreply-icon-phase3-3d-1024.png` | 3D 成图的 1024 预览版，便于快速查看与分享 |
| `emoreply-icon-phase3-3d-tile-1024.png` | 从 4K 主图裁切、去影棚底后的透明圆角母版，所有正式图标均由此派生 |
| `emoreply-icon-phase3-3d-tile-512.png` | 透明圆角母版 512 预览版 |

## 5. 3D 渲染说明

- 生成方式：以扁平稿（浅灰底 512px 参考图）做图生图，Agnes Image 2.5 Flash，`size=4K`、`ratio=1:1`。
- 画面约束：单一超椭圆毛绒坐垫、正面视角、垂直深蓝→青渐变、暖白毛绒气泡、珊瑚毛绒爱心、薄荷毛绒星光；浅灰无缝影棚背景，物体居中漂浮，左上柔光、右后轮廓光、下方柔影。
- 实际生成提示词：

```text
Convert this flat app icon logo into a single ultra-realistic 3D plush object, centered and floating in mid-air against a clean uniform light gray #E9E9E9 seamless studio background. The object is one perfectly symmetrical soft squircle app-icon cushion, seen from the front, entirely covered in dense hyper-realistic fur. Keep the exact original color scheme: the cushion fur is a smooth vertical gradient from deep navy blue #08275E at the top through mid blue #10517A to teal #21AFAF at the bottom. On the front face, a raised cream-white #FFF7EF fuzzy speech bubble with a rounded square body and a small tail at the lower left, a raised coral-pink #FF8A73 furry heart centered inside the bubble, and a small mint #C5FEF5 fuzzy four-point sparkle at the upper right corner. Every shape is made of plush fur with visible individual fibers, soft fuzz and tactile velvet texture. Surreal, tactile, modern, cozy and playful. Photorealistic studio lighting, soft key light from upper left, gentle rim light, soft natural drop shadow below the floating object, high resolution, 8k product render, clean minimal composition, no text, no watermark.
```

## 6. 验证记录

- 扁平稿：Chrome 无头渲染 SVG → 1024 × 1024 RGBA，透明通道正常；24/48/96/128/256px 逐级缩放检查，气泡尾与爱心在小尺寸仍可辨。
- 3D 成图：4096 × 4096 RGB，文件约 10.3 MB；100% 裁切检查毛发纤维、气泡尾、爱心与星光边缘，未见文字、水印或明显结构崩坏。
- 背景抽样：四角像素约 `#EEF0EF`–`#FCFDFC`，为干净的浅灰白影棚过渡；下方柔影自然，物体呈漂浮状态。
- 色彩一致性：深蓝/青渐变、暖白气泡与珊瑚爱心与扁平稿对应；受毛发受光影响，星光与爱心饱和度略高于平面稿，属于 3D 材质的正常表现。
- 图标切图：按饱和色定位徽标实体边界，4.5% 内缩圆角遮罩裁掉白底与投影，生成 1024 透明母版；16/24/32/48 小尺寸逐级检查，气泡尾、爱心与星光仍可辨。
- 接入验证：Windows ICO 含 16–256 共 9 档；Android 自适应图标为「渐变底 + 占 108dp 画布 60% 的 3D 方块」背景层 + 全透明前景层（方块落在 66dp 安全区内），传统方形/圆形图标、512 商店图与 App 内 `ic_brand_logo` 均已替换；桌面欢迎向导新增 64px 品牌图。

## 7. 维护方式

- 换图或调整留白/圆角时，重新运行 `brand/_tools/build_phase3_3d_icons.py`（仅依赖 Pillow，见同目录 `requirements.txt`），会一次生成 `brand/`、`desktop-app/assets/` 与 `android-app` 的全部图标资源。
- 3D 成图仍是视觉资产，不是可用的 3D 模型；如需动画版，可在此基础上另立「毛绒图标动效」任务。
- 体积提示：`emoreply-icon-phase3-3d-4k.png` 约 10.3MB，属于仓库里最大的二进制资产；后续换稿建议走 Git LFS 或外置设计盘，历史迁移需重写提交并强推、会破坏已有 `20261211-*` tag，故本轮未执行。
