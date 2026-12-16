#!/usr/bin/env python3
"""
Bake photorealistic WebP PBR texture sets (albedo, tangent normal, roughness)
into packages/client/public/textures/ from master photographic textures and
procedural pure-PIL C-accelerated generators (zero numpy dependency).
"""

from __future__ import annotations

import colorsys
import math
import os
import random
from pathlib import Path
from PIL import (
    Image,
    ImageChops,
    ImageDraw,
    ImageEnhance,
    ImageFilter,
    ImageFont,
    ImageOps,
)

REPO_ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = REPO_ROOT / "packages" / "client" / "public" / "textures"
ARTIFACT_DIR = Path(
    "/home/antigravity/.gemini/jetski/brain/v1/default/"
    "jetski_remote_agents_3p_devbox/dc0fd8df-6a99-4f9c-9782-4f430aef82d0"
)

MASTER_SKY = ARTIFACT_DIR / "tex_sky_harbor_1797396359828.jpg"
MASTER_CONTAINER_RED = ARTIFACT_DIR / "tex_container_red_1797396388250.jpg"
MASTER_CONTAINER_DOORS = ARTIFACT_DIR / "tex_container_doors_1797396400686.jpg"


def clamp(v: float, lo: float = 0.0, hi: float = 1.0) -> float:
    return lo if v < lo else (hi if v > hi else v)


def smoothstep(edge0: float, edge1: float, x: float) -> float:
    t = clamp((x - edge0) / (edge1 - edge0))
    return t * t * (3.0 - 2.0 * t)


def make_tileable_noise(
    width: int,
    height: int,
    seed: int,
    octaves: list[tuple[int, int, float]],
    stretch_x: float = 1.0,
) -> Image.Image:
    """
    Generate seamlessly wrapping 2D fBm noise by stacking tiled low-res lattices
    upscaled with BICUBIC (periodic via 3x3 wrap-tiling before crop).
    """
    rng = random.Random(seed)
    acc = [0.0] * (width * height)
    total_w = sum(w for _, _, w in octaves) or 1.0

    for gx, gy, weight in octaves:
        vals = [rng.randint(0, 255) for _ in range(gx * gy)]
        grid = Image.new("L", (gx, gy))
        grid.putdata(vals)
        # Tile 3x3 so bicubic filter wraps across boundaries without seams
        tiled = Image.new("L", (gx * 3, gy * 3))
        for ty in range(3):
            for tx in range(3):
                tiled.paste(grid, (tx * gx, ty * gy))
        scaled_w = int(width * 3 * stretch_x)
        scaled = tiled.resize((scaled_w, height * 3), Image.Resampling.BICUBIC)
        crop_x = int(width * stretch_x)
        cropped = scaled.crop((crop_x, height, crop_x + width, height * 2))
        data = cropped.getdata()
        inv = weight / total_w
        for i, px in enumerate(data):
            acc[i] += px * inv

    out = Image.new("L", (width, height))
    out.putdata([int(clamp(v, 0.0, 255.0)) for v in acc])
    return out


def height_to_normal(height_img: Image.Image, strength: float = 2.6, wrap: bool = True) -> Image.Image:
    """Compute crisp OpenGL tangent-space normal map (+Y up) via wrapped Sobel kernels."""
    w, h = height_img.size
    if wrap:
        pad = 2
        padded = Image.new("L", (w + pad * 2, h + pad * 2))
        # Center
        padded.paste(height_img, (pad, pad))
        # Edges
        padded.paste(height_img.crop((w - pad, 0, w, h)), (0, pad))
        padded.paste(height_img.crop((0, 0, pad, h)), (w + pad, pad))
        padded.paste(height_img.crop((0, h - pad, w, h)), (pad, 0))
        padded.paste(height_img.crop((0, 0, w, pad)), (pad, h + pad))
        # Corners
        padded.paste(height_img.crop((w - pad, h - pad, w, h)), (0, 0))
        padded.paste(height_img.crop((0, h - pad, pad, h)), (w + pad, 0))
        padded.paste(height_img.crop((w - pad, 0, w, h)), (0, h + pad))
        padded.paste(height_img.crop((0, 0, pad, pad)), (w + pad, h + pad))
        src = padded
    else:
        src = height_img

    # Split positive/negative Sobel filters so unsigned 'L' doesn't clip negatives
    k_xp = ImageFilter.Kernel((3, 3), (0, 0, 1, 0, 0, 2, 0, 0, 1), scale=4, offset=0)
    k_xn = ImageFilter.Kernel((3, 3), (1, 0, 0, 2, 0, 0, 1, 0, 0), scale=4, offset=0)
    k_yp = ImageFilter.Kernel((3, 3), (0, 0, 0, 0, 0, 0, 1, 2, 1), scale=4, offset=0)
    k_yn = ImageFilter.Kernel((3, 3), (1, 2, 1, 0, 0, 0, 0, 0, 0), scale=4, offset=0)

    gx_p = src.filter(k_xp).getdata()
    gx_n = src.filter(k_xn).getdata()
    gy_p = src.filter(k_yp).getdata()
    gy_n = src.filter(k_yn).getdata()

    if wrap:
        sw = w + 4
        rgb_out: list[tuple[int, int, int]] = []
        s = strength / 255.0
        for y in range(2, 2 + h):
            row_off = y * sw
            for x in range(2, 2 + w):
                idx = row_off + x
                dx = (gx_n[idx] - gx_p[idx]) * s
                dy = (gy_p[idx] - gy_n[idx]) * s
                nz = 1.0
                inv_len = 1.0 / math.sqrt(dx * dx + dy * dy + nz * nz)
                nx = dx * inv_len
                ny = dy * inv_len
                nzz = nz * inv_len
                rgb_out.append((
                    int(clamp((nx * 0.5 + 0.5) * 255.0, 0, 255)),
                    int(clamp((ny * 0.5 + 0.5) * 255.0, 0, 255)),
                    int(clamp((nzz * 0.5 + 0.5) * 255.0, 0, 255)),
                ))
    else:
        rgb_out = []
        s = strength / 255.0
        for a, b, c, d in zip(gx_n, gx_p, gy_p, gy_n):
            dx = (a - b) * s
            dy = (c - d) * s
            inv_len = 1.0 / math.sqrt(dx * dx + dy * dy + 1.0)
            rgb_out.append((
                int(clamp((dx * inv_len * 0.5 + 0.5) * 255.0, 0, 255)),
                int(clamp((dy * inv_len * 0.5 + 0.5) * 255.0, 0, 255)),
                int(clamp((inv_len * 0.5 + 0.5) * 255.0, 0, 255)),
            ))

    normal_img = Image.new("RGB", (w, h))
    normal_img.putdata(rgb_out)
    return normal_img


def save_webp(img: Image.Image, path: Path, quality: int = 88) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path, format="WEBP", quality=quality, method=6)


def bake_sky_harbor() -> None:
    print("Baking sky_harbor_day.webp...")
    src = Image.open(MASTER_SKY).convert("RGB")
    sky = src.resize((2048, 1024), Image.Resampling.LANCZOS)

    # Smooth periodic horizontal seam crossfade so 360° equirectangular wraps seamlessly
    w, h = sky.size
    blend_w = 160
    # Shift by half width, blend the middle vertical seam, or blend directly at left/right border
    px = list(sky.getdata())
    out = list(px)
    for y in range(h):
        row = y * w
        for dx in range(blend_w):
            # Cosine weight from left edge to blend_w
            t = 0.5 * (1.0 - math.cos(math.pi * (dx / float(blend_w))))
            l_idx = row + dx
            r_idx = row + (w - blend_w + dx)
            # Sample opposite side reflected across boundary for zero jump at x=0 / x=w-1
            opp_for_l = row + (w - 1 - dx)
            opp_for_r = row + (blend_w - 1 - dx)
            rl, gl, bl = px[l_idx]
            rol, gol, bol = px[opp_for_l]
            w_edge = 0.5 * (1.0 - t)
            out[l_idx] = (
                int(rl * (1.0 - w_edge) + rol * w_edge),
                int(gl * (1.0 - w_edge) + gol * w_edge),
                int(bl * (1.0 - w_edge) + bol * w_edge),
            )
            rr, gr, br = px[r_idx]
            ror, gor, bor = px[opp_for_r]
            t_r = 0.5 * (1.0 - math.cos(math.pi * ((blend_w - 1 - dx) / float(blend_w))))
            w_r = 0.5 * (1.0 - t_r)
            out[r_idx] = (
                int(rr * (1.0 - w_r) + ror * w_r),
                int(gr * (1.0 - w_r) + gor * w_r),
                int(br * (1.0 - w_r) + bor * w_r),
            )
    sky.putdata(out)
    sky = ImageEnhance.Color(sky).enhance(1.08)
    save_webp(sky, OUT_DIR / "sky_harbor_day.webp", quality=90)


def make_recolor_lut(target_h: float, sat_scale: float, val_scale: float) -> ImageFilter.Color3DLUT:
    def transform(r: float, g: float, b: float) -> tuple[float, float, float]:
        h, s, v = colorsys.rgb_to_hsv(r, g, b)
        # Distance to pure crimson red (h near 0.0 / 1.0)
        hue_dist = min(abs(h - 0.0), abs(h - 1.0))
        # Preserve yellowish placard (~0.12), brownish rust (~0.075 lower saturation), white text
        hue_mask = 1.0 - smoothstep(0.036, 0.078, hue_dist)
        sat_mask = smoothstep(0.24, 0.44, s)
        redness_mask = smoothstep(0.06, 0.22, r - max(g, b))
        w = hue_mask * sat_mask * redness_mask
        if w <= 0.001:
            return (r, g, b)
        ns = clamp(s * sat_scale, 0.0, 1.0)
        nv = clamp(v * val_scale, 0.0, 1.0)
        nr, ng, nb = colorsys.hsv_to_rgb(target_h, ns, nv)
        return (
            r * (1.0 - w) + nr * w,
            g * (1.0 - w) + ng * w,
            b * (1.0 - w) + nb * w,
        )

    return ImageFilter.Color3DLUT.generate(33, transform)


def bake_containers() -> None:
    print("Baking containers (red, blue, green, ochre)...")
    src_red = Image.open(MASTER_CONTAINER_RED).convert("RGB")
    red_img = src_red.resize((1024, 512), Image.Resampling.LANCZOS)

    # Derive corrugated height, normal & calibrated roughness from red master luminance
    gray = ImageOps.grayscale(red_img)
    # Mix horizontal contrast heavily to extract vertical corrugated ribs + bolts + seams
    fine_norm = height_to_normal(gray, strength=3.4, wrap=False)

    # Roughness: dark rust/dirt -> rougher (~215), medium painted steel -> (~148), bare scratch/edge -> (~92)
    gray_data = gray.getdata()
    red_data = red_img.getdata()
    rough_vals: list[int] = []
    for g, (r, gr, b) in zip(gray_data, red_data):
        # Rust detection (warm brownish low-value spots)
        is_rust = 1.0 if (r > gr + 18 and b < gr - 8 and g < 110) else 0.0
        # Bare bright scratch
        is_scratch = 1.0 if (g > 180 and abs(r - b) < 25) else 0.0
        base_r = 152.0 - (g - 110.0) * 0.28 + is_rust * 55.0 - is_scratch * 42.0
        rough_vals.append(int(clamp(base_r, 80.0, 232.0)))
    rough_img = Image.new("L", red_img.size)
    rough_img.putdata(rough_vals)

    variants = {
        "container_red": red_img,
        "container_blue": red_img.filter(make_recolor_lut(0.585, 0.90, 0.86)),
        "container_green": red_img.filter(make_recolor_lut(0.395, 0.72, 0.78)),
        "container_ochre": red_img.filter(make_recolor_lut(0.102, 0.82, 1.04)),
    }

    for name, img in variants.items():
        save_webp(img, OUT_DIR / f"{name}.webp", quality=88)
        save_webp(fine_norm, OUT_DIR / f"{name}_normal.webp", quality=86)
        save_webp(rough_img, OUT_DIR / f"{name}_rough.webp", quality=86)

    print("Baking container_doors...")
    src_doors = Image.open(MASTER_CONTAINER_DOORS).convert("RGB")
    doors_img = src_doors.resize((512, 512), Image.Resampling.LANCZOS)
    doors_gray = ImageOps.grayscale(doors_img)
    doors_norm = height_to_normal(doors_gray, strength=3.0, wrap=False)

    door_rough_vals: list[int] = []
    for g, (r, gr, b) in zip(doors_gray.getdata(), doors_img.getdata()):
        # Black rubber gasket is dark & matte; galvanized rods are brighter neutral metallic
        if g < 48:
            rv = 218  # Black rubber gasket
        elif g > 158 and abs(r - b) < 16:
            rv = 92   # Galvanized rod / hardware
        else:
            rv = int(clamp(155.0 - (g - 125.0) * 0.3, 105.0, 195.0))
        door_rough_vals.append(rv)
    doors_rough = Image.new("L", doors_img.size)
    doors_rough.putdata(door_rough_vals)

    save_webp(doors_img, OUT_DIR / "container_doors.webp", quality=88)
    save_webp(doors_norm, OUT_DIR / "container_doors_normal.webp", quality=86)
    save_webp(doors_rough, OUT_DIR / "container_doors_rough.webp", quality=86)


def bake_ship_deck() -> None:
    print("Baking ship_deck.webp (1024x1024 welded naval steel plates)...")
    w, h = 1024, 1024
    macro_noise = make_tileable_noise(w, h, seed=101, octaves=[(8, 8, 1.0), (16, 16, 0.55), (32, 32, 0.25)])
    micro_noise = make_tileable_noise(w, h, seed=202, octaves=[(64, 64, 0.8), (128, 128, 0.5), (256, 256, 0.35)])
    grime_noise = make_tileable_noise(w, h, seed=303, octaves=[(6, 6, 1.0), (12, 12, 0.6)])

    # Build welded plate layout (4x4 plates per 1024x1024 = 256px each -> 1m when tiled 4m)
    plate_var = Image.new("L", (w, h), 128)
    seam_mask = Image.new("L", (w, h), 255)
    draw_pv = ImageDraw.Draw(plate_var)
    draw_sm = ImageDraw.Draw(seam_mask)
    rng = random.Random(42)

    plate_sz = 256
    for row in range(4):
        offset_x = (plate_sz // 2) if (row % 2 == 1) else 0
        y0 = row * plate_sz
        y1 = y0 + plate_sz
        for col in range(-1, 5):
            x0 = col * plate_sz + offset_x
            x1 = x0 + plate_sz
            tone = rng.randint(116, 140)
            draw_pv.rectangle([x0, y0, x1, y1], fill=tone)
            # Welded seam groove (dark inner line + slight bevel bright edge)
            draw_sm.rectangle([x0, y0, x1 - 1, y1 - 1], outline=88, width=3)
            draw_sm.rectangle([x0 + 2, y0 + 2, x1 - 3, y1 - 3], outline=190, width=1)
            # Tie-down padeye / circular deck D-ring socket near plate corners
            for rx, ry in [(x0 + 36, y0 + 36), (x1 - 36, y1 - 36)]:
                if -20 <= rx <= w + 20 and -20 <= ry <= h + 20:
                    draw_sm.ellipse([rx - 10, ry - 10, rx + 10, ry + 10], fill=96, outline=195, width=2)
                    draw_sm.ellipse([rx - 4, ry - 4, rx + 4, ry + 4], fill=55)

    # Anti-skid micro diamond / grit texture
    grit = make_tileable_noise(w, h, seed=777, octaves=[(256, 256, 1.0), (512, 512, 0.7)])

    mac_d = macro_noise.getdata()
    mic_d = micro_noise.getdata()
    grm_d = grime_noise.getdata()
    pv_d = plate_var.getdata()
    sm_d = seam_mask.getdata()
    grit_d = grit.getdata()

    albedo_px: list[tuple[int, int, int]] = []
    height_px: list[int] = []
    rough_px: list[int] = []

    for mac, mic, grm, pv, sm, grt in zip(mac_d, mic_d, grm_d, pv_d, sm_d, grit_d):
        # Slate blue-grey painted steel base
        n_mod = (mac - 128) * 0.14 + (mic - 128) * 0.10 + (pv - 128) * 0.45
        seam_f = sm / 255.0
        # Oil/dirt mottle
        oil = smoothstep(145.0, 215.0, grm)
        r = (66.0 + n_mod) * (0.45 + 0.55 * seam_f) - oil * 14.0
        g = (74.0 + n_mod) * (0.45 + 0.55 * seam_f) - oil * 15.0
        b = (83.0 + n_mod) * (0.45 + 0.55 * seam_f) - oil * 16.0
        # Rust hint right in welded seams
        if sm < 110:
            r += 16.0
            g += 7.0

        albedo_px.append((int(clamp(r, 15, 220)), int(clamp(g, 15, 225)), int(clamp(b, 18, 235))))
        h_val = 115.0 * seam_f + (grt - 128) * 0.24 + (mic - 128) * 0.14
        height_px.append(int(clamp(h_val, 0, 255)))
        # Roughness: worn lighter spots are smoother (~125), oil/seams varied (~95 oil sheen to 205 seam)
        r_val = 158.0 - (mac - 128) * 0.32 - oil * 48.0 + (1.0 - seam_f) * 58.0
        rough_px.append(int(clamp(r_val, 72, 235)))

    albedo = Image.new("RGB", (w, h))
    albedo.putdata(albedo_px)
    h_img = Image.new("L", (w, h))
    h_img.putdata(height_px)
    r_img = Image.new("L", (w, h))
    r_img.putdata(rough_px)

    normal = height_to_normal(h_img, strength=2.4, wrap=True)
    save_webp(albedo, OUT_DIR / "ship_deck.webp", quality=88)
    save_webp(normal, OUT_DIR / "ship_deck_normal.webp", quality=86)
    save_webp(r_img, OUT_DIR / "ship_deck_rough.webp", quality=86)


def bake_wood_crate() -> None:
    print("Baking wood_crate.webp (512x512 X-braced pine cargo crate)...")
    w, h = 512, 512
    # Horizontal wood grain stretched 8x along X
    grain_h = make_tileable_noise(w, h, seed=501, octaves=[(16, 48, 1.0), (32, 96, 0.7), (64, 192, 0.4)], stretch_x=0.25)
    # Vertical wood grain for vertical frame sides
    grain_v = grain_h.rotate(90)
    # Diagonal wood grain for X brace
    grain_d = grain_h.rotate(45, resample=Image.Resampling.BILINEAR)

    albedo = Image.new("RGB", (w, h), (168, 126, 78))
    height = Image.new("L", (w, h), 118)
    rough = Image.new("L", (w, h), 192)
    draw_a = ImageDraw.Draw(albedo)
    draw_h = ImageDraw.Draw(height)
    draw_r = ImageDraw.Draw(rough)

    # Mask layer to remember metal hardware pixels
    metal_mask = Image.new("L", (w, h), 0)
    draw_m = ImageDraw.Draw(metal_mask)

    rng = random.Random(808)
    gh_d = grain_h.getdata()
    gv_d = grain_v.getdata()
    gd_d = grain_d.getdata()

    # 1. Horizontal recessed planks (6 planks)
    plank_h = h // 6
    a_px = list(albedo.getdata())
    h_px = list(height.getdata())
    for py in range(h):
        plank_idx = py // plank_h
        y_in = py % plank_h
        tone_shift = ((plank_idx * 37) % 24) - 12
        is_seam = y_in < 3 or y_in > plank_h - 3
        row = py * w
        for px in range(w):
            g = gh_d[row + px]
            ring = math.sin((g / 255.0) * math.pi * 6.0 + py * 0.25) * 10.0
            base_r = 166 + tone_shift + (g - 128) * 0.25 + ring
            base_g = 123 + tone_shift * 0.8 + (g - 128) * 0.20 + ring * 0.78
            base_b = 76 + tone_shift * 0.55 + (g - 128) * 0.14 + ring * 0.52
            if is_seam:
                a_px[row + px] = (52, 36, 22)
                h_px[row + px] = 45
            else:
                a_px[row + px] = (int(clamp(base_r, 30, 235)), int(clamp(base_g, 24, 210)), int(clamp(base_b, 15, 175)))
                h_px[row + px] = int(clamp(122 + (g - 128) * 0.12 + ring * 0.6, 50, 170))
    albedo.putdata(a_px)
    height.putdata(h_px)

    # 2. Diagonal raised cross brace (from top-left inner frame to bottom-right inner frame)
    frame_w = 46
    brace_w = 44
    diag_mask = Image.new("L", (w, h), 0)
    ddm = ImageDraw.Draw(diag_mask)
    ddm.line([(frame_w - 8, frame_w - 8), (w - frame_w + 8, h - frame_w + 8)], fill=255, width=brace_w)
    # Shadow underneath brace
    draw_a.line([(frame_w - 4, frame_w + 2), (w - frame_w + 12, h - frame_w + 12)], fill=(65, 44, 26), width=brace_w + 8)
    a_px = list(albedo.getdata())
    h_px = list(height.getdata())
    dm_d = diag_mask.getdata()
    for i, m in enumerate(dm_d):
        if m > 128:
            g = gd_d[i]
            ring = math.sin((g / 255.0) * math.pi * 5.0) * 9.0
            a_px[i] = (
                int(clamp(178 + (g - 128) * 0.24 + ring, 40, 240)),
                int(clamp(134 + (g - 128) * 0.19 + ring * 0.78, 30, 215)),
                int(clamp(84 + (g - 128) * 0.13 + ring * 0.55, 20, 180)),
            )
            h_px[i] = int(clamp(182 + (g - 128) * 0.10, 140, 225))
    albedo.putdata(a_px)
    height.putdata(h_px)

    # 3. Raised outer timber frame
    frame_mask = Image.new("L", (w, h), 0)
    dfm = ImageDraw.Draw(frame_mask)
    dfm.rectangle([0, 0, w - 1, frame_w], fill=255)
    dfm.rectangle([0, h - frame_w, w - 1, h - 1], fill=255)
    dfm.rectangle([0, frame_w, frame_w, h - frame_w], fill=190)  # vertical grain
    dfm.rectangle([w - frame_w, frame_w, w - 1, h - frame_w], fill=190)

    a_px = list(albedo.getdata())
    h_px = list(height.getdata())
    fm_d = frame_mask.getdata()
    for i, fm in enumerate(fm_d):
        if fm > 0:
            g = gh_d[i] if fm == 255 else gv_d[i]
            ring = math.sin((g / 255.0) * math.pi * 5.5) * 10.0
            a_px[i] = (
                int(clamp(184 + (g - 128) * 0.24 + ring, 45, 242)),
                int(clamp(139 + (g - 128) * 0.19 + ring * 0.78, 35, 220)),
                int(clamp(88 + (g - 128) * 0.13 + ring * 0.55, 22, 185)),
            )
            h_px[i] = int(clamp(206 + (g - 128) * 0.10, 175, 240))
    albedo.putdata(a_px)
    height.putdata(h_px)

    # Frame dark joints & shadow bevel
    draw_a.rectangle([frame_w, frame_w, w - frame_w - 1, h - frame_w - 1], outline=(55, 36, 20), width=4)
    draw_h.rectangle([frame_w, frame_w, w - frame_w - 1, h - frame_w - 1], outline=80, width=3)
    draw_a.line([(0, frame_w), (frame_w, frame_w)], fill=(65, 44, 26), width=2)
    draw_a.line([(w - frame_w, frame_w), (w, frame_w)], fill=(65, 44, 26), width=2)
    draw_a.line([(0, h - frame_w), (frame_w, h - frame_w)], fill=(65, 44, 26), width=2)
    draw_a.line([(w - frame_w, h - frame_w), (w, h - frame_w)], fill=(65, 44, 26), width=2)

    # 4. Black cargo stencils (faded) before metal corners
    font_big = ImageFont.load_default(size=24)
    font_sm = ImageFont.load_default(size=15)
    draw_a.text((70, 96), "CARGO // NATO", fill=(36, 32, 28), font=font_big)
    draw_a.text((70, 128), "7.62x39mm  LOT-42", fill=(45, 40, 35), font=font_sm)
    draw_a.text((285, 378), "WT: 240 KG", fill=(40, 35, 30), font=font_sm)
    # Stencil up arrows at top-right plank
    for ax in (385, 412):
        draw_a.polygon([(ax, 84), (ax - 9, 102), (ax + 9, 102)], fill=(38, 34, 30))
        draw_a.rectangle([ax - 3, 102, ax + 3, 122], fill=(38, 34, 30))

    # 5. Wrought-iron L brackets + rivets at all 4 corners
    corners = [
        (0, 0, 1, 1),
        (w - 1, 0, -1, 1),
        (0, h - 1, 1, -1),
        (w - 1, h - 1, -1, -1),
    ]
    for cx, cy, sx, sy in corners:
        bx1, bx2 = sorted([cx, cx + sx * 92])
        by1, by2 = sorted([cy, cy + sy * 34])
        draw_a.rectangle([bx1, by1, bx2, by2], fill=(44, 48, 52), outline=(25, 27, 30))
        draw_h.rectangle([bx1, by1, bx2, by2], fill=222)
        draw_m.rectangle([bx1, by1, bx2, by2], fill=255)

        vx1, vx2 = sorted([cx, cx + sx * 34])
        vy1, vy2 = sorted([cy, cy + sy * 92])
        draw_a.rectangle([vx1, vy1, vx2, vy2], fill=(44, 48, 52), outline=(25, 27, 30))
        draw_h.rectangle([vx1, vy1, vx2, vy2], fill=222)
        draw_m.rectangle([vx1, vy1, vx2, vy2], fill=255)

        # Rivet heads
        for rx, ry in [(cx + sx * 17, cy + sy * 17), (cx + sx * 68, cy + sy * 17), (cx + sx * 17, cy + sy * 68)]:
            draw_a.ellipse([rx - 5, ry - 5, rx + 5, ry + 5], fill=(82, 88, 94), outline=(22, 24, 26))
            draw_h.ellipse([rx - 5, ry - 5, rx + 5, ry + 5], fill=248)

    # Fine crate plank nails along frame
    for x in range(84, w - 80, 74):
        for y in (23, h - 23):
            draw_a.ellipse([x - 3, y - 3, x + 3, y + 3], fill=(45, 42, 40))
            draw_h.ellipse([x - 3, y - 3, x + 3, y + 3], fill=232)
            draw_m.ellipse([x - 3, y - 3, x + 3, y + 3], fill=200)

    # Set roughness: metal brackets ~98, timber ~192 + wood grain variation
    r_px = []
    for m, g in zip(metal_mask.getdata(), grain_h.getdata()):
        if m > 128:
            r_px.append(98)
        else:
            r_px.append(int(clamp(192 - (g - 128) * 0.22, 155, 232)))
    rough.putdata(r_px)

    normal = height_to_normal(height, strength=3.1, wrap=False)
    save_webp(albedo, OUT_DIR / "wood_crate.webp", quality=88)
    save_webp(normal, OUT_DIR / "wood_crate_normal.webp", quality=86)
    save_webp(rough, OUT_DIR / "wood_crate_rough.webp", quality=86)


def bake_weapon_and_concrete_sets() -> None:
    print("Baking weapon_gunmetal, weapon_walnut, glove_tactical, concrete_wall...")
    w, h = 512, 512

    # 1. weapon_gunmetal: brushed CNC parkerized metal
    brushed = make_tileable_noise(w, h, seed=901, octaves=[(12, 128, 1.0), (24, 256, 0.65), (64, 512, 0.35)], stretch_x=0.25)
    mottle = make_tileable_noise(w, h, seed=902, octaves=[(8, 8, 1.0), (16, 16, 0.5)])
    a_px, h_px, r_px = [], [], []
    for b, m in zip(brushed.getdata(), mottle.getdata()):
        v = 40.0 + (b - 128) * 0.14 + (m - 128) * 0.10
        a_px.append((int(clamp(v, 18, 95)), int(clamp(v + 3, 20, 100)), int(clamp(v + 7, 22, 108))))
        h_px.append(int(clamp(128 + (b - 128) * 0.35, 30, 225)))
        r_px.append(int(clamp(92 - (b - 128) * 0.18 + (m - 128) * 0.16, 58, 132)))
    img_a = Image.new("RGB", (w, h)); img_a.putdata(a_px)
    img_h = Image.new("L", (w, h)); img_h.putdata(h_px)
    img_r = Image.new("L", (w, h)); img_r.putdata(r_px)
    save_webp(img_a, OUT_DIR / "weapon_gunmetal.webp", quality=88)
    save_webp(height_to_normal(img_h, strength=1.6, wrap=True), OUT_DIR / "weapon_gunmetal_normal.webp", quality=86)
    save_webp(img_r, OUT_DIR / "weapon_gunmetal_rough.webp", quality=86)

    # 2. weapon_walnut: warm laminated AK-47 walnut stock/handguard
    wood_n = make_tileable_noise(w, h, seed=911, octaves=[(8, 64, 1.0), (16, 128, 0.65), (32, 256, 0.4)], stretch_x=0.3)
    a_px, h_px, r_px = [], [], []
    for i, g in enumerate(wood_n.getdata()):
        y = i // w
        ring = math.sin((g / 255.0) * math.pi * 8.0 + y * 0.18)
        cr = 122.0 + ring * 26.0 + (g - 128) * 0.16
        cg = 64.0 + ring * 16.0 + (g - 128) * 0.10
        cb = 28.0 + ring * 8.0 + (g - 128) * 0.06
        a_px.append((int(clamp(cr, 35, 195)), int(clamp(cg, 18, 120)), int(clamp(cb, 8, 65))))
        h_px.append(int(clamp(128 + ring * 24.0 + (g - 128) * 0.15, 30, 230)))
        r_px.append(int(clamp(96 - ring * 14.0, 68, 135)))  # Semi-gloss oil lacquer
    img_a.putdata(a_px); img_h.putdata(h_px); img_r.putdata(r_px)
    save_webp(img_a, OUT_DIR / "weapon_walnut.webp", quality=88)
    save_webp(height_to_normal(img_h, strength=2.0, wrap=True), OUT_DIR / "weapon_walnut_normal.webp", quality=86)
    save_webp(img_r, OUT_DIR / "weapon_walnut_rough.webp", quality=86)

    # 3. glove_tactical: diamond/cordura carbon weave + dark tactical slate leather
    weave_n = make_tileable_noise(w, h, seed=921, octaves=[(16, 16, 1.0), (64, 64, 0.6)])
    a_px, h_px, r_px = [], [], []
    for idx, n in enumerate(weave_n.getdata()):
        x = idx % w
        y = idx // w
        # Micro cordura twill / hex basket weave every 8 px
        wx = math.sin(x * math.pi * 0.25)
        wy = math.sin(y * math.pi * 0.25)
        wpat = 0.5 * (wx * wy + math.cos((x + y) * math.pi * 0.125))
        base = 46.0 + wpat * 7.0 + (n - 128) * 0.08
        a_px.append((int(clamp(base, 20, 88)), int(clamp(base + 2, 22, 92)), int(clamp(base + 4, 24, 96))))
        h_px.append(int(clamp(128 + wpat * 58.0 + (n - 128) * 0.12, 10, 245)))
        r_px.append(int(clamp(165 - wpat * 22.0, 118, 215)))
    img_a.putdata(a_px); img_h.putdata(h_px); img_r.putdata(r_px)
    save_webp(img_a, OUT_DIR / "glove_tactical.webp", quality=88)
    save_webp(height_to_normal(img_h, strength=2.4, wrap=True), OUT_DIR / "glove_tactical_normal.webp", quality=86)
    save_webp(img_r, OUT_DIR / "glove_tactical_rough.webp", quality=86)

    # 4. concrete_wall: architectural concrete / harbor bulkhead panels
    mac_c = make_tileable_noise(w, h, seed=931, octaves=[(6, 6, 1.0), (12, 12, 0.65), (24, 24, 0.35)])
    mic_c = make_tileable_noise(w, h, seed=932, octaves=[(64, 64, 0.8), (128, 128, 0.6), (256, 256, 0.35)])
    a_px, h_px, r_px = [], [], []
    for idx, (ma, mi) in enumerate(zip(mac_c.getdata(), mic_c.getdata())):
        x = idx % w
        y = idx // w
        seam = (x % 256 < 2) or (y % 256 < 2)
        v = 162.0 + (ma - 128) * 0.22 + (mi - 128) * 0.14
        if seam:
            v -= 36.0
        a_px.append((int(clamp(v, 50, 230)), int(clamp(v + 1, 50, 232)), int(clamp(v + 3, 52, 235))))
        hv = 135.0 + (mi - 128) * 0.22 - (65.0 if seam else 0.0)
        h_px.append(int(clamp(hv, 10, 240)))
        r_px.append(int(clamp(206 - (ma - 128) * 0.20, 160, 242)))
    img_a.putdata(a_px); img_h.putdata(h_px); img_r.putdata(r_px)
    save_webp(img_a, OUT_DIR / "concrete_wall.webp", quality=88)
    save_webp(height_to_normal(img_h, strength=2.0, wrap=True), OUT_DIR / "concrete_wall_normal.webp", quality=86)
    save_webp(img_r, OUT_DIR / "concrete_wall_rough.webp", quality=86)


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    bake_sky_harbor()
    bake_containers()
    bake_ship_deck()
    bake_wood_crate()
    bake_weapon_and_concrete_sets()
    files = sorted(OUT_DIR.glob("*.webp"))
    total_kb = sum(f.stat().st_size for f in files) / 1024.0
    print(f"Done! Baked {len(files)} WebP textures totaling {total_kb:.1f} KB in {OUT_DIR}")


if __name__ == "__main__":
    main()
