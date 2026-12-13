"""Extract pixel-aligned Live2D RGBA PNG layers from base.png and Nano Banana raw edits."""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import (
    binary_dilation,
    binary_fill_holes,
    distance_transform_edt,
    gaussian_filter,
    label,
)

W, H = 768, 1024
PROJECT_DIR = Path(__file__).resolve().parent.parent
ASSETS_DIR = PROJECT_DIR / "assets"
RAW_DIR = ASSETS_DIR / "raw"
LAYERS_DIR = ASSETS_DIR / "layers"
SCRATCH_DIR = Path(
    r"C:\Users\thana\.gemini\antigravity\brain\62bbdee7-a69f-4fb8-b1b2-de09759ef44b\scratch"
)


def load_resized_rgb(path: Path) -> np.ndarray:
    im = Image.open(path).convert("RGB").resize((W, H), Image.LANCZOS)
    return np.array(im, dtype=np.float32)


def load_resized_rgba(path: Path) -> np.ndarray:
    im = Image.open(path).convert("RGBA").resize((W, H), Image.LANCZOS)
    return np.array(im, dtype=np.float32)


def register_shift(
    src: np.ndarray,
    ref: np.ndarray,
    roi: tuple[int, int, int, int],
    valid_mask: np.ndarray | None = None,
    max_shift: int = 3,
) -> tuple[np.ndarray, int, int, float]:
    """Find best integer (dx, dy) translation within ROI and shift src to align with ref."""
    x0, y0, x1, y1 = roi
    best_mae = 1e9
    best_dx, best_dy = 0, 0
    for dy in range(-max_shift, max_shift + 1):
        for dx in range(-max_shift, max_shift + 1):
            patch_s = src[y0 - dy : y1 - dy, x0 - dx : x1 - dx]
            patch_r = ref[y0:y1, x0:x1]
            if valid_mask is not None:
                m = valid_mask[y0:y1, x0:x1]
                if m.sum() < 500:
                    continue
                mae = float(np.abs(patch_s[m] - patch_r[m]).mean())
            else:
                mae = float(np.abs(patch_s - patch_r).mean())
            if mae < best_mae:
                best_mae = mae
                best_dx, best_dy = dx, dy

    shifted = np.zeros_like(src)
    sx0 = max(0, -best_dx)
    sx1 = min(W, W - best_dx)
    sy0 = max(0, -best_dy)
    sy1 = min(H, H - best_dy)
    dx0 = max(0, best_dx)
    dx1 = min(W, W + best_dx)
    dy0 = max(0, best_dy)
    dy1 = min(H, H + best_dy)
    shifted[dy0:dy1, dx0:dx1] = src[sy0:sy1, sx0:sx1]
    return shifted, best_dx, best_dy, best_mae


def chroma_key_rgba(rgb: np.ndarray, green_thresh: float = 26.0, ramp: float = 95.0) -> np.ndarray:
    """Convert #00FF00 chroma-keyed RGB image to RGBA with green-spill suppression."""
    r, g, b = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
    max_rb = np.maximum(r, b)
    excess_g = g - max_rb

    bg_seed = excess_g > 42.0
    lbl, _ = label(bg_seed)
    border_labels = (
        set(np.unique(lbl[0, :]))
        | set(np.unique(lbl[-1, :]))
        | set(np.unique(lbl[:, 0]))
        | set(np.unique(lbl[:, -1]))
    )
    border_labels.discard(0)
    bg_region = np.isin(lbl, list(border_labels)) | (excess_g > 88.0)
    fringe_zone = binary_dilation(bg_region, iterations=4)

    alpha = np.ones((H, W), dtype=np.float32)
    alpha[bg_region] = 0.0
    in_fringe = fringe_zone & (excess_g > green_thresh)
    fringe_alpha = np.clip(1.0 - (excess_g - green_thresh) / ramp, 0.0, 1.0)
    alpha[in_fringe] = np.minimum(alpha[in_fringe], fringe_alpha[in_fringe])

    solid = alpha > 0.25
    s_lbl, n_comp = label(solid)
    if n_comp > 1:
        counts = np.bincount(s_lbl.ravel())
        keep = counts >= 25
        keep[0] = False
        keep_mask = binary_dilation(keep[s_lbl], iterations=2)
        alpha[~keep_mask] = 0.0

    out_rgb = rgb.copy()
    spill = (alpha < 0.99) | (excess_g > 10.0)
    out_rgb[:, :, 1] = np.where(spill, np.minimum(g, max_rb), g)
    fringe_boost = (alpha > 0.05) & (alpha < 0.95) & (excess_g > 15.0)
    denom = np.maximum(alpha, 0.30)
    for c in range(3):
        out_rgb[:, :, c] = np.where(
            fringe_boost, np.clip(out_rgb[:, :, c] / denom, 0.0, 255.0), out_rgb[:, :, c]
        )

    out_rgb[alpha <= 0.01] = 0.0
    return np.dstack([out_rgb, np.clip(alpha * 255.0, 0.0, 255.0)])


def save_rgba(arr: np.ndarray, path: Path) -> None:
    arr_u8 = np.clip(np.round(arr), 0, 255).astype(np.uint8)
    # Zero RGB on fully transparent pixels so PNG compresses cleanly
    arr_u8[arr_u8[:, :, 3] == 0, :3] = 0
    Image.fromarray(arr_u8, "RGBA").save(path, optimize=True, compress_level=9)


def smooth_ellipse_mask(cx: float, cy: float, rx: float, ry: float, feather: float = 6.0) -> np.ndarray:
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    dist = np.sqrt(((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2)
    inner = max(0.2, 1.0 - feather / max(rx, ry))
    return np.clip((1.0 - dist) / (1.0 - inner), 0.0, 1.0)


def match_perimeter_color(patch_rgb: np.ndarray, ref_rgb: np.ndarray, mask: np.ndarray) -> np.ndarray:
    """Shift patch RGB subtly toward ref RGB using a perimeter ring where both should agree."""
    ring = binary_dilation(mask > 0.15, iterations=5) & (mask < 0.6) & (mask > 0.05)
    if ring.sum() < 40:
        return patch_rgb
    diff = (ref_rgb[ring] - patch_rgb[ring]).mean(axis=0)
    diff = np.clip(diff, -14.0, 14.0)
    return np.clip(patch_rgb + diff[None, None, :], 0.0, 255.0)


def inpaint_from_surround(rgb: np.ndarray, hole_mask: np.ndarray, valid_mask: np.ndarray) -> np.ndarray:
    """Fill small hole_mask pixels using nearest valid surrounding pixels + gentle blur."""
    out = rgb.copy()
    valid = valid_mask & (~hole_mask)
    if valid.sum() == 0 or hole_mask.sum() == 0:
        return out
    _, indices = distance_transform_edt(~valid, return_indices=True)
    filled = rgb[indices[0], indices[1]]
    blurred = np.stack([gaussian_filter(filled[:, :, c], sigma=1.4) for c in range(3)], axis=2)
    soft_hole = gaussian_filter(hole_mask.astype(np.float32), sigma=1.0)
    return out * (1.0 - soft_hole[:, :, None]) + blurred * soft_hole[:, :, None]


def main() -> None:
    LAYERS_DIR.mkdir(parents=True, exist_ok=True)
    SCRATCH_DIR.mkdir(parents=True, exist_ok=True)

    base = load_resized_rgba(ASSETS_DIR / "base.png")
    b_rgb = base[:, :, :3]
    b_a = base[:, :, 3] / 255.0
    b_white = b_rgb * b_a[:, :, None] + 255.0 * (1.0 - b_a[:, :, None])
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)

    # Load and register raw edits
    raw_ec, dx, dy, mae = register_shift(load_resized_rgb(RAW_DIR / "raw_eyes_closed.png"), b_white, (150, 420, 620, 900))
    print(f"raw_eyes_closed: shift=({dx},{dy}) MAE={mae:.2f}")

    raw_eh, dx, dy, mae = register_shift(load_resized_rgb(RAW_DIR / "raw_eyes_happy.png"), b_white, (150, 420, 620, 900))
    print(f"raw_eyes_happy: shift=({dx},{dy}) MAE={mae:.2f}")

    raw_esl_rgba = load_resized_rgba(RAW_DIR / "raw_eyes_sleepy.png")
    raw_esl_white = raw_esl_rgba[:, :, :3] * (raw_esl_rgba[:, :, 3:4] / 255.0) + 255.0 * (1.0 - raw_esl_rgba[:, :, 3:4] / 255.0)
    raw_esl, dx, dy, mae = register_shift(raw_esl_white, b_white, (150, 420, 620, 900))
    print(f"raw_eyes_sleepy: shift=({dx},{dy}) MAE={mae:.2f}")

    raw_scl_rgba = load_resized_rgba(RAW_DIR / "raw_eyes_sclera.png")
    raw_scl_white = raw_scl_rgba[:, :, :3] * (raw_scl_rgba[:, :, 3:4] / 255.0) + 255.0 * (1.0 - raw_scl_rgba[:, :, 3:4] / 255.0)
    raw_scl, dx, dy, mae = register_shift(raw_scl_white, b_white, (150, 420, 620, 900))
    print(f"raw_eyes_sclera: shift=({dx},{dy}) MAE={mae:.2f}")

    raw_mo, dx, dy, mae = register_shift(load_resized_rgb(RAW_DIR / "raw_mouth_open.png"), b_white, (150, 420, 620, 900))
    print(f"raw_mouth_open: shift=({dx},{dy}) MAE={mae:.2f}")

    bo_raw = load_resized_rgb(RAW_DIR / "raw_body_only.png")
    bo_gmask = (bo_raw[:, :, 1] - np.maximum(bo_raw[:, :, 0], bo_raw[:, :, 2]) < 40) & (b_a > 0.8)
    raw_bo, dx, dy, mae = register_shift(bo_raw, b_white, (200, 460, 560, 950), valid_mask=bo_gmask)
    print(f"raw_body_only: shift=({dx},{dy}) MAE={mae:.2f}")

    bh_raw = load_resized_rgb(RAW_DIR / "raw_back_hair.png")
    bh_gmask = (
        (bh_raw[:, :, 1] - np.maximum(bh_raw[:, :, 0], bh_raw[:, :, 2]) < 35)
        & (bo_raw[:, :, 1] - np.maximum(bo_raw[:, :, 0], bo_raw[:, :, 2]) > 45)
        & (b_a > 0.8)
    )
    bh_gmask[:350, :] = False
    raw_bh, dx, dy, mae = register_shift(bh_raw, b_white, (60, 80, 700, 780), valid_mask=bh_gmask)
    print(f"raw_back_hair: shift=({dx},{dy}) MAE={mae:.2f}")

    hf_raw = load_resized_rgb(RAW_DIR / "raw_head_face.png")
    hf_gmask = (hf_raw[:, :, 1] - np.maximum(hf_raw[:, :, 0], hf_raw[:, :, 2]) < 40) & (b_a > 0.8)
    raw_hf, dx, dy, mae = register_shift(hf_raw, b_white, (270, 120, 490, 320), valid_mask=hf_gmask)
    print(f"raw_head_face: shift=({dx},{dy}) MAE={mae:.2f}")

    fh_raw = load_resized_rgb(RAW_DIR / "raw_front_hair.png")
    fh_gmask = (fh_raw[:, :, 1] - np.maximum(fh_raw[:, :, 0], fh_raw[:, :, 2]) < 40) & (b_a > 0.8)
    raw_fh, dx, dy, mae = register_shift(fh_raw, b_white, (235, 70, 495, 515), valid_mask=fh_gmask)
    print(f"raw_front_hair: shift=({dx},{dy}) MAE={mae:.2f}")

    # 1. Chroma-key extractions
    bo_rgba = chroma_key_rgba(raw_bo, green_thresh=26.0, ramp=95.0)
    bh_rgba = chroma_key_rgba(raw_bh, green_thresh=26.0, ramp=95.0)
    hf_rgba = chroma_key_rgba(raw_hf, green_thresh=26.0, ramp=95.0)
    fh_rgba = chroma_key_rgba(raw_fh, green_thresh=26.0, ramp=95.0)

    bo_alpha = bo_rgba[:, :, 3] / 255.0
    bh_alpha = bh_rgba[:, :, 3] / 255.0
    hf_alpha = hf_rgba[:, :, 3] / 255.0
    fh_alpha = fh_rgba[:, :, 3] / 255.0

    # 2. BODY.PNG
    diff_bo = np.abs(b_rgb - bo_rgba[:, :, :3]).mean(axis=2)
    use_base_on_body = (b_a > 0.85) & (bo_alpha > 0.85) & (diff_bo < 24.0) & (yy > 342)
    base_weight_body = gaussian_filter(use_base_on_body.astype(np.float32), sigma=1.6)
    body_rgb = b_rgb * base_weight_body[:, :, None] + bo_rgba[:, :, :3] * (1.0 - base_weight_body[:, :, None])
    body_alpha = bo_alpha.copy()
    outer_body = (bo_alpha > 0.05) & (diff_bo < 30.0) & (yy > 380)
    body_alpha = np.where(outer_body, np.maximum(body_alpha * 0.3, np.minimum(body_alpha, b_a)), body_alpha)
    neck_taper = np.clip((yy - 318.0) / 18.0, 0.0, 1.0)
    body_alpha = np.where(yy < 336, body_alpha * neck_taper, body_alpha)
    save_rgba(np.dstack([body_rgb, np.clip(body_alpha * 255.0, 0.0, 255.0)]), LAYERS_DIR / "body.png")

    # 3. Face/ears/neck skin silhouette mask (strictly excludes hanging bob hair!)
    is_bright_skin = (
        (b_a > 0.5)
        & (b_rgb[:, :, 0] > 202.0)
        & (b_rgb[:, :, 1] > 152.0)
        & (b_rgb[:, :, 2] > 130.0)
        & ((b_rgb[:, :, 0] - b_rgb[:, :, 2]) > 14.0)
    )
    skin_roi = (xx >= 292) & (xx <= 474) & (yy >= 188) & (yy <= 355)
    face_core = binary_fill_holes(is_bright_skin & skin_roi)
    # Include eye regions inside face core
    face_core |= ((xx >= 302) & (xx <= 442) & (yy >= 218) & (yy <= 276))
    face_core = binary_fill_holes(face_core)
    # Dilate 3px to preserve crisp jawline, cheek, and ear outlines
    face_neck_mask = binary_dilation(face_core, iterations=3) & (hf_alpha > 0.15)
    # Ensure strict horizontal bounds below y=260 so NO outer bob tails ever enter head_base
    face_neck_mask &= ~(((xx < 292) | (xx > 474)) & (yy > 235))

    # 4. BACK_HAIR.PNG: Continuous from very top crown (y=66) to tips (y=795), zero crown fade!
    outside_body_and_face = (bo_alpha < 0.05) & (~face_neck_mask)
    b_lum_bh = 0.299 * b_rgb[:, :, 0] + 0.587 * b_rgb[:, :, 1] + 0.114 * b_rgb[:, :, 2]
    in_outer_hair = (b_a > 0.05) & outside_body_and_face & (b_lum_bh < 185.0)
    hair_base_weight = gaussian_filter((in_outer_hair & (bh_alpha > 0.08)).astype(np.float32), sigma=1.6)
    bh_rgb = b_rgb * hair_base_weight[:, :, None] + bh_rgba[:, :, :3] * (1.0 - hair_base_weight[:, :, None])
    bh_out_alpha = bh_alpha.copy()
    outer_hair_edge = outside_body_and_face & (bh_alpha > 0.04)
    bh_out_alpha = np.where(outer_hair_edge, np.minimum(b_a, np.maximum(bh_alpha, b_a * 0.96)), bh_out_alpha)
    save_rgba(np.dstack([bh_rgb, np.clip(bh_out_alpha * 255.0, 0.0, 255.0)]), LAYERS_DIR / "back_hair.png")

    # 5. FRONT HAIR LOCKS (Left & Right) from raw_front_hair intersected with base.png
    # Preserve crisp original base.png pixels inside fh_alpha
    fh_clean_alpha = np.where(binary_dilation(fh_alpha > 0.12, iterations=2), np.minimum(b_a, np.maximum(fh_alpha, b_a * 0.92)), 0.0)
    # Left framing lock: x < 316, y >= 180 (root blends smoothly into crown at y: 185..220)
    fl_root_fade = np.clip((yy - 185.0) / 35.0, 0.0, 1.0)
    fl_alpha = np.where((xx < 316) & (yy >= 185), fh_clean_alpha * fl_root_fade, 0.0)
    # Remove any stray skin pixels
    fl_alpha = np.where(is_bright_skin & (xx > 296), 0.0, fl_alpha)
    fl_alpha = gaussian_filter(fl_alpha, sigma=0.4)
    save_rgba(np.dstack([b_rgb, np.clip(fl_alpha * 255.0, 0.0, 255.0)]), LAYERS_DIR / "front_hair_left.png")

    # Right framing lock: x > 432, y >= 180 (root blends smoothly into crown at y: 185..220)
    fr_root_fade = np.clip((yy - 185.0) / 35.0, 0.0, 1.0)
    fr_alpha = np.where((xx > 432) & (yy >= 185), fh_clean_alpha * fr_root_fade, 0.0)
    fr_alpha = np.where(is_bright_skin & (xx < 462), 0.0, fr_alpha)
    fr_alpha = gaussian_filter(fr_alpha, sigma=0.4)
    save_rgba(np.dstack([b_rgb, np.clip(fr_alpha * 255.0, 0.0, 255.0)]), LAYERS_DIR / "front_hair_right.png")

    # 6. EARRINGS (Left & Right) segmented from base.png
    is_skin_broad = (b_rgb[:, :, 0] > 195) & (b_rgb[:, :, 1] > 145) & (b_rgb[:, :, 2] > 125)
    is_gold = (
        (b_a > 0.4)
        & (b_rgb[:, :, 0] > 125)
        & (b_rgb[:, :, 1] > 85)
        & (b_rgb[:, :, 2] < 120)
        & ((b_rgb[:, :, 0] - b_rgb[:, :, 2]) > 38)
    )
    el_roi = (xx >= 303) & (xx <= 322) & (yy >= 292) & (yy <= 326)
    er_roi = (xx >= 460) & (xx <= 472) & (yy >= 282) & (yy <= 312)

    el_mask = binary_dilation(is_gold & el_roi, iterations=1) & (b_a > 0.25) & ~(is_skin_broad & (b_rgb[:, :, 2] > 120))
    el_alpha = gaussian_filter(el_mask.astype(np.float32), sigma=0.5) * b_a
    save_rgba(np.dstack([b_rgb, np.clip(el_alpha * 255.0, 0.0, 255.0)]), LAYERS_DIR / "earring_left.png")

    er_mask = binary_dilation(is_gold & er_roi, iterations=1) & (b_a > 0.25) & ~(is_skin_broad & (b_rgb[:, :, 2] > 120))
    er_alpha = gaussian_filter(er_mask.astype(np.float32), sigma=0.5) * b_a
    save_rgba(np.dstack([b_rgb, np.clip(er_alpha * 255.0, 0.0, 255.0)]), LAYERS_DIR / "earring_right.png")

    # 7. EYES SCLERA, EYE MASKS & PUPILS
    diff_scl = np.abs(b_rgb - raw_scl).max(axis=2)
    le_box = (xx >= 306) & (xx <= 350) & (yy >= 235) & (yy <= 272)
    re_box = (xx >= 390) & (xx <= 434) & (yy >= 224) & (yy <= 261)

    scl_lum = 0.299 * raw_scl[:, :, 0] + 0.587 * raw_scl[:, :, 1] + 0.114 * raw_scl[:, :, 2]
    scl_sat = raw_scl.max(axis=2) - raw_scl.min(axis=2)
    is_sclera_bright = (scl_lum > 175) & (scl_sat < 48)

    le_raw_mask = binary_fill_holes(((diff_scl > 22) | is_sclera_bright) & le_box & (scl_lum > 135))
    re_raw_mask = binary_fill_holes(((diff_scl > 22) | is_sclera_bright) & re_box & (scl_lum > 135))
    le_mask = gaussian_filter(le_raw_mask.astype(np.float32), sigma=0.9)
    re_mask = gaussian_filter(re_raw_mask.astype(np.float32), sigma=0.9)

    save_rgba(np.dstack([np.full((H, W, 3), 255.0), np.clip(le_mask * 255.0, 0.0, 255.0)]), LAYERS_DIR / "eye_mask_left.png")
    save_rgba(np.dstack([np.full((H, W, 3), 255.0), np.clip(re_mask * 255.0, 0.0, 255.0)]), LAYERS_DIR / "eye_mask_right.png")

    le_iris = gaussian_filter((np.clip((diff_scl - 14.0) / 36.0, 0.0, 1.0) * (le_mask > 0.15)).astype(np.float32), sigma=0.6)
    re_iris = gaussian_filter((np.clip((diff_scl - 14.0) / 36.0, 0.0, 1.0) * (re_mask > 0.15)).astype(np.float32), sigma=0.6)

    save_rgba(np.dstack([b_rgb, np.clip(le_iris * 255.0, 0.0, 255.0)]), LAYERS_DIR / "pupil_left.png")
    save_rgba(np.dstack([b_rgb, np.clip(re_iris * 255.0, 0.0, 255.0)]), LAYERS_DIR / "pupil_right.png")

    # 8. HEAD_BASE.PNG: Face + Ears + Neck + Crown/Bangs ONLY (NO bob-cut side hair tails!)
    head_rgb = b_rgb.copy()
    scl_blend = np.clip(le_mask + re_mask, 0.0, 1.0)
    head_rgb = head_rgb * (1.0 - scl_blend[:, :, None]) + raw_scl * scl_blend[:, :, None]

    earring_holes = el_mask | er_mask
    head_rgb = inpaint_from_surround(head_rgb, earring_holes, (hf_alpha > 0.6) & (~earring_holes))

    # Crown & center bangs from raw_front_hair (complementary fade with front_hair_left/right at y=185..220)
    in_center_bangs = (xx >= 305) & (xx <= 442) & (yy <= 262)
    crown_top = yy < 220
    # Fade side roots down cleanly from y=185..220 so head_base + front_hair_left/right sum smoothly to 1
    side_root_complement = np.where((xx < 316) | (xx > 432), np.clip((220.0 - yy) / 35.0, 0.0, 1.0), 1.0)
    crown_bangs_alpha = np.where(in_center_bangs | crown_top, fh_clean_alpha * side_root_complement, 0.0)

    # Combine strict face_neck_mask + crown_bangs_alpha
    face_alpha = np.where(face_neck_mask, b_a, 0.0)
    head_alpha = np.maximum(face_alpha, crown_bangs_alpha)

    # Feather bottom of neck (y: 338..358) cleanly onto body without duplicating collar line
    neck_bot = np.clip((358.0 - yy) / 20.0, 0.0, 1.0)
    in_neck_zone = (xx >= 340) & (xx <= 425) & (yy >= 338)
    head_alpha = np.where(in_neck_zone, head_alpha * neck_bot, head_alpha)

    save_rgba(np.dstack([head_rgb, np.clip(head_alpha * 255.0, 0.0, 255.0)]), LAYERS_DIR / "head_base.png")
    save_rgba(np.dstack([raw_scl, np.clip(scl_blend * 255.0, 0.0, 255.0)]), LAYERS_DIR / "eyes_sclera.png")

    # 9. EYES_CLOSED.PNG, EYES_HAPPY.PNG, EYES_SLEEPY.PNG & MOUTH_OPEN.PNG
    ec_left = smooth_ellipse_mask(322.0, 248.0, 32.0, 24.0, feather=8.0)
    ec_right = smooth_ellipse_mask(413.0, 236.0, 32.0, 24.0, feather=8.0)
    ec_mask = np.maximum(ec_left, ec_right) * (head_alpha > 0.5)
    ec_rgb = match_perimeter_color(raw_ec, b_rgb, ec_mask)
    save_rgba(np.dstack([ec_rgb, np.clip(ec_mask * 255.0, 0.0, 255.0)]), LAYERS_DIR / "eyes_closed.png")

    eh_rgb = match_perimeter_color(raw_eh, b_rgb, ec_mask)
    save_rgba(np.dstack([eh_rgb, np.clip(ec_mask * 255.0, 0.0, 255.0)]), LAYERS_DIR / "eyes_happy.png")

    esl_rgb = match_perimeter_color(raw_esl, b_rgb, ec_mask)
    save_rgba(np.dstack([esl_rgb, np.clip(ec_mask * 255.0, 0.0, 255.0)]), LAYERS_DIR / "eyes_sleepy.png")

    mo_mask = smooth_ellipse_mask(377.0, 313.0, 24.0, 18.0, feather=6.0) * (head_alpha > 0.5)
    mo_rgb = match_perimeter_color(raw_mo, b_rgb, mo_mask)
    save_rgba(np.dstack([mo_rgb, np.clip(mo_mask * 255.0, 0.0, 255.0)]), LAYERS_DIR / "mouth_open.png")

    manifest = {
        "width": W,
        "height": H,
        "pivots": {
            "body": [384, 700],
            "neck": [384, 348],
            "head": [376, 246],
            "eyeLeft": [328, 252],
            "eyeRight": [412, 240],
            "mouth": [377, 311],
            "earringLeft": [313, 294],
            "earringRight": [464, 266],
            "frontHairLeft": [278, 200],
            "frontHairRight": [465, 200],
            "backHair": [384, 180],
        },
        "layers": [
            "back_hair.png",
            "body.png",
            "head_base.png",
            "eyes_sclera.png",
            "eye_mask_left.png",
            "eye_mask_right.png",
            "pupil_left.png",
            "pupil_right.png",
            "eyes_closed.png",
            "eyes_happy.png",
            "eyes_sleepy.png",
            "mouth_open.png",
            "earring_left.png",
            "earring_right.png",
            "front_hair_left.png",
            "front_hair_right.png",
        ],
    }
    (LAYERS_DIR / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")

    build_diagnostic_sheet(base)
    print("Extracted continuous hair layers and saved diagnostic sheet.")


def alpha_over(dst: np.ndarray, src: np.ndarray) -> np.ndarray:
    sa = src[:, :, 3:4] / 255.0
    da = dst[:, :, 3:4] / 255.0
    out_a = sa + da * (1.0 - sa)
    safe_a = np.maximum(out_a, 1e-5)
    out_rgb = (src[:, :, :3] * sa + dst[:, :, :3] * da * (1.0 - sa)) / safe_a
    out_rgb[out_a[:, :, 0] < 1e-4] = 0.0
    return np.dstack([out_rgb, out_a * 255.0])


def on_checkerboard(rgba: np.ndarray) -> Image.Image:
    yy, xx = np.mgrid[0:H, 0:W]
    chk = (((xx // 16) + (yy // 16)) % 2) * 28 + 34
    bg = np.stack([chk, chk + 2, chk + 6], axis=2).astype(np.float32)
    a = rgba[:, :, 3:4] / 255.0
    comp = rgba[:, :, :3] * a + bg * (1.0 - a)
    return Image.fromarray(np.clip(comp, 0, 255).astype(np.uint8))


def rotate_pil_rgba(arr: np.ndarray, angle_deg: float, pivot: tuple[int, int] = (384, 348)) -> np.ndarray:
    im = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGBA")
    rot = im.rotate(angle_deg, resample=Image.BICUBIC, center=pivot)
    return np.array(rot, dtype=np.float32)


def build_diagnostic_sheet(base: np.ndarray) -> None:
    def load_layer(name: str) -> np.ndarray:
        return np.array(Image.open(LAYERS_DIR / name).convert("RGBA"), dtype=np.float32)

    bh = load_layer("back_hair.png")
    bd = load_layer("body.png")
    hd = load_layer("head_base.png")
    pl = load_layer("pupil_left.png")
    pr = load_layer("pupil_right.png")
    ec = load_layer("eyes_closed.png")
    eh = load_layer("eyes_happy.png")
    esl = load_layer("eyes_sleepy.png")
    mo = load_layer("mouth_open.png")
    el = load_layer("earring_left.png")
    er = load_layer("earring_right.png")
    fl = load_layer("front_hair_left.png")
    fr = load_layer("front_hair_right.png")

    neutral = np.zeros_like(base)
    for lyr in [bh, bd, hd, pl, pr, el, er, fl, fr]:
        neutral = alpha_over(neutral, lyr)

    diff = np.abs(base[:, :, :3] - neutral[:, :, :3]) * 5.0
    diff_rgba = np.dstack([np.clip(diff, 0, 255), np.full((H, W), 255.0)])

    # Tilted Head Preview (-12 deg roll on head + front hair + back hair top)
    bh_rot = rotate_pil_rgba(bh, -10.0)
    # Blend back hair top (rotated) -> bottom (stationary) smoothly across y: 200..520
    yy = np.mgrid[0:H, 0:W][0].astype(np.float32)
    w_top = np.clip((520.0 - yy) / 320.0, 0.0, 1.0)[:, :, None]
    bh_tilt = bh_rot * w_top + bh * (1.0 - w_top)
    tilted = np.zeros_like(base)
    for lyr in [bh_tilt, bd, rotate_pil_rgba(hd, -12.0), rotate_pil_rgba(pl, -12.0), rotate_pil_rgba(pr, -12.0), rotate_pil_rgba(el, -12.0), rotate_pil_rgba(er, -12.0), rotate_pil_rgba(fl, -12.0), rotate_pil_rgba(fr, -12.0)]:
        tilted = alpha_over(tilted, lyr)

    closed_stack = alpha_over(neutral, ec)
    smile_stack = alpha_over(alpha_over(neutral, eh), mo)
    sleepy_stack = alpha_over(neutral, esl)

    row1 = [
        ("Original base", on_checkerboard(base)),
        ("Neutral Stack", on_checkerboard(neutral)),
        ("Diff x5", Image.fromarray(np.clip(diff_rgba[:, :, :3], 0, 255).astype(np.uint8))),
        ("Tilted -12deg", on_checkerboard(tilted)),
        ("Smile (Happy)", on_checkerboard(smile_stack)),
        ("Sleepy (Half-Lid)", on_checkerboard(sleepy_stack)),
    ]

    row2 = [
        ("back_hair", on_checkerboard(bh)),
        ("body", on_checkerboard(bd)),
        ("head_base (no bob)", on_checkerboard(hd)),
        ("front_hair L+R", on_checkerboard(alpha_over(fl, fr))),
        ("earrings L+R", on_checkerboard(alpha_over(el, er))),
        ("eyes_closed+mo", on_checkerboard(alpha_over(closed_stack, mo))),
    ]

    pw, ph = 256, 341
    canvas = Image.new("RGB", (pw * 6, ph * 2 + 48), (20, 16, 19))
    draw = ImageDraw.Draw(canvas)
    for r_idx, row in enumerate([row1, row2]):
        y_off = r_idx * (ph + 24)
        for c_idx, (title, im) in enumerate(row):
            x_off = c_idx * pw
            thumb = im.resize((pw, ph), Image.LANCZOS)
            canvas.paste(thumb, (x_off, y_off + 20))
            draw.text((x_off + 8, y_off + 4), title, fill=(247, 242, 234))

    canvas.save(SCRATCH_DIR / "layer_check.png")


if __name__ == "__main__":
    main()
