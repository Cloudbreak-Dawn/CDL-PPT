#!/usr/bin/env python3
"""clean_bg.py —— 抹掉底图上的文字，保留边框/插画/笔触（输出 PNG）

用法:
  python clean_bg.py <src.png> --plan plan.json --out <clean.png> [--backend opencv|lama|interp]

plan.json:
{"regions": [
  {"name":"大标题","box":[330,54,1524,220],"mode":"color","color":[129,25,21],"threshold":30,"dilate":3},
  {"name":"卡1条","box":[145,336,470,404],"mode":"lum","color":[132,26,22],"lum_threshold":168,"dilate":4}
]}

mode:
  color —— 与给定底色差 > threshold 的像素视为文字（会把投影一起吃掉）
  lum   —— 亮度 > lum_threshold 视为文字（白字压深底）

backend:
  opencv（默认）—— cv2.inpaint(TELEA)，平色区够用、可复现
  lama          —— LaMa(ONNX 512) 按原生分辨率切方砖修补，复杂纹理（笔触条/山景/渐变封面）用它
  interp        —— 纯 numpy 逐行插值兜底

Lama 要点（踩过的坑）:
  * 模型固定 512×512 输入；**绝不能把宽条压成方图**，否则字被压扁、补出糊块
  * 正确做法：按原生分辨率切 512×512 方砖（带 64px 重叠），逐砖推理再羽化拼回
  * 输出值域可能是 0-1 或 0-255，用 max 值自适应
"""
import argparse
import json
import os
import sys

try:
    import numpy as np
    from PIL import Image
except ImportError as e:  # 缺依赖时给一句人话，而不是 traceback
    sys.exit("缺依赖：pip install -r requirements-clean-bg.txt\n  原始错误：" + str(e))

try:
    import cv2
except Exception:
    cv2 = None

# LaMa ONNX 模型不随仓库分发：设为环境变量 LAMA_MODEL 或改这里
LAMA_MODEL = os.environ.get("LAMA_MODEL", "lama_fp32.onnx")
# efficient（默认）= 用满 CPU/GPU，快；low-impact = BelowNormal + 2 线程，不打扰用户
MODE = os.environ.get("PPT_CLEAN_MODE", "efficient")
_sess = None


def get_lama():
    global _sess
    if _sess is None:
        import onnxruntime as ort
        _providers = [p for p in ("CUDAExecutionProvider", "CPUExecutionProvider") if p in ort.get_available_providers()]
        low = MODE == "low-impact"
        _set_priority(low)
        so = ort.SessionOptions()
        if low:
            so.intra_op_num_threads = 2
            so.inter_op_num_threads = 1
        _sess = ort.InferenceSession(LAMA_MODEL, sess_options=so, providers=_providers)
        print(f"  LaMa provider: {_sess.get_providers()[0]}")
    return _sess


def _set_priority(low_impact: bool):
    """low_impact=True 时降优先级，避免 CPU 推理把整机拖垮（用户可以同时打游戏）

    Windows 用 SetPriorityClass(BELOW_NORMAL)，POSIX 用 nice(10)；其他平台直接跳过。
    """
    if not low_impact:
        return
    try:
        if sys.platform == "win32":
            import ctypes
            ctypes.windll.kernel32.SetPriorityClass(ctypes.windll.kernel32.GetCurrentProcess(), 0x00004000)
        else:
            os.nice(10)
    except Exception:
        pass


def dilate(mask, r):
    if r <= 0:
        return mask
    if cv2 is not None:
        return cv2.dilate(mask.astype(np.uint8), np.ones((2 * r + 1, 2 * r + 1), np.uint8)).astype(bool)
    m = mask
    for _ in range(r):
        p = np.pad(m, 1, constant_values=False)
        m = p[1:-1, 1:-1] | p[:-2, 1:-1] | p[2:, 1:-1] | p[1:-1, :-2] | p[1:-1, 2:]
    return m


def build_mask(sub, reg):
    mode = reg.get("mode")
    if mode == "diff":
        # 用大核中值滤波估计局部底色，再取"偏离底色"的像素（字 + 投影一起吃掉）
        k = int(reg.get("blur", 51)) | 1
        bg = cv2.medianBlur(sub.astype(np.uint8), k).astype(np.float32)
        return np.linalg.norm(sub - bg, axis=2) > float(reg.get("threshold", 26))
    if mode == "lum":
        lum = sub[..., 0] * 0.299 + sub[..., 1] * 0.587 + sub[..., 2] * 0.114
        return lum > float(reg.get("lum_threshold", 160))
    color = np.array(reg.get("color", [255, 255, 255]), np.float32)
    return np.linalg.norm(sub - color, axis=2) > float(reg.get("threshold", 30))


def lama_tiled(img, mask, tile=512, overlap=64):
    """按原生分辨率切方砖推理，羽化拼回；只处理命中遮罩的砖"""
    sess = get_lama()
    h, w = mask.shape
    out = img.copy()
    step = tile - overlap
    ys = list(range(0, max(1, h - overlap), step))
    xs = list(range(0, max(1, w - overlap), step))
    acc = np.zeros((h, w, 3), np.float32)
    wsum = np.zeros((h, w), np.float32)
    for y0 in ys:
        for x0 in xs:
            y1, x1 = min(y0 + tile, h), min(x0 + tile, w)
            if mask[y0:y1, x0:x1].sum() == 0:
                continue
            sub = img[y0:y1, x0:x1]
            msub = mask[y0:y1, x0:x1]
            th, tw = sub.shape[:2]
            pad = np.zeros((tile, tile, 3), np.uint8)
            padm = np.zeros((tile, tile), np.uint8)
            pad[:th, :tw] = sub
            padm[:th, :tw] = msub.astype(np.uint8) * 255
            x = pad.astype(np.float32).transpose(2, 0, 1)[None] / 255.0
            m = (padm > 0).astype(np.float32)[None, None]
            yv = sess.run(None, {"image": x, "mask": m})[0][0]
            arr = yv.transpose(1, 2, 0)
            s = 255.0 if float(arr.max()) <= 1.5 else 1.0
            res = np.clip(arr * s, 0, 255).astype(np.float32)[:th, :tw]
            # 羽化权重：砖边界渐变，内部为 1
            wy = np.ones(th, np.float32); wx = np.ones(tw, np.float32)
            if th == tile:
                wy[:overlap] = np.linspace(0, 1, overlap)
            if tw == tile:
                wx[:overlap] = np.linspace(0, 1, overlap)
            wgt = (wy[:, None] * wx[None, :])[..., None]
            acc[y0:y1, x0:x1] += res * wgt
            wsum[y0:y1, x0:x1] += wgt[..., 0]
    ok = wsum > 0
    out = img.astype(np.float32).copy()
    out[ok] = acc[ok] / wsum[ok][:, None]
    alpha = (mask & ok).astype(np.float32)[..., None]
    res_img = out * alpha + img.astype(np.float32) * (1 - alpha)
    return np.clip(res_img, 0, 255).astype(np.uint8)


def residual_ratio(sub):
    h, w, _ = sub.shape
    pad = max(3, min(10, h // 8))
    ring = np.concatenate([sub[:pad].reshape(-1, 3), sub[-pad:].reshape(-1, 3),
                           sub[:, :pad].reshape(-1, 3), sub[:, -pad:].reshape(-1, 3)])
    bg = np.median(ring, axis=0)
    return float((np.linalg.norm(sub - bg, axis=2) > 34).mean())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("src")
    ap.add_argument("--plan", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--backend", default="opencv", choices=["opencv", "lama", "interp"])
    ap.add_argument("--mode", default=os.environ.get("PPT_CLEAN_MODE", "efficient"), choices=["efficient", "low-impact"],
                    help="efficient=用满算力（默认）；low-impact=降优先级限线程，不打扰用户")
    a = ap.parse_args()

    globals()["MODE"] = a.mode
    img = np.asarray(Image.open(a.src).convert("RGB"))
    plan = json.load(open(a.plan, encoding="utf-8"))

    # 先把所有区域合成一张整页遮罩
    page_mask = np.zeros(img.shape[:2], bool)
    for reg in plan["regions"]:
        x0, y0, x1, y1 = reg["box"]
        sub = img[y0:y1, x0:x1].astype(np.float32)
        m = dilate(build_mask(sub, reg), int(reg.get("dilate", 3)))
        page_mask[y0:y1, x0:x1] |= m

    if a.backend == "lama":
        out = lama_tiled(img, page_mask)
    else:
        out = img.copy()
        for reg in plan["regions"]:
            x0, y0, x1, y1 = reg["box"]
            sub = img[y0:y1, x0:x1].astype(np.float32)
            m = dilate(build_mask(sub, reg), int(reg.get("dilate", 3)))
            if m.sum() == 0:
                continue
            if a.backend == "opencv" and cv2 is not None:
                fixed = cv2.inpaint(img[y0:y1, x0:x1], (m.astype(np.uint8)) * 255, 5, cv2.INPAINT_TELEA).astype(np.float32)
            else:
                fixed = img[y0:y1, x0:x1].astype(np.float32)
                tmp = fixed.copy()
                tmp[m] = fixed[~m].mean(axis=0) if (~m).any() else fixed.mean(axis=0)
                fixed = tmp
            res = out[y0:y1, x0:x1].astype(np.float32)
            res[m] = fixed[m]
            out[y0:y1, x0:x1] = res.astype(np.uint8)

    # 逐区残留自检
    for reg in plan["regions"]:
        x0, y0, x1, y1 = reg["box"]
        rr = residual_ratio(out[y0:y1, x0:x1].astype(np.float32))
        print(f"  {reg.get('name','?'):10s} 残留 {rr:.4f}")

    Image.fromarray(out).save(a.out)
    print(f"saved {a.out}  backend={a.backend}")


if __name__ == "__main__":
    main()






