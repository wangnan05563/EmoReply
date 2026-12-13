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
  android-app/app/src/main/res 下的启动器图标、自适应背景、App 内 logo
  （app res 只落 @drawable 自适应层，不再生成无人引用的 @mipmap 副本与商店图）

说明：
  - 3D 原图不是透明底，先按饱和色定位实体边界，再套与毛绒超椭圆匹配的圆角遮罩，
    裁掉影棚白底与底部投影；遮罩内缩 4.5%，避免深色桌面上出现白色描边。
  - 所有尺寸均由 1024 透明母版 Lanczos 缩放，保证小尺寸边缘干净。
  - Android 自适应图标把 3D 方块缩进 66dp 安全区（约 108dp 的 60%），
    外圈用方块自身边缘色渐变；避免满幅背景被启动器裁掉只露出白色气泡。
  - 仅依赖 Pillow（见同目录 requirements.txt），不再依赖 numpy。
"""
from __future__ import annotations

import io
import struct
from pathlib import Path

from PIL import Image, ImageDraw

BRAND = Path(__file__).resolve().parents[1]
ROOT = BRAND.parent
SRC = BRAND / "phase3-icon-3d" / "emoreply-icon-phase3-3d-4k.png"
TILE_DIR = BRAND / "phase3-icon-3d"

RESAMPLE = Image.Resampling.LANCZOS
TILE_SIZE = 1024
MASK_PAD = 0.045          # 母版四周透明留白（相对 1024）
MASK_RADIUS = 0.31        # 超椭圆圆角半径（相对 1024）
ADAPTIVE_FILL = 0.60      # 自适应背景：3D 方块占 108dp 画布的比例（≤66dp 安全区，留 1dp 余量）
LEGACY_FILL = 0.86        # 传统图标：3D 方块占画布比例，四周留同色边缘
OFF_WHITE = (245, 247, 246)


def build_tile() -> Image.Image:
    """从 4K 原图裁出毛绒徽标，输出 1024 透明圆角母版。"""
    src = Image.open(SRC).convert("RGB")
    # 先缩到 1024 做实体定位，再按比例映射回 4K 裁切，兼顾速度与精度。
    probe = src.resize((1024, 1024), RESAMPLE)
    # 纯 PIL 扫描定位实体（不依赖 numpy）：高饱和且非白像素视为主体。
    px = probe.load()
    min_x, min_y, max_x, max_y = 1024, 1024, -1, -1
    for y in range(1024):
        for x in range(1024):
            r, g, b = px[x, y]
            if max(r, g, b) - min(r, g, b) > 45 and (r + g + b) / 3 < 235:
                if x < min_x:
                    min_x = x
                if x > max_x:
                    max_x = x
                if y < min_y:
                    min_y = y
                if y > max_y:
                    max_y = y
    if max_x < 0:
        raise RuntimeError("未能在源图中定位到彩色图标主体")
    scale = src.width / 1024.0
    x0, x1 = int(min_x * scale), int(max_x * scale)
    y0, y1 = int(min_y * scale), int(max_y * scale)
    w, h = x1 - x0 + 1, y1 - y0 + 1
    side = min(int(max(w, h) * 1.02), src.width, src.height)
    cx, cy = (x0 + x1) // 2, (y0 + y1) // 2
    # 主体贴边时把裁切框夹回源图内，避免 PIL 用黑色填充越界区、在圆角外沿留黑边。
    left = max(0, min(cx - side // 2, src.width - side))
    top = max(0, min(cy - side // 2, src.height - side))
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


def tile_edge_colors(tile: Image.Image) -> tuple[tuple[int, int, int], ...]:
    """取 3D 方块上/中/下边缘色并压暗，作为外圈渐变，避免出现高亮硬边框。"""
    x0, y0, x1, y1 = tile.getbbox()
    cx, cy = (x0 + x1) // 2, (y0 + y1) // 2
    top = tile.getpixel((cx, y0 + 10))[:3]
    bottom = tile.getpixel((cx, y1 - 10))[:3]
    left = tile.getpixel((x0 + 10, cy))[:3]
    right = tile.getpixel((x1 - 10, cy))[:3]
    mid = tuple((left[i] + right[i]) // 2 for i in range(3))
    # 取样点仍是方块亮部，压暗后才不会在外圈形成一圈亮蓝/亮青边。
    top = tuple(int(c * 0.55) for c in top)
    mid = tuple(int(c * 0.75) for c in mid)
    bottom = tuple(int(c * 0.90) for c in bottom)
    return top, mid, bottom


def gradient(size: int, top, mid, bottom) -> Image.Image:
    """按方块边缘色生成竖向渐变，作为自适应图标外圈。"""
    img = Image.new("RGB", (size, size))
    draw = ImageDraw.Draw(img)
    for y in range(size):
        t = y / max(1, size - 1)
        if t <= 0.55:
            k = t / 0.55
            a, b = top, mid
        else:
            k = (t - 0.55) / 0.45
            a, b = mid, bottom
        color = tuple(int(a[i] + (b[i] - a[i]) * k) for i in range(3))
        draw.line([(0, y), (size, y)], fill=color)
    return img


def icon_on_dark_gradient(tile: Image.Image, size: int, fill: float) -> Image.Image:
    """把 3D 方块缩到 fill 并居中，外圈用方块自身边缘色渐变。"""
    content = tile.crop(tile.getbbox())
    inner = max(1, int(round(size * fill)))
    scaled = content.resize((inner, inner), RESAMPLE)
    canvas = gradient(size, *tile_edge_colors(tile)).convert("RGBA")
    canvas.alpha_composite(scaled, ((size - inner) // 2, (size - inner) // 2))
    return canvas.convert("RGB")


def transparent_foreground(size: int) -> Image.Image:
    """自适应前景留空：完整图标已放在 background 层，避免图层位移时露边。"""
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
                       in_app_logo: bool, mirror_mipmap: bool = True) -> None:
    legacy = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}
    adaptive = {"mdpi": 108, "hdpi": 162, "xhdpi": 216, "xxhdpi": 324, "xxxhdpi": 432}

    # 传统启动器：3D 方块缩到 86%，外圈用方块边缘色延展；圆形图标再套圆形裁切。
    for density, px in legacy.items():
        out = base / f"mipmap-{density}"
        out.mkdir(parents=True, exist_ok=True)
        full = icon_on_dark_gradient(tile, px, LEGACY_FILL)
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

    # 自适应图层：background 放“3D 方块 + 边缘色渐变”的完整图，foreground 留空。
    # 不能把满幅 3D 图当 background——启动器只保留中央约 72/108，外圈会被裁掉。
    # mirror_mipmap=False 用于 app res：只落 @drawable，不再生成无人引用的 mipmap 副本。
    for density, px in adaptive.items():
        folders = [base / f"drawable-{density}"]
        if mirror_mipmap:
            folders.append(base / f"mipmap-{density}")
        for folder in folders:
            folder.mkdir(parents=True, exist_ok=True)
            icon_on_dark_gradient(tile, px, ADAPTIVE_FILL).save(
                folder / "ic_launcher_background.png"
            )
            transparent_foreground(px).save(folder / "ic_launcher_foreground.png")

    if store:
        out = base / "store"
        out.mkdir(parents=True, exist_ok=True)
        icon_on_dark_gradient(tile, 512, LEGACY_FILL).save(out / "ic_launcher-playstore.png")
    elif mirror_mipmap:
        icon_on_dark_gradient(tile, 512, LEGACY_FILL).save(
            base / "mipmap-xxxhdpi" / "ic_launcher_playstore.png"
        )

    if in_app_logo:
        # App 内品牌位：About 28dp / 引导页 64dp（T08756 由 80dp 下调），按 xxhdpi 384、xxxhdpi 512 出图。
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
        tile, store=False, in_app_logo=True, mirror_mipmap=False,
    )
    print("done: 3D icon assets generated")


if __name__ == "__main__":
    main()

