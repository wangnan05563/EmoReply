#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""生成 50 张“聊天布局”OCR 评测样本（合成代理样本，不是用户真实聊天记录）。

用途：在没有 50–100 张真实微信/钉钉截图的情况下，先用可控的 1080×2340 聊天页面
验证 PP-OCRv6-tiny 在小字、深色、表情、图片消息等场景的识别下限。每张图同时生成
逐行 ground truth，供 CER 脚本使用。

生成结果默认写到 D:/code/otherProjects/EmoReply/release/ocr-bench/ocr-samples。
"""
import argparse
import json
import os
import random
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

W, H = 1080, 2340
CROP_TOP = 260
CROP_BOTTOM = 190
FONT_PATH = r"C:\Windows\Fonts\msyh.ttc"
FONT_BOLD = r"C:\Windows\Fonts\msyhbd.ttc"

MESSAGES = {
    "s01": [
        "我可能要晚到十分钟。", "没事，我在A口等你。", "地铁今天特别挤。",
        "你到了给我发消息。", "好，我马上就到。", "外面下雨了，带伞了吗？",
        "带了，别担心。", "我在便利店买瓶水。", "帮我带一瓶。", "好。",
    ],
    "s02": [
        "中午吃什么？", "楼下新开了家面馆。", "听说牛肉面不错。",
        "那就去试试。", "十二点楼下见。", "要不要叫上小王？",
        "我问一下他。", "他说可以。", "那我先占位置。", "好，马上下来。",
    ],
    "s03": [
        "你的快递到门口了。", "放快递柜还是送上来？", "放柜子吧，我下班取。",
        "柜子满了。", "那放物业前台。", "物业六点下班。",
        "我六点半到家。", "我让快递员再送一次。", "麻烦你了。", "没事。",
    ],
    "s04": [
        "今晚可能要加班。", "大概到几点？", "九点左右。",
        "我先吃饭，不等你了。", "好，给我留一点。", "想吃什么？",
        "随便，清淡点。", "那我煮点粥。", "可以。", "到家给我发消息。",
    ],
    "s05": [
        "这个月房租该交了。", "我知道，周五转你。", "好的，记得备注房租。",
        "没问题。", "水电费一起吗？", "水电我另算。",
        "那这周把账单发我。", "今晚发你。", "收到。", "谢谢。",
    ],
    "s06": [
        "老师今天布置了手抄报。", "又是手抄报？", "明天要交。",
        "今晚得赶紧做。", "我回去辅导他。", "胶棒和彩笔还有吗？",
        "我下班买。", "再买张八开的纸。", "好。", "别弄太晚。",
    ],
    "s07": [
        "明天上午的号还有吗？", "我看了，只有下午。", "下午几点？",
        "三点半。", "那请半天假。", "我帮你挂。",
        "挂儿科还是内科？", "儿科。", "身份证号发我。", "马上发。",
    ],
    "s08": [
        "下周的机票我想改一下。", "怎么了？", "孩子学校有活动。",
        "改到什么时候？", "往后推两天。", "酒店也要改。",
        "我联系客服。", "改签费多少？", "我问问再告诉你。", "好，先别退。",
    ],
    "s09": [
        "收到的杯子有裂痕。", "拍照给客服。", "已经拍了。",
        "他们怎么说？", "让申请退款。", "运费谁出？",
        "说商家承担。", "那就退吧。", "我把快递单号发你。", "好。",
    ],
    "s10": [
        "楼上晚上太吵了。", "几点开始的？", "十点以后还有拖动声。",
        "要不要找物业？", "我先在群里说一声。", "我陪你一起去。",
        "明天晚上吧。", "可以。", "先把录音存好。", "我已经录了。",
    ],
}

SCENARIO_NAMES = {
    "s01": "迟到", "s02": "午饭", "s03": "快递", "s04": "加班", "s05": "房租",
    "s06": "孩子作业", "s07": "医院挂号", "s08": "旅游改期", "s09": "购物退款", "s10": "邻居噪音",
}

STYLES = [
    ("light", "浅色", 28, False),
    ("dark", "深色", 28, True),
    ("small", "浅色小字", 22, False),
    ("large", "浅色大字", 34, False),
    ("mixed", "深色小字含表情图片", 22, True),
]


def font(size, bold=False):
    return ImageFont.truetype(FONT_BOLD if bold else FONT_PATH, size=size, index=0)


def wrap_lines(draw, text, fnt, max_width):
    lines = []
    current = ""
    for ch in text:
        candidate = current + ch
        if current and draw.textlength(candidate, font=fnt) > max_width:
            lines.append(current)
            current = ch
        else:
            current = candidate
    if current:
        lines.append(current)
    return lines or [""]


def draw_avatar(draw, cx, cy, r, color):
    draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=color)
    draw.ellipse((cx - r * 0.28, cy - r * 0.45, cx + r * 0.28, cy + r * 0.06), fill=(245, 245, 245))
    draw.arc((cx - r * 0.5, cy + r * 0.02, cx + r * 0.5, cy + r * 0.62), 200, 340, fill=(245, 245, 245), width=max(2, r // 10))


def draw_emoji(draw, x, y, size, dark):
    # 只画图形，不写文字；避免把 emoji 计入 CER ground truth。
    face = (255, 210, 70) if not dark else (255, 200, 70)
    draw.ellipse((x, y, x + size, y + size), fill=face)
    draw.ellipse((x + size * .28, y + size * .3, x + size * .38, y + size * .4), fill=(40, 40, 40))
    draw.ellipse((x + size * .62, y + size * .3, x + size * .72, y + size * .4), fill=(40, 40, 40))
    draw.arc((x + size * .25, y + size * .4, x + size * .75, y + size * .8), 20, 160, fill=(40, 40, 40), width=2)


def draw_media(draw, x, y, w, h, dark):
    # 图片消息占位：没有文字，只有缩略图，用来测试 OCR 是否会误识别图片内容。
    base = (52, 58, 64) if dark else (210, 214, 218)
    accent = (86, 96, 108) if dark else (184, 190, 196)
    draw.rounded_rectangle((x, y, x + w, y + h), radius=18, fill=base)
    draw.rectangle((x + 18, y + 18, x + w - 18, y + h - 18), fill=accent)
    draw.ellipse((x + 38, y + 40, x + 96, y + 98), fill=(250, 250, 250))
    draw.polygon([(x + 40, y + h - 36), (x + w * .42, y + h * .42), (x + w * .68, y + h - 36)], fill=(120, 140, 150))
    draw.polygon([(x + w * .48, y + h - 36), (x + w * .72, y + h * .5), (x + w - 40, y + h - 36)], fill=(150, 170, 175))


def draw_sample(path, scenario, style_name, dark, font_px, index):
    img = Image.new("RGB", (W, H), (17, 17, 17) if dark else (237, 237, 237))
    draw = ImageDraw.Draw(img)

    # 状态栏与标题栏：位于 crop 之外，仅用于还原聊天页面的真实观感。
    bg_header = (29, 33, 38) if dark else (237, 237, 237)
    draw.rectangle((0, 0, W, 240), fill=bg_header)
    draw.text((40, 30), "9:41", font=font(26), fill=(220, 220, 220) if dark else (40, 40, 40))
    draw.rectangle((930, 36, 960, 54), outline=(180, 180, 180), width=2)
    draw.rectangle((934, 40, 948, 50), fill=(180, 180, 180))
    draw.arc((960, 34, 990, 58), 270, 90, fill=(180, 180, 180), width=2)
    draw.polygon([(350, 150), (315, 105), (315, 195)], fill=(70, 70, 70) if not dark else (230, 230, 230))
    title = "微信" if index % 2 == 0 else "钉钉"
    draw.text((W / 2, 105), title, font=font(38, True), fill=(30, 30, 30) if not dark else (235, 235, 235), anchor="mm")
    draw.text((W / 2, 165), "3人聊天", font=font(22), fill=(120, 120, 120) if not dark else (170, 170, 170), anchor="mm")

    body_top = CROP_TOP
    y = body_top + 45
    fnt = font(font_px)
    line_h = int(font_px * 1.35)
    pad_x, pad_y = 24, 16
    max_text_w = 700
    expected = []
    rng = random.Random(index + 17)

    for msg_index, text in enumerate(MESSAGES[scenario]):
        if msg_index == 4 and style_name in ("mixed", "large"):
            media_w, media_h = 420, 280
            mx = 150 if msg_index % 2 else W - 150 - media_w
            draw_media(draw, mx, y, media_w, media_h, dark)
            y += media_h + 34

        incoming = msg_index % 2 == 0
        lines = wrap_lines(draw, text, fnt, max_text_w)
        text_w = max(draw.textlength(line, font=fnt) for line in lines)
        bubble_w = int(text_w + pad_x * 2)
        bubble_h = len(lines) * line_h + pad_y * 2
        if incoming:
            bx = 135
            avatar_x = 72
        else:
            bx = W - 120 - bubble_w
            avatar_x = W - 52
        bubble_color = ((255, 255, 255) if not dark else (45, 45, 45)) if incoming else ((149, 236, 105) if not dark else (32, 78, 43))
        text_color = (24, 24, 24) if not dark else (235, 235, 235)
        if not incoming and not dark:
            text_color = (18, 36, 18)
        draw_avatar(draw, avatar_x, y + min(50, bubble_h // 2), 36, (90, 130, 170) if incoming else (160, 120, 80))
        draw.rounded_rectangle((bx, y, bx + bubble_w, y + bubble_h), radius=20, fill=bubble_color)
        ty = y + pad_y
        for line in lines:
            draw.text((bx + pad_x, ty), line, font=fnt, fill=text_color)
            expected.append(line)
            ty += line_h
        if style_name == "mixed" and msg_index % 3 == 2:
            draw_emoji(draw, min(bx + bubble_w - 44, W - 110), y + bubble_h - 48, 30, dark)
        y += bubble_h + 30
        if y + 100 > H - CROP_BOTTOM:
            break

    # 底部输入栏：位于 crop 之外，避免固定 UI 文本污染 CER。
    draw.rectangle((0, H - 190, W, H), fill=(250, 250, 250) if not dark else (30, 30, 30))
    draw.rounded_rectangle((40, H - 150, W - 130, H - 70), radius=30, fill=(255, 255, 255) if not dark else (45, 45, 45))
    draw.text((70, H - 128), "输入消息", font=font(24), fill=(160, 160, 160))
    draw.ellipse((W - 100, H - 145, W - 40, H - 85), fill=(70, 160, 90))

    img.save(path, "PNG", optimize=True)
    return expected


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", default=r"D:\code\otherProjects\EmoReply\release\ocr-bench\ocr-samples")
    args = parser.parse_args()
    out = Path(args.out)
    (out / "images").mkdir(parents=True, exist_ok=True)

    manifest = []
    n = 0
    for scenario in MESSAGES:
        for style_name, style_label, font_px, dark in STYLES:
            n += 1
            sample_id = f"{scenario}-{style_name}"
            image_name = f"{sample_id}.png"
            expected = draw_sample(out / "images" / image_name, scenario, style_name, dark, font_px, n)
            manifest.append({
                "id": sample_id,
                "scenario": SCENARIO_NAMES[scenario],
                "style": style_label,
                "fontPx": font_px,
                "image": f"images/{image_name}",
                "width": W,
                "height": H,
                "cropTop": CROP_TOP,
                "cropBottom": CROP_BOTTOM,
                "expected": expected,
                "note": "合成聊天布局代理样本；非用户真实微信/钉钉截图",
            })

    (out / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"generated {len(manifest)} samples at {out}")
    print(f"manifest: {out / 'manifest.json'}")


if __name__ == "__main__":
    main()
