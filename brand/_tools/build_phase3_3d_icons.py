# -*- coding: utf-8 -*-
"""
EmoReply 三期 3D 毛绒图标资产构建

输入：
  brand/phase3-icon-3d/emoreply-icon-phase3-3d-4k.png  (4096 RGB，浅灰影棚背景)

输出：
  brand/phase3-icon-3d/emoreply-icon-phase3-3d-tile-1024.png  (透明圆角母版)
  brand/phase3-icon-3d/emoreply-icon-phase3-3d-tile-512.png
  brand/png、brand/ico、brand/favicon、brand/android、brand/ios
  desktop-app/assets/emoreply.ico / favicon.ico / emoreply.icns / emoreply-*.png
  android-app/app/src/main/res 下的启动器图标、自适应前景、商店图、App 内 logo

说明：
  - 3D 原图不是透明底，先按饱和色定位实体边界，再套与毛绒超椭圆匹配的圆角遮罩，
    裁掉影棚白底与底部投影；遮罩内缩 4.5%，避免深色桌面上出现白色描边。
  - 所有尺寸均由 1024 透明母版 Lanczos 缩放，保证小尺寸边缘干净。
"""
from __future__ import annotations

import io
import struct
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

BRAND = Path(__file__).resolve().parents[1]
ROOT = BRAND.parent
SRC = BRAND / "phase3-icon-3d" / "emoreply-icon-phase3-3d-4k.png"
TILE_DIR = BRAND / "phase3-icon-3d"

RESAMPLE = Image.Resampling.LANCZOS
TILE_SIZE = 1024
MASK_PAD = 0.045          # 母版四周透明留白（相对 1024）
MASK_RADIUS = 0.31        # 超椭圆圆角半径（相对 1024）
OFF_WHITE = (245, 247, 246)
NAVY = (8, 39, 94)
TEAL = (33, 175, 175)
MID = (16, 81, 122)


def build_tile() -> Image.Image:
    """从 4K 原图裁出毛绒徽标，输出 1024 透明圆角母版。"""
    src = Image.open(SRC).convert("RGB")
    # 先缩到 1024 做实体定位，再按比例映射回 4K 裁切，兼顾速度与精度。
    probe = src.resize((1024, 1024), RESAMPLE)
    arr = np.asarray(probe).astype(np.int16)
    sat = arr.max(axis=2) - arr.min(axis=2)
    gray = arr.mean(axis=2)
    solid = (sat > 45) & (gray < 235)
    ys, xs = np.where(solid)
    if len(xs) == 0:
        raise RuntimeError("未能在源图中定位到彩色图标主体")
    scale = src.width / 1024.0
    x0, x1 = int(xs.min() * scale), int(xs.max() * scale)
    y0, y1 = int(ys.min() * scale), int(ys.max() * scale)
    w, h = x1 - x0 + 1, y1 - y0 + 1
    side = int(max(w, h) * 1.02)
    cx, cy = (x0 + x1) // 2, (y0 + y1) // 2
    left, top = cx - side // 2, cy - side // 2
    crop = src.crop((left, top, left + side, top + side)).resize(
        (TILE_SIZE, TILE_SIZE), RESAMPLE
    )

    # 4 倍超采样画圆角遮罩，缩小后边缘抗锯齿。
    ss = 4
    mask = Image.new("L", (TILE_SIZE * ss, TILE_SIZE * ss), 0)
    draw = ImageDraw.Draw(mask)
    pad = int(TILE_SIZE * ss * MASK_PAD)
    radius = int(TILE_SIZE * ss * MASK_RADIUS)
    draw.rounded_rectangle(
        (pad, pad, TILE_SIZE * ss - pad, TILE_SIZE * ss - pad),
        radius=radius,
        fill=255,
    )
    mask = mask.resize((TILE_SIZE, TILE_SIZE), RESAMPLE)
    tile = crop.copy()
    tile.putalpha(mask)
    print(f"source bbox: {(x0, y0, x1, y1)}  crop side: {side}")
    return tile


def fit_tile(tile: Image.Image, size: int, fill: float = 1.0,
             bg: tuple[int, int, int] | None = None) -> Image.Image:
    """把母版等比缩放到 size*fill，居中放入透明或指定底色画布。"""
    inner = max(1, int(round(size * fill)))
    scaled = tile.resize((inner, inner), RESAMPLE)
    if bg is None:
        canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        canvas.alpha_composite(scaled, ((size - inner) // 2, (size - inner) // 2))
        return canvas
    canvas = Image.new("RGB", (size, size), bg)
    canvas.paste(scaled, ((size - inner) // 2, (size - inner) // 2), scaled)
    return canvas


def write_ico(path: Path, tile: Image.Image, sizes: list[int]) -> None:
    """手工写 ICO：PNG 条目，Windows Vista+ / electron-builder 通用。"""
    path.parent.mkdir(parents=True, exist_ok=True)
    blobs: list[bytes] = []
    for s in sizes:
        buf = io.BytesIO()
        fit_tile(tile, s).save(buf, format="PNG")
        blobs.append(buf.getvalue())

    n = len(sizes)
    header = struct.pack("<HHH", 0, 1, n)
    offset = 6 + 16 * n
    entries, datas = b"", b""
    for s, blob in zip(sizes, blobs):
        dim = s if s < 256 else 0
        entries += struct.pack("<BBBBHHII", dim, dim, 0, 0, 1, 32, len(blob), offset)
        offset += len(blob)
        datas += blob
    path.write_bytes(header + entries + datas)
    print(f"ico  {path} ({path.stat().st_size:,} B, {len(sizes)} sizes)")


def write_icns(path: Path, tile: Image.Image) -> None:
    """PNG 版 ICNS（ic07/ic08/ic09/ic10），供 Electron macOS 打包。"""
    path.parent.mkdir(parents=True, exist_ok=True)
    entries = b""
    for tag, s in (("ic07", 128), ("ic08", 256), ("ic09", 512), ("ic10", 1024)):
        buf = io.BytesIO()
        fit_tile(tile, s).save(buf, format="PNG")
        data = buf.getvalue()
        entries += tag.encode("ascii") + struct.pack(">I", len(data) + 8) + data
    blob = b"icns" + struct.pack(">I", len(entries) + 8) + entries
    path.write_bytes(blob)
    print(f"icns {path} ({path.stat().st_size:,} B)")


def gradient(size: int) -> Image.Image:
    """品牌竖向渐变：深蓝 → 中段 → 青。"""
    img = Image.new("RGB", (size, size))
    draw = ImageDraw.Draw(img)
    for y in range(size):
        t = y / max(1, size - 1)
        if t <= 0.55:
            k = t / 0.55
            a, b = NAVY, MID
        else:
            k = (t - 0.55) / 0.45
            a, b = MID, TEAL
        color = tuple(int(a[i] + (b[i] - a[i]) * k) for i in range(3))
        draw.line([(0, y), (size, y)], fill=color)
    return img


def full_bleed(tile: Image.Image, size: int, zoom: float = 1.06) -> Image.Image:
    """Android 自适应/商店用全幅图：3D 徽标放大后铺满画布，四角用同向渐变兜底。"""
    canvas = gradient(size).convert("RGBA")
    inner = int(round(size * zoom))
    scaled = tile.resize((inner, inner), RESAMPLE)
    canvas.alpha_composite(scaled, ((size - inner) // 2, (size - inner) // 2))
    return canvas.convert("RGB")


def transparent_foreground(size: int) -> Image.Image:
    """自适应前景留空：全幅 3D 已放在 background 层，避免图标套图标。"""
    return Image.new("RGBA", (size, size), (0, 0, 0, 0))


def write_brand(tile: Image.Image) -> None:
    for s in (1024, 512, 256, 128, 64, 48, 32, 16):
        fit_tile(tile, s).save(BRAND / "png" / f"emoreply-{s}.png")
    write_ico(BRAND / "ico" / "emoreply.ico", tile, [16, 20, 24, 32, 40, 48, 64, 128, 256])
    write_ico(BRAND / "favicon" / "favicon.ico", tile, [16, 32, 48, 64])
    fit_tile(tile, 180, 0.92, OFF_WHITE).save(BRAND / "favicon" / "apple-touch-icon.png")
    fit_tile(tile, 192, 0.92, OFF_WHITE).save(BRAND / "favicon" / "pwa-192.png")
    fit_tile(tile, 512, 0.92, OFF_WHITE).save(BRAND / "favicon" / "pwa-512.png")

    # iOS：不透明满幅，系统再套圆角；留 4% 呼吸位。
    ios_dir = BRAND / "ios" / "AppIcon.appiconset"
    ios_icons = {
        "icon-20.png": 20, "icon-20@2x.png": 40, "icon-20@3x.png": 60,
        "icon-29.png": 29, "icon-29@2x.png": 58, "icon-29@3x.png": 87,
        "icon-40.png": 40, "icon-40@2x.png": 80, "icon-40@3x.png": 120,
        "icon-60@2x.png": 120, "icon-60@3x.png": 180,
        "icon-76.png": 76, "icon-76@2x.png": 152,
        "icon-83.5@2x.png": 167, "icon-1024.png": 1024,
    }
    for name, px in ios_icons.items():
        fit_tile(tile, px, 0.92, OFF_WHITE).save(ios_dir / name)


def write_android_tree(base: Path, tile: Image.Image, *, store: bool,
                       in_app_logo: bool) -> None:
    legacy = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}
    adaptive = {"mdpi": 108, "hdpi": 162, "xhdpi": 216, "xxhdpi": 324, "xxxhdpi": 432}

    # 传统启动器：全幅 3D 方块；圆形图标再套圆形裁切。
    for density, px in legacy.items():
        out = base / f"mipmap-{density}"
        out.mkdir(parents=True, exist_ok=True)
        full = full_bleed(tile, px, 1.04)
        full.save(out / "ic_launcher.png")
        round_img = full.convert("RGBA")
        ss = 4
        mask = Image.new("L", (px * ss, px * ss), 0)
        ImageDraw.Draw(mask).ellipse(
            (int(px * ss * 0.01), int(px * ss * 0.01),
             px * ss - int(px * ss * 0.01), px * ss - int(px * ss * 0.01)),
            fill=255,
        )
        mask = mask.resize((px, px), RESAMPLE)
        round_img.putalpha(mask)
        round_img.save(out / "ic_launcher_round.png")

    # 自适应图层：background 放全幅 3D，foreground 留空，避免“图标里再套一个图标”。
    for density, px in adaptive.items():
        for folder in (base / f"drawable-{density}", base / f"mipmap-{density}"):
            folder.mkdir(parents=True, exist_ok=True)
            full_bleed(tile, px, 1.06).save(folder / "ic_launcher_background.png")
            transparent_foreground(px).save(folder / "ic_launcher_foreground.png")

    if store:
        out = base / "store"
        out.mkdir(parents=True, exist_ok=True)
        full_bleed(tile, 512, 1.04).save(out / "ic_launcher-playstore.png")
    else:
        full_bleed(tile, 512, 1.04).save(
            base / "mipmap-xxxhdpi" / "ic_launcher_playstore.png"
        )

    if in_app_logo:
        # App 内品牌位：About 28dp / 引导页 80dp，按 xxhdpi 384、xxxhdpi 512 出图。
        for density, px in (("xxhdpi", 384), ("xxxhdpi", 512)):
            out = base / f"drawable-{density}"
            out.mkdir(parents=True, exist_ok=True)
            fit_tile(tile, px).save(out / "ic_brand_logo.png")


def write_desktop(tile: Image.Image) -> None:
    assets = ROOT / "desktop-app" / "assets"
    assets.mkdir(parents=True, exist_ok=True)
    write_ico(assets / "emoreply.ico", tile, [16, 20, 24, 32, 40, 48, 64, 128, 256])
    write_ico(assets / "favicon.ico", tile, [16, 32, 48, 64])
    write_icns(assets / "emoreply.icns", tile)
    for s in (512, 256, 128):
        fit_tile(tile, s).save(assets / f"emoreply-{s}.png")


def main() -> None:
    tile = build_tile()
    TILE_DIR.mkdir(parents=True, exist_ok=True)
    tile.save(TILE_DIR / "emoreply-icon-phase3-3d-tile-1024.png")
    fit_tile(tile, 512).save(TILE_DIR / "emoreply-icon-phase3-3d-tile-512.png")

    write_brand(tile)
    write_desktop(tile)
    write_android_tree(BRAND / "android", tile, store=True, in_app_logo=False)
    write_android_tree(
        ROOT / "android-app" / "app" / "src" / "main" / "res",
        tile, store=False, in_app_logo=True,
    )
    print("done: 3D icon assets generated")


if __name__ == "__main__":
    main()
