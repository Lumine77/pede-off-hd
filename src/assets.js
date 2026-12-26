/**
 * HD Asset manager: loads 2.5x MSAA vector-exported sprite atlases and draws
 * high-resolution pixels into exact 480x480 logical Flash coordinates.
 */
export class AssetManager {
  constructor() {
    this.manifest = null;
    this.atlases = [];
    this.hdScale = 1;
    this.loaded = false;
    this.progress = 0;
  }

  async load(onProgress) {
    const resp = await fetch('assets/atlas.json');
    this.manifest = await resp.json();
    this.hdScale = this.manifest.hdScale || 1;
    const total = this.manifest.atlases.length;
    let done = 0;

    this.atlases = await Promise.all(
      this.manifest.atlases.map((filename) => new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          done++;
          this.progress = done / total;
          if (onProgress) onProgress(this.progress);
          resolve(img);
        };
        img.onerror = reject;
        img.src = `assets/${filename}`;
      }))
    );

    this.loaded = true;
    return this;
  }

  /**
   * Frame tuple: [atlasIdx, sx, sy, sw_hd, sh_hd, ox_log, oy_log, hx0, hy0, hw_log, hh_log]
   */
  getFrame(key) {
    if (!this.manifest || !key) return null;
    return this.manifest.frames[key] || null;
  }

  getAnimKey(animName, zeroBasedIdx) {
    const arr = this.manifest?.anims[animName];
    if (!arr || arr.length === 0) return null;
    const idx = Math.max(0, Math.min(arr.length - 1, Math.floor(zeroBasedIdx)));
    return arr[idx];
  }

  getAnimLength(animName) {
    return this.manifest?.anims[animName]?.length || 0;
  }

  drawKey(ctx, key, x = 0, y = 0, opts = null) {
    const f = this.getFrame(key);
    if (!f) return;
    const img = this.atlases[f[0]];
    if (!img) return;
    const [, sx, sy, sw, sh, ox, oy] = f;
    const dw = sw / this.hdScale;
    const dh = sh / this.hdScale;

    if (!opts) {
      ctx.drawImage(img, sx, sy, sw, sh, x - ox, y - oy, dw, dh);
      return;
    }

    const scaleX = opts.scaleX ?? 1;
    const scaleY = opts.scaleY ?? 1;
    const rot = opts.rot ?? 0; // degrees
    const alpha = opts.alpha ?? 1;
    if (alpha <= 0) return;

    ctx.save();
    if (alpha < 1) ctx.globalAlpha *= alpha;
    ctx.translate(x, y);
    if (rot !== 0) ctx.rotate((rot * Math.PI) / 180);
    if (scaleX !== 1 || scaleY !== 1) ctx.scale(scaleX, scaleY);
    ctx.drawImage(img, sx, sy, sw, sh, -ox, -oy, dw, dh);
    ctx.restore();
  }

  drawAnim(ctx, animName, zeroBasedIdx, x = 0, y = 0, opts = null) {
    const key = this.getAnimKey(animName, zeroBasedIdx);
    if (key) this.drawKey(ctx, key, x, y, opts);
  }

  /**
   * Draw using raw 2D affine matrix [a, d, r0, r1, tx, ty] (Flash SWF matrix order)
   */
  drawKeyMatrix(ctx, key, mat) {
    const f = this.getFrame(key);
    if (!f) return;
    const img = this.atlases[f[0]];
    if (!img) return;
    const [, sx, sy, sw, sh, ox, oy] = f;
    const dw = sw / this.hdScale;
    const dh = sh / this.hdScale;
    const [a, d, r0, r1, tx, ty] = mat;
    ctx.save();
    ctx.transform(a, r0, r1, d, tx, ty);
    ctx.drawImage(img, sx, sy, sw, sh, -ox, -oy, dw, dh);
    ctx.restore();
  }

  /**
   * World-space AABB in logical 480x480 coordinates.
   */
  getBox(key, x, y, sx = 1, sy = 1) {
    const f = this.getFrame(key);
    if (!f) return null;
    const hx0 = f[7] * sx;
    const hy0 = f[8] * sy;
    const hw = f[9] * sx;
    const hh = f[10] * sy;
    const x1 = x + Math.min(hx0, hx0 + hw);
    const y1 = y + Math.min(hy0, hy0 + hh);
    return { x1, y1, x2: x1 + Math.abs(hw), y2: y1 + Math.abs(hh) };
  }
}

export function aabbOverlap(a, b) {
  if (!a || !b) return false;
  return a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1;
}

export function pointInBox(px, py, b) {
  if (!b) return false;
  return px >= b.x1 && px <= b.x2 && py >= b.y1 && py <= b.y2;
}
