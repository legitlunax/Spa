import { GRID_SIZE, TOTAL_BITS } from './bitfield';
import { hexToRgba } from './customForms';
import { FORM_BY_ID, resolveFormDef } from './shapes';
import type {
  BitPolarity,
  CustomFormGeometry,
  GameState,
  GeometricFormDef,
  HoverInfo,
  NearMatchHint,
  ShapeId,
  ShapeMatch,
} from './types';

interface PooledParticle {
  active: boolean;
  x: number; // grid space (0..256)
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

const PARTICLE_POOL_SIZE = 160;

// ABGR little-endian 32-bit packed colors for ImageData
function packColor(r: number, g: number, b: number, a = 255): number {
  return ((a & 255) << 24) | ((b & 255) << 16) | ((g & 255) << 8) | (r & 255);
}

const COL_ZERO_BG = packColor(247, 245, 240); // #F7F5F0 warm drafting vellum
const COL_ONE_IDLE = packColor(202, 196, 184); // #CAC4B8 soft graphite dot-matrix
const COL_MATCHED_BIT = packColor(28, 34, 44); // #1C222C crisp architectural ink

export interface RendererCallbacks {
  onHoverChange?: (info: HoverInfo) => void;
  onZoomChange?: (zoom: number) => void;
}

export class BitformRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private offscreen: HTMLCanvasElement;
  private offCtx: CanvasRenderingContext2D;
  private offImageData: ImageData;
  private offPixels: Uint32Array;

  private grid: Uint8Array = new Uint8Array(TOTAL_BITS);
  private matchedBitMask: Uint8Array = new Uint8Array(TOTAL_BITS);
  private matches: ShapeMatch[] = [];
  private nearHints: NearMatchHint[] = [];
  private customForms: Record<string, GeometricFormDef> = {};
  private polarity: BitPolarity = 1;
  private showNearHints = true;
  private gameState: GameState = 'title';

  // Camera state in canvas CSS pixels
  private width = 1280;
  private height = 720;
  private dpr = 1;
  private topInset = 0;
  private bottomInset = 0;
  private zoom = 1;
  private targetZoom = 1;
  private panX = 0; // grid center X (default 128)
  private panY = 0; // grid center Y (default 128)
  private targetPanX = GRID_SIZE / 2;
  private targetPanY = GRID_SIZE / 2;
  private baseBoardPx = 600;

  // Scan sweep animation (0..256 grid rows, -1 when idle)
  private sweepY = -1;
  private sweepActive = false;
  private sweepColor = '#295CE0';

  // Pointer hover state
  private pointerCssX = -1;
  private pointerCssY = -1;
  private pointerInside = false;
  private lastHoverBitX = -1;
  private lastHoverBitY = -1;

  // Animation clock & hit feedback
  private elapsed = 0;
  private lastFrameTime = 0;
  private rafId: number | null = null;
  private pulseRing: { x: number; y: number; color: string; age: number } | null = null;
  private particles: PooledParticle[] = [];
  private particleCursor = 0;

  private callbacks: RendererCallbacks;
  private resizeObserver: ResizeObserver | null = null;
  private destroyed = false;

  constructor(canvas: HTMLCanvasElement, callbacks: RendererCallbacks = {}) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      throw new Error('Could not initialize 2D canvas context');
    }
    this.ctx = ctx;
    this.callbacks = callbacks;

    this.offscreen = document.createElement('canvas');
    this.offscreen.width = GRID_SIZE;
    this.offscreen.height = GRID_SIZE;
    const offCtx = this.offscreen.getContext('2d');
    if (!offCtx) {
      throw new Error('Could not initialize offscreen 2D canvas context');
    }
    this.offCtx = offCtx;
    this.offImageData = this.offCtx.createImageData(GRID_SIZE, GRID_SIZE);
    this.offPixels = new Uint32Array(this.offImageData.data.buffer);

    this.panX = GRID_SIZE / 2;
    this.panY = GRID_SIZE / 2;

    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        life: 0,
        maxLife: 0.5,
        size: 1.5,
        color: '#295CE0',
      });
    }

    this.loop = this.loop.bind(this);
    this.lastFrameTime = performance.now();

    this.handleResize();
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.handleResize());
      this.resizeObserver.observe(this.canvas);
    }

    this.requestFrame();
  }

  private requestFrame(): void {
    if (this.destroyed || this.rafId !== null) return;
    this.lastFrameTime = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
  }

  public destroy(): void {
    this.destroyed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
  }

  public setViewportInsets(topPx: number, bottomPx: number): void {
    if (this.topInset === topPx && this.bottomInset === bottomPx) return;
    this.topInset = topPx;
    this.bottomInset = bottomPx;
    this.recomputeBaseBoardPx();
    this.requestFrame();
  }

  private recomputeBaseBoardPx(): void {
    const availW = this.width;
    const availH = Math.max(220, this.height - this.topInset - this.bottomInset);
    const padX = availW > 768 ? 72 : 24;
    const padY = availH > 420 ? 44 : 20;
    this.baseBoardPx = Math.max(220, Math.min(availW - padX, availH - padY));
  }

  private getCenterY(): number {
    return this.topInset + (this.height - this.topInset - this.bottomInset) / 2;
  }

  public handleResize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(300, Math.floor(rect.width));
    const h = Math.max(240, Math.floor(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.width = w;
    this.height = h;
    this.dpr = dpr;

    if (this.canvas.width !== Math.floor(w * dpr) || this.canvas.height !== Math.floor(h * dpr)) {
      this.canvas.width = Math.floor(w * dpr);
      this.canvas.height = Math.floor(h * dpr);
    }

    this.recomputeBaseBoardPx();
    this.requestFrame();
  }

  public setGameState(state: GameState): void {
    const prev = this.gameState;
    this.gameState = state;
    if (prev === 'title' && state === 'playing') {
      this.resetCamera();
    }
    this.requestFrame();
  }

  public setData(
    grid: Uint8Array,
    matches: ShapeMatch[],
    nearHints: NearMatchHint[],
    polarity: BitPolarity,
    options: {
      triggerSweep?: boolean;
      sweepColor?: string;
      showNearHints?: boolean;
      customForms?: Record<string, GeometricFormDef>;
    } = {}
  ): void {
    this.grid = grid;
    this.matches = matches;
    this.nearHints = nearHints;
    this.polarity = polarity;
    if (options.customForms) {
      this.customForms = options.customForms;
    }
    if (typeof options.showNearHints === 'boolean') {
      this.showNearHints = options.showNearHints;
    }

    // Rebuild matched bit mask for crisp high-contrast bit highlighting beneath drawn shapes
    this.matchedBitMask.fill(0);
    for (let i = 0; i < matches.length; i++) {
      const m = matches[i];
      const form = resolveFormDef(m.shapeId, this.customForms);
      if (!form) continue;
      for (let j = 0; j < form.offsets.length; j++) {
        const off = form.offsets[j];
        const gx = m.x + off.dx;
        const gy = m.y + off.dy;
        if (gx >= 0 && gx < GRID_SIZE && gy >= 0 && gy < GRID_SIZE) {
          if (grid[gy * GRID_SIZE + gx] === polarity) {
            this.matchedBitMask[gy * GRID_SIZE + gx] = 1;
          }
        }
      }
    }

    this.rebuildOffscreenBitfield();

    if (options.triggerSweep) {
      this.sweepY = 0;
      this.sweepActive = true;
      this.sweepColor = options.sweepColor ?? '#295CE0';
    }
    this.requestFrame();
  }

  private rebuildOffscreenBitfield(): void {
    const grid = this.grid;
    const mask = this.matchedBitMask;
    const pixels = this.offPixels;
    const activeVal = this.polarity;

    for (let i = 0; i < TOTAL_BITS; i++) {
      if (mask[i] === 1) {
        pixels[i] = COL_MATCHED_BIT;
      } else if (grid[i] === activeVal) {
        pixels[i] = COL_ONE_IDLE;
      } else {
        pixels[i] = COL_ZERO_BG;
      }
    }
    this.offCtx.putImageData(this.offImageData, 0, 0);
  }

  public spawnBurst(gridX: number, gridY: number, color: string, count = 14): void {
    this.pulseRing = { x: gridX, y: gridY, color, age: 0 };
    for (let i = 0; i < count; i++) {
      const p = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % PARTICLE_POOL_SIZE;
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const speed = 6 + Math.random() * 14;
      p.active = true;
      p.x = gridX;
      p.y = gridY;
      p.vx = Math.cos(angle) * speed;
      p.vy = Math.sin(angle) * speed;
      p.life = 0;
      p.maxLife = 0.32 + Math.random() * 0.25;
      p.size = 1.1 + Math.random() * 1.4;
      p.color = color;
    }
    this.requestFrame();
  }

  public resetCamera(): void {
    this.targetZoom = 1;
    this.targetPanX = GRID_SIZE / 2;
    this.targetPanY = GRID_SIZE / 2;
    this.callbacks.onZoomChange?.(1);
    this.requestFrame();
  }

  public zoomBy(factor: number, anchorCssX?: number, anchorCssY?: number): void {
    const nextZoom = Math.max(1, Math.min(14, this.targetZoom * factor));
    if (anchorCssX !== undefined && anchorCssY !== undefined) {
      const before = this.screenToGrid(anchorCssX, anchorCssY);
      this.targetZoom = nextZoom;
      // Keep anchor grid coordinate under pointer
      const newCellPx = (this.baseBoardPx * nextZoom) / GRID_SIZE;
      const dxPx = anchorCssX - this.width / 2;
      const dyPx = anchorCssY - this.getCenterY();
      this.targetPanX = before.gx - dxPx / newCellPx;
      this.targetPanY = before.gy - dyPx / newCellPx;
    } else {
      this.targetZoom = nextZoom;
    }
    this.clampPanTargets();
    this.callbacks.onZoomChange?.(Number(this.targetZoom.toFixed(1)));
    this.requestFrame();
  }

  public panByPixels(dxCss: number, dyCss: number): void {
    const cellPx = (this.baseBoardPx * this.zoom) / GRID_SIZE;
    this.targetPanX -= dxCss / cellPx;
    this.targetPanY -= dyCss / cellPx;
    this.panX = this.targetPanX;
    this.panY = this.targetPanY;
    this.clampPanTargets();
    this.requestFrame();
  }

  public focusGridPoint(gx: number, gy: number, desiredZoom = 6): void {
    this.targetZoom = Math.max(1, Math.min(14, desiredZoom));
    this.targetPanX = gx;
    this.targetPanY = gy;
    this.clampPanTargets();
    this.callbacks.onZoomChange?.(Number(this.targetZoom.toFixed(1)));
    this.requestFrame();
  }

  private clampPanTargets(): void {
    if (this.targetZoom <= 1.02) {
      this.targetPanX = GRID_SIZE / 2;
      this.targetPanY = GRID_SIZE / 2;
      return;
    }
    const margin = 12;
    this.targetPanX = Math.max(margin, Math.min(GRID_SIZE - margin, this.targetPanX));
    this.targetPanY = Math.max(margin, Math.min(GRID_SIZE - margin, this.targetPanY));
  }

  public getZoom(): number {
    return this.targetZoom;
  }

  public updatePointer(clientX: number, clientY: number, inside: boolean): void {
    const rect = this.canvas.getBoundingClientRect();
    this.pointerCssX = clientX - rect.left;
    this.pointerCssY = clientY - rect.top;
    this.pointerInside = inside;

    if (!inside) {
      if (this.lastHoverBitX !== -1) {
        this.lastHoverBitX = -1;
        this.lastHoverBitY = -1;
        this.callbacks.onHoverChange?.({
          inBounds: false,
          bitX: 0,
          bitY: 0,
          bitValue: 0,
          matchedShape: null,
        });
      }
      return;
    }

    const { gx, gy } = this.screenToGrid(this.pointerCssX, this.pointerCssY);
    const bx = Math.floor(gx);
    const by = Math.floor(gy);
    const inBounds = bx >= 0 && bx < GRID_SIZE && by >= 0 && by < GRID_SIZE;

    if (inBounds) {
      if (bx !== this.lastHoverBitX || by !== this.lastHoverBitY) {
        this.lastHoverBitX = bx;
        this.lastHoverBitY = by;
        const bitValue: 0 | 1 = this.grid[by * GRID_SIZE + bx] ? 1 : 0;
        const matchedShape = this.findMatchAtBit(bx, by);
        this.callbacks.onHoverChange?.({
          inBounds: true,
          bitX: bx,
          bitY: by,
          bitValue,
          matchedShape,
        });
      }
    } else if (this.lastHoverBitX !== -1) {
      this.lastHoverBitX = -1;
      this.lastHoverBitY = -1;
      this.callbacks.onHoverChange?.({
        inBounds: false,
        bitX: 0,
        bitY: 0,
        bitValue: 0,
        matchedShape: null,
      });
    }
    this.requestFrame();
  }

  public screenToGrid(cssX: number, cssY: number): { gx: number; gy: number } {
    const boardPx = this.baseBoardPx * this.zoom;
    const cellPx = boardPx / GRID_SIZE;
    const offsetX = this.gameState === 'title' ? this.width * 0.16 : 0;
    const originX = this.width / 2 + offsetX - this.panX * cellPx;
    const originY = this.getCenterY() - this.panY * cellPx;
    return {
      gx: (cssX - originX) / cellPx,
      gy: (cssY - originY) / cellPx,
    };
  }

  public clientToBitCell(clientX: number, clientY: number): { bitX: number; bitY: number } | null {
    const rect = this.canvas.getBoundingClientRect();
    const { gx, gy } = this.screenToGrid(clientX - rect.left, clientY - rect.top);
    const bx = Math.floor(gx);
    const by = Math.floor(gy);
    if (bx >= 0 && bx < GRID_SIZE && by >= 0 && by < GRID_SIZE) {
      return { bitX: bx, bitY: by };
    }
    return null;
  }

  private findMatchAtBit(bx: number, by: number): ShapeId | null {
    for (let i = this.matches.length - 1; i >= 0; i--) {
      const m = this.matches[i];
      if (bx >= m.x && bx < m.x + m.width && by >= m.y && by < m.y + m.height) {
        return m.shapeId;
      }
    }
    return null;
  }

  private loop(now: number): void {
    this.rafId = null;
    if (this.destroyed) return;
    const rawDt = (now - this.lastFrameTime) / 1000;
    this.lastFrameTime = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

    const needsMoreFrames = this.update(dt);
    this.render();

    if (needsMoreFrames) {
      this.rafId = requestAnimationFrame(this.loop);
    }
  }

  private update(dt: number): boolean {
    this.elapsed += dt;
    let animating = false;

    // Smooth camera damping
    const damp = 1 - Math.exp(-12 * dt);
    if (this.gameState === 'title') {
      // Gentle living showcase pan on the 256x256 field
      const titleZoom = 1.65;
      const t = this.elapsed * 0.18;
      this.zoom += (titleZoom - this.zoom) * damp;
      this.panX += (128 + Math.cos(t) * 34 - this.panX) * damp;
      this.panY += (128 + Math.sin(t * 0.78) * 26 - this.panY) * damp;
      animating = true;
    } else {
      const dz = this.targetZoom - this.zoom;
      const dx = this.targetPanX - this.panX;
      const dy = this.targetPanY - this.panY;
      if (Math.abs(dz) > 0.002 || Math.abs(dx) > 0.02 || Math.abs(dy) > 0.02) {
        this.zoom += dz * damp;
        this.panX += dx * damp;
        this.panY += dy * damp;
        animating = true;
      } else {
        this.zoom = this.targetZoom;
        this.panX = this.targetPanX;
        this.panY = this.targetPanY;
      }
    }

    // Advance scanline sweep
    if (this.sweepActive) {
      this.sweepY += dt * 760; // completes 256 rows in ~0.34s
      if (this.sweepY >= GRID_SIZE + 8) {
        this.sweepActive = false;
        this.sweepY = -1;
      } else {
        animating = true;
      }
    }

    // Update pulse ring
    if (this.pulseRing) {
      this.pulseRing.age += dt;
      if (this.pulseRing.age > 0.45) {
        this.pulseRing = null;
      } else {
        animating = true;
      }
    }

    // Update pooled particles in-place
    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.92;
      p.vy *= 0.92;
      animating = true;
    }

    return animating;
  }

  private render(): void {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // 1. Archival drafting backdrop
    ctx.fillStyle = '#EFECE4';
    ctx.fillRect(0, 0, w, h);

    // Subtle drafting registration grid dots on surround
    const boardPx = this.baseBoardPx * this.zoom;
    const cellPx = boardPx / GRID_SIZE;
    const offsetX = this.gameState === 'title' ? w * 0.16 : 0;
    const originX = w / 2 + offsetX - this.panX * cellPx;
    const originY = this.getCenterY() - this.panY * cellPx;

    // 2. Crisp zero-blur architectural board plinth
    ctx.fillStyle = 'rgba(24, 28, 34, 0.06)';
    ctx.fillRect(originX + 4, originY + 5, boardPx, boardPx);
    ctx.fillStyle = '#F7F5F0';
    ctx.fillRect(originX, originY, boardPx, boardPx);

    // 3. Draw the 256x256 binary bitfield (pixel-sharp, no blur)
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.offscreen, originX, originY, boardPx, boardPx);
    ctx.imageSmoothingEnabled = true;

    // 4. Crisp board perimeter border + architectural tick coordinates (0, 64, 128, 192, 256)
    ctx.strokeStyle = '#C9C3B6';
    ctx.lineWidth = 1;
    ctx.strokeRect(originX - 0.5, originY - 0.5, boardPx + 1, boardPx + 1);

    if (this.gameState !== 'title') {
      this.drawCoordinateTicks(ctx, originX, originY, boardPx);
    }

    // Clip all interior board overlays strictly inside the 256x256 frame
    ctx.save();
    ctx.beginPath();
    ctx.rect(originX, originY, boardPx, boardPx);
    ctx.clip();

    // 5. Fine bit cell grid + literal "0"/"1" digits when zoomed in closely
    if (cellPx >= 10) {
      this.drawZoomedBitGlyphs(ctx, originX, originY, cellPx, w, h);
    }

    // 6. Near-match subtle drafting corner hints (1 bit away from completing a form)
    if (this.showNearHints && this.gameState === 'playing' && this.nearHints.length > 0) {
      this.drawNearMatchHints(ctx, originX, originY, cellPx);
    }

    // 7. Draw every matched geometric form cleanly onto the 256x256 bitfield!
    this.drawMatchedForms(ctx, originX, originY, cellPx, w, h);

    // 8. Scanline sweep hairline
    if (this.sweepActive && this.sweepY >= 0 && this.sweepY <= GRID_SIZE) {
      const sy = originY + this.sweepY * cellPx;
      const grad = ctx.createLinearGradient(0, sy - 26, 0, sy);
      grad.addColorStop(0, 'rgba(41, 92, 224, 0)');
      grad.addColorStop(1, 'rgba(41, 92, 224, 0.16)');
      ctx.fillStyle = grad;
      ctx.fillRect(originX, sy - 26, boardPx, 26);

      ctx.strokeStyle = this.sweepColor;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(originX, sy);
      ctx.lineTo(originX + boardPx, sy);
      ctx.stroke();
    }

    // 9. Hover bit highlight cell
    if (
      this.gameState === 'playing' &&
      this.pointerInside &&
      this.lastHoverBitX >= 0 &&
      this.lastHoverBitY >= 0
    ) {
      const hx = originX + this.lastHoverBitX * cellPx;
      const hy = originY + this.lastHoverBitY * cellPx;
      ctx.strokeStyle = '#181C22';
      ctx.lineWidth = Math.max(1.25, Math.min(2.5, cellPx * 0.14));
      ctx.strokeRect(hx, hy, cellPx, cellPx);
    }

    // 10. Pulse ring & pooled particles
    if (this.pulseRing) {
      const prog = this.pulseRing.age / 0.45;
      const px = originX + (this.pulseRing.x + 0.5) * cellPx;
      const py = originY + (this.pulseRing.y + 0.5) * cellPx;
      ctx.save();
      ctx.globalAlpha = 1 - prog;
      ctx.strokeStyle = this.pulseRing.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py, (2 + prog * 10) * Math.max(cellPx, 2.2), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      const alpha = 1 - p.life / p.maxLife;
      const px = originX + p.x * cellPx;
      const py = originY + p.y * cellPx;
      const sz = Math.max(2, p.size * Math.min(cellPx * 0.45, 3.2));
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.fillRect(px - sz / 2, py - sz / 2, sz, sz);
      ctx.restore();
    }

    ctx.restore(); // end interior board clip

    // 11. Floating 9x9 Bit-Loupe Magnifier when hovering in overview mode (shows literal 0s and 1s!)
    if (
      this.gameState === 'playing' &&
      this.pointerInside &&
      this.lastHoverBitX >= 0 &&
      this.lastHoverBitY >= 0 &&
      cellPx < 12
    ) {
      this.drawBitLoupe(ctx, w, h);
    }

    ctx.restore();
  }

  private drawCoordinateTicks(
    ctx: CanvasRenderingContext2D,
    originX: number,
    originY: number,
    boardPx: number
  ): void {
    ctx.save();
    ctx.font = '500 10px "JetBrains Mono", monospace';
    ctx.fillStyle = '#736E63';
    ctx.strokeStyle = '#C9C3B6';
    ctx.lineWidth = 1;

    const marks = [0, 64, 128, 192, 256];
    for (const m of marks) {
      const frac = m / GRID_SIZE;
      const tx = originX + frac * boardPx;
      const ty = originY + frac * boardPx;

      // Top horizontal scale
      if (tx >= 20 && tx <= this.width - 20 && originY > 18) {
        ctx.beginPath();
        ctx.moveTo(tx, originY - 5);
        ctx.lineTo(tx, originY);
        ctx.stroke();
        ctx.textAlign = m === 0 ? 'left' : m === 256 ? 'right' : 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText(String(m), tx, originY - 7);
      }

      // Left vertical scale
      if (ty >= 16 && ty <= this.height - 16 && originX > 26) {
        ctx.beginPath();
        ctx.moveTo(originX - 5, ty);
        ctx.lineTo(originX, ty);
        ctx.stroke();
        ctx.textAlign = 'right';
        ctx.textBaseline = m === 0 ? 'top' : m === 256 ? 'bottom' : 'middle';
        ctx.fillText(String(m), originX - 8, ty);
      }
    }
    ctx.restore();
  }

  private drawZoomedBitGlyphs(
    ctx: CanvasRenderingContext2D,
    originX: number,
    originY: number,
    cellPx: number,
    viewW: number,
    viewH: number
  ): void {
    const startX = Math.max(0, Math.floor((0 - originX) / cellPx));
    const endX = Math.min(GRID_SIZE - 1, Math.ceil((viewW - originX) / cellPx));
    const startY = Math.max(0, Math.floor((0 - originY) / cellPx));
    const endY = Math.min(GRID_SIZE - 1, Math.ceil((viewH - originY) / cellPx));

    // Hairline cell grid
    ctx.strokeStyle = 'rgba(24, 28, 34, 0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = startX; x <= endX + 1; x++) {
      const px = Math.round(originX + x * cellPx) + 0.5;
      ctx.moveTo(px, originY + startY * cellPx);
      ctx.lineTo(px, originY + (endY + 1) * cellPx);
    }
    for (let y = startY; y <= endY + 1; y++) {
      const py = Math.round(originY + y * cellPx) + 0.5;
      ctx.moveTo(originX + startX * cellPx, py);
      ctx.lineTo(originX + (endX + 1) * cellPx, py);
    }
    ctx.stroke();

    // Literal 0 and 1 numerals
    const fontSize = Math.max(8, Math.min(15, Math.floor(cellPx * 0.56)));
    ctx.font = `600 ${fontSize}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const grid = this.grid;
    const mask = this.matchedBitMask;

    for (let y = startY; y <= endY; y++) {
      const cy = originY + (y + 0.5) * cellPx;
      const rowBase = y * GRID_SIZE;
      for (let x = startX; x <= endX; x++) {
        const bit = grid[rowBase + x];
        const isMatched = mask[rowBase + x] === 1;
        const cx = originX + (x + 0.5) * cellPx;
        ctx.fillStyle = isMatched ? '#FFFFFF' : bit === 1 ? '#57524A' : '#B5AFA2';
        ctx.fillText(bit === 1 ? '1' : '0', cx, cy + 0.5);
      }
    }
  }

  private drawNearMatchHints(
    ctx: CanvasRenderingContext2D,
    originX: number,
    originY: number,
    cellPx: number
  ): void {
    const pulse = 0.45 + 0.35 * Math.sin(this.elapsed * 4.2);
    ctx.save();
    ctx.lineWidth = Math.max(1, Math.min(1.8, cellPx * 0.14));
    ctx.setLineDash([3, 2]);

    for (let i = 0; i < this.nearHints.length; i++) {
      const h = this.nearHints[i];
      const form = resolveFormDef(h.shapeId, this.customForms);
      if (!form) continue;
      const mx = originX + h.missingBitX * cellPx;
      const my = originY + h.missingBitY * cellPx;

      // Subtle ring on the exact single bit that completes the shape
      ctx.globalAlpha = pulse;
      ctx.strokeStyle = form.color;
      ctx.strokeRect(
        originX + h.x * cellPx,
        originY + h.y * cellPx,
        form.width * cellPx,
        form.height * cellPx
      );

      ctx.setLineDash([]);
      ctx.fillStyle = form.color;
      ctx.globalAlpha = 0.85;
      const r = Math.max(1.8, cellPx * 0.35);
      ctx.beginPath();
      ctx.arc(mx + cellPx * 0.5, my + cellPx * 0.5, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.setLineDash([3, 2]);
    }
    ctx.restore();
  }

  private drawMatchedForms(
    ctx: CanvasRenderingContext2D,
    originX: number,
    originY: number,
    cellPx: number,
    viewW: number,
    viewH: number
  ): void {
    const lineW = Math.max(1.35, Math.min(2.8, cellPx * 0.24));

    for (let i = 0; i < this.matches.length; i++) {
      const m = this.matches[i];
      // If sweep is active, reveal shapes smoothly as the scanline passes them
      if (this.sweepActive && m.y > this.sweepY) {
        continue;
      }

      const x0 = originX + m.x * cellPx;
      const y0 = originY + m.y * cellPx;
      const bw = m.width * cellPx;
      const bh = m.height * cellPx;

      // Frustum cull outside viewport
      if (x0 + bw < -4 || x0 > viewW + 4 || y0 + bh < -4 || y0 > viewH + 4) {
        continue;
      }

      const form = resolveFormDef(m.shapeId, this.customForms);
      if (!form) continue;
      const revealAge = this.sweepActive ? Math.max(0, (this.sweepY - m.y) / 14) : 1;
      const scale = revealAge < 1 ? 0.72 + 0.28 * revealAge : 1;

      ctx.save();
      if (scale < 0.999) {
        const cx = x0 + bw / 2;
        const cy = y0 + bh / 2;
        ctx.translate(cx, cy);
        ctx.scale(scale, scale);
        ctx.translate(-cx, -cy);
      }

      ctx.lineWidth = lineW;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.strokeStyle = form.color;
      ctx.fillStyle = form.fillColor;

      if (form.customGeometry) {
        this.drawCustomGeometricForm(ctx, form.customGeometry, x0, y0, cellPx, form);
      } else {
        this.drawSingleGeometricForm(
          ctx,
          m.shapeId,
          x0,
          y0,
          cellPx,
          form.accentShadeLight,
          form.accentShadeDark
        );
      }
      ctx.restore();
    }
  }

  private drawCustomGeometricForm(
    ctx: CanvasRenderingContext2D,
    geometry: CustomFormGeometry,
    x0: number,
    y0: number,
    c: number,
    form: GeometricFormDef
  ): void {
    const tris = geometry.triangles;
    if (tris.length === 0) return;

    const total = tris.length;
    for (let i = 0; i < total; i++) {
      const t = tris[i];
      // Progressive architectural wash: seed triangle deepest, outward Fibonacci wings lighter
      const frac = total > 1 ? i / (total - 1) : 0;
      const alpha = geometry.kind === 'fibonacci-triangles' ? 0.36 - frac * 0.2 : 0.22;
      ctx.fillStyle = hexToRgba(form.color, Math.max(0.12, alpha));

      ctx.beginPath();
      ctx.moveTo(x0 + t.a.x * c, y0 + t.a.y * c);
      ctx.lineTo(x0 + t.b.x * c, y0 + t.b.y * c);
      ctx.lineTo(x0 + t.c.x * c, y0 + t.c.y * c);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Highlight Fibonacci augmentation spine/spiral arc across outer vertices
    if (geometry.kind === 'fibonacci-triangles' && geometry.spiralPath && geometry.spiralPath.length >= 2) {
      ctx.save();
      ctx.strokeStyle = '#181C22';
      ctx.globalAlpha = 0.65;
      ctx.lineWidth = Math.max(0.85, ctx.lineWidth * 0.62);
      ctx.beginPath();
      ctx.moveTo(x0 + geometry.spiralPath[0].x * c, y0 + geometry.spiralPath[0].y * c);
      for (let i = 1; i < geometry.spiralPath.length; i++) {
        ctx.lineTo(x0 + geometry.spiralPath[i].x * c, y0 + geometry.spiralPath[i].y * c);
      }
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawSingleGeometricForm(
    ctx: CanvasRenderingContext2D,
    shapeId: ShapeId,
    x0: number,
    y0: number,
    c: number,
    shadeLight: string,
    shadeDark: string
  ): void {
    switch (shapeId) {
      case 'triangle': {
        // 5x4 mask: apex (2.5, 0.5), base left (0.5, 3.5), base right (4.5, 3.5)
        ctx.beginPath();
        ctx.moveTo(x0 + 2.5 * c, y0 + 0.45 * c);
        ctx.lineTo(x0 + 4.55 * c, y0 + 3.55 * c);
        ctx.lineTo(x0 + 0.45 * c, y0 + 3.55 * c);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        break;
      }

      case 'cube': {
        // 5x6 isometric cube with 3 shaded 3D faces + crisp edges!
        const topX = x0 + 2.5 * c;
        const topY = y0 + 0.5 * c;
        const rTopX = x0 + 4.5 * c;
        const rTopY = y0 + 2.1 * c;
        const rBotX = x0 + 4.5 * c;
        const rBotY = y0 + 3.9 * c;
        const botX = x0 + 2.5 * c;
        const botY = y0 + 5.5 * c;
        const lBotX = x0 + 0.5 * c;
        const lBotY = y0 + 3.9 * c;
        const lTopX = x0 + 0.5 * c;
        const lTopY = y0 + 2.1 * c;
        const midX = x0 + 2.5 * c;
        const midY = y0 + 3.0 * c;

        // Top face (brightest)
        ctx.fillStyle = shadeLight;
        ctx.beginPath();
        ctx.moveTo(topX, topY);
        ctx.lineTo(rTopX, rTopY);
        ctx.lineTo(midX, midY);
        ctx.lineTo(lTopX, lTopY);
        ctx.closePath();
        ctx.fill();

        // Left face (medium)
        ctx.fillStyle = FORM_BY_ID.cube.fillColor;
        ctx.beginPath();
        ctx.moveTo(lTopX, lTopY);
        ctx.lineTo(midX, midY);
        ctx.lineTo(botX, botY);
        ctx.lineTo(lBotX, lBotY);
        ctx.closePath();
        ctx.fill();

        // Right face (deepest shadow)
        ctx.fillStyle = shadeDark;
        ctx.beginPath();
        ctx.moveTo(midX, midY);
        ctx.lineTo(rTopX, rTopY);
        ctx.lineTo(rBotX, rBotY);
        ctx.lineTo(botX, botY);
        ctx.closePath();
        ctx.fill();

        // Outer isometric hexagon + inner Y-edges
        ctx.beginPath();
        ctx.moveTo(topX, topY);
        ctx.lineTo(rTopX, rTopY);
        ctx.lineTo(rBotX, rBotY);
        ctx.lineTo(botX, botY);
        ctx.lineTo(lBotX, lBotY);
        ctx.lineTo(lTopX, lTopY);
        ctx.closePath();
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(lTopX, lTopY);
        ctx.lineTo(midX, midY);
        ctx.lineTo(rTopX, rTopY);
        ctx.moveTo(midX, midY);
        ctx.lineTo(botX, botY);
        ctx.stroke();
        break;
      }

      case 'square': {
        // 4x4 frame
        ctx.beginPath();
        ctx.rect(x0 + 0.5 * c, y0 + 0.5 * c, 3.0 * c, 3.0 * c);
        ctx.fill();
        ctx.stroke();
        break;
      }

      case 'diamond': {
        // 7x7 rhombus
        ctx.beginPath();
        ctx.moveTo(x0 + 3.5 * c, y0 + 0.45 * c);
        ctx.lineTo(x0 + 6.55 * c, y0 + 3.5 * c);
        ctx.lineTo(x0 + 3.5 * c, y0 + 6.55 * c);
        ctx.lineTo(x0 + 0.45 * c, y0 + 3.5 * c);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        break;
      }

      case 'hexagon': {
        // 7x5 pointy-side hexagon
        ctx.beginPath();
        ctx.moveTo(x0 + 2.0 * c, y0 + 0.5 * c);
        ctx.lineTo(x0 + 5.0 * c, y0 + 0.5 * c);
        ctx.lineTo(x0 + 6.5 * c, y0 + 2.5 * c);
        ctx.lineTo(x0 + 5.0 * c, y0 + 4.5 * c);
        ctx.lineTo(x0 + 2.0 * c, y0 + 4.5 * c);
        ctx.lineTo(x0 + 0.5 * c, y0 + 2.5 * c);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        break;
      }

      case 'circle': {
        // 6x6 ring
        ctx.beginPath();
        ctx.arc(x0 + 3.0 * c, y0 + 3.0 * c, 2.55 * c, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        break;
      }

      case 'cross': {
        // 5x5 architectural reticle
        const cx = x0 + 2.5 * c;
        const cy = y0 + 2.5 * c;
        const arm = 2.05 * c;
        ctx.beginPath();
        ctx.moveTo(cx, cy - arm);
        ctx.lineTo(cx, cy + arm);
        ctx.moveTo(cx - arm, cy);
        ctx.lineTo(cx + arm, cy);
        ctx.stroke();
        break;
      }

      // --- 3D Polyhedra ---
      case 'tetrahedron': {
        // 5x5 3D shaded tetrahedron
        const apexX = x0 + 2.5 * c;
        const apexY = y0 + 0.45 * c;
        const leftX = x0 + 0.45 * c;
        const leftY = y0 + 3.4 * c;
        const rightX = x0 + 4.55 * c;
        const rightY = y0 + 3.4 * c;
        const frontX = x0 + 2.5 * c;
        const frontY = y0 + 4.55 * c;

        // Left visible face
        ctx.fillStyle = shadeLight;
        ctx.beginPath();
        ctx.moveTo(apexX, apexY);
        ctx.lineTo(frontX, frontY);
        ctx.lineTo(leftX, leftY);
        ctx.closePath();
        ctx.fill();

        // Right shaded face
        ctx.fillStyle = shadeDark;
        ctx.beginPath();
        ctx.moveTo(apexX, apexY);
        ctx.lineTo(rightX, rightY);
        ctx.lineTo(frontX, frontY);
        ctx.closePath();
        ctx.fill();

        // Outer silhouette + front ridge
        ctx.beginPath();
        ctx.moveTo(apexX, apexY);
        ctx.lineTo(rightX, rightY);
        ctx.lineTo(frontX, frontY);
        ctx.lineTo(leftX, leftY);
        ctx.closePath();
        ctx.moveTo(apexX, apexY);
        ctx.lineTo(frontX, frontY);
        ctx.stroke();

        // Subtle dashed back edge for 3D depth
        ctx.save();
        ctx.globalAlpha = 0.55;
        ctx.lineWidth = Math.max(0.7, ctx.lineWidth * 0.65);
        ctx.beginPath();
        ctx.moveTo(leftX, leftY);
        ctx.lineTo(rightX, rightY);
        ctx.stroke();
        ctx.restore();
        break;
      }

      case 'octahedron': {
        // 7x7 isometric 3D octahedron (4 shaded triangular faces)
        const topX = x0 + 3.5 * c;
        const topY = y0 + 0.45 * c;
        const botX = x0 + 3.5 * c;
        const botY = y0 + 6.55 * c;
        const leftX = x0 + 0.45 * c;
        const leftY = y0 + 3.5 * c;
        const rightX = x0 + 6.55 * c;
        const rightY = y0 + 3.5 * c;
        const midX = x0 + 3.5 * c;
        const midY = y0 + 4.25 * c;

        // Upper-left light face
        ctx.fillStyle = shadeLight;
        ctx.beginPath();
        ctx.moveTo(topX, topY);
        ctx.lineTo(midX, midY);
        ctx.lineTo(leftX, leftY);
        ctx.closePath();
        ctx.fill();

        // Upper-right medium face
        ctx.fillStyle = FORM_BY_ID.octahedron.fillColor;
        ctx.beginPath();
        ctx.moveTo(topX, topY);
        ctx.lineTo(rightX, rightY);
        ctx.lineTo(midX, midY);
        ctx.closePath();
        ctx.fill();

        // Lower faces (deeper shade)
        ctx.fillStyle = shadeDark;
        ctx.beginPath();
        ctx.moveTo(leftX, leftY);
        ctx.lineTo(midX, midY);
        ctx.lineTo(rightX, rightY);
        ctx.lineTo(botX, botY);
        ctx.closePath();
        ctx.fill();

        // Outer diamond + interior 3D ridges
        ctx.beginPath();
        ctx.moveTo(topX, topY);
        ctx.lineTo(rightX, rightY);
        ctx.lineTo(botX, botY);
        ctx.lineTo(leftX, leftY);
        ctx.closePath();
        ctx.moveTo(leftX, leftY);
        ctx.lineTo(midX, midY);
        ctx.lineTo(rightX, rightY);
        ctx.moveTo(topX, topY);
        ctx.lineTo(midX, midY);
        ctx.lineTo(botX, botY);
        ctx.stroke();
        break;
      }

      case 'prism': {
        // 6x4 extruded 3D triangular prism
        const fTopX = x0 + 1.5 * c;
        const fTopY = y0 + 0.55 * c;
        const fLeftX = x0 + 0.45 * c;
        const fLeftY = y0 + 3.45 * c;
        const fRightX = x0 + 2.85 * c;
        const fRightY = y0 + 3.45 * c;
        const bTopX = x0 + 4.45 * c;
        const bTopY = y0 + 0.55 * c;
        const bRightX = x0 + 5.55 * c;
        const bRightY = y0 + 3.05 * c;

        // Sloped top-right extruded face
        ctx.fillStyle = shadeLight;
        ctx.beginPath();
        ctx.moveTo(fTopX, fTopY);
        ctx.lineTo(bTopX, bTopY);
        ctx.lineTo(bRightX, bRightY);
        ctx.lineTo(fRightX, fRightY);
        ctx.closePath();
        ctx.fill();

        // Front triangle face
        ctx.fillStyle = shadeDark;
        ctx.beginPath();
        ctx.moveTo(fTopX, fTopY);
        ctx.lineTo(fRightX, fRightY);
        ctx.lineTo(fLeftX, fLeftY);
        ctx.closePath();
        ctx.fill();

        // Crisp edges
        ctx.beginPath();
        ctx.moveTo(fTopX, fTopY);
        ctx.lineTo(fRightX, fRightY);
        ctx.lineTo(fLeftX, fLeftY);
        ctx.closePath();
        ctx.moveTo(fTopX, fTopY);
        ctx.lineTo(bTopX, bTopY);
        ctx.lineTo(bRightX, bRightY);
        ctx.lineTo(fRightX, fRightY);
        ctx.stroke();
        break;
      }

      // --- 4D Polychora ---
      case 'tesseract': {
        // 7x7 4D Tesseract (Schlegel cube-in-cube + 4 hyperspace struts)
        const ox = x0 + 0.55 * c;
        const oy = y0 + 0.55 * c;
        const ow = 5.9 * c;
        const ix = x0 + 2.15 * c;
        const iy = y0 + 2.15 * c;
        const iw = 2.7 * c;

        // Outer translucent 4D cell
        ctx.fillStyle = shadeLight;
        ctx.fillRect(ox, oy, ow, ow);

        // Inner core cube
        ctx.fillStyle = shadeDark;
        ctx.fillRect(ix, iy, iw, iw);

        // Outer & inner frames + 4 hyperspace corner connectors
        ctx.strokeRect(ox, oy, ow, ow);
        ctx.strokeRect(ix, iy, iw, iw);

        ctx.beginPath();
        ctx.moveTo(ox, oy);
        ctx.lineTo(ix, iy);
        ctx.moveTo(ox + ow, oy);
        ctx.lineTo(ix + iw, iy);
        ctx.moveTo(ox + ow, oy + ow);
        ctx.lineTo(ix + iw, iy + iw);
        ctx.moveTo(ox, oy + ow);
        ctx.lineTo(ix, iy + iw);
        ctx.stroke();
        break;
      }

      case 'pentachoron': {
        // 7x7 4D 5-Cell (complete graph K5: pentagon + inscribed pentagram)
        const cx = x0 + 3.5 * c;
        const cy = y0 + 3.65 * c;
        const r = 3.05 * c;
        const pts = this.regularPolygon(cx, cy, r, 5, -Math.PI / 2);

        this.fillPolygon(ctx, pts);
        // Internal star chords (step 2)
        ctx.save();
        ctx.lineWidth = Math.max(0.85, ctx.lineWidth * 0.72);
        ctx.beginPath();
        for (let i = 0; i < 5; i++) {
          const next = pts[(i + 2) % 5];
          ctx.moveTo(pts[i].x, pts[i].y);
          ctx.lineTo(next.x, next.y);
        }
        ctx.stroke();
        ctx.restore();
        this.strokePolygon(ctx, pts);
        break;
      }

      case 'hexadecachoron': {
        // 7x7 4D 16-Cell (B4 Coxeter octagon + dual inscribed squares + axes)
        const cx = x0 + 3.5 * c;
        const cy = y0 + 3.5 * c;
        const r = 3.05 * c;
        const pts = this.regularPolygon(cx, cy, r, 8, Math.PI / 8);

        this.fillPolygon(ctx, pts);
        ctx.save();
        ctx.lineWidth = Math.max(0.8, ctx.lineWidth * 0.68);
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          // Step 2 (two inscribed squares) & step 3 chords
          const p2 = pts[(i + 2) % 8];
          ctx.moveTo(pts[i].x, pts[i].y);
          ctx.lineTo(p2.x, p2.y);
        }
        for (let i = 0; i < 4; i++) {
          const opp = pts[i + 4];
          ctx.moveTo(pts[i].x, pts[i].y);
          ctx.lineTo(opp.x, opp.y);
        }
        ctx.stroke();
        ctx.restore();
        this.strokePolygon(ctx, pts);
        break;
      }

      // --- 5D Polyterons ---
      case 'penteract': {
        // 9x9 5D Penteract (B5 decagonal Petrie projection: outer 10-gon + inner 10-gon + 5D star web)
        const cx = x0 + 4.5 * c;
        const cy = y0 + 4.5 * c;
        const outer = this.regularPolygon(cx, cy, 4.05 * c, 10, -Math.PI / 2);
        const inner = this.regularPolygon(cx, cy, 2.05 * c, 10, -Math.PI / 2 + Math.PI / 10);

        this.fillPolygon(ctx, outer);
        ctx.fillStyle = shadeDark;
        this.fillPolygon(ctx, inner);

        ctx.save();
        ctx.lineWidth = Math.max(0.75, ctx.lineWidth * 0.62);
        ctx.beginPath();
        for (let i = 0; i < 10; i++) {
          ctx.moveTo(outer[i].x, outer[i].y);
          ctx.lineTo(inner[i].x, inner[i].y);
          ctx.moveTo(outer[i].x, outer[i].y);
          ctx.lineTo(inner[(i + 9) % 10].x, inner[(i + 9) % 10].y);
        }
        for (let i = 0; i < 5; i++) {
          ctx.moveTo(inner[i * 2].x, inner[i * 2].y);
          ctx.lineTo(inner[((i * 2 + 4) % 10)].x, inner[((i * 2 + 4) % 10)].y);
        }
        ctx.stroke();
        ctx.restore();

        this.strokePolygon(ctx, inner);
        this.strokePolygon(ctx, outer);
        break;
      }

      case 'hexateron': {
        // 7x7 5D 5-Simplex (complete graph K6 on regular hexagon)
        const cx = x0 + 3.5 * c;
        const cy = y0 + 3.5 * c;
        const pts = this.regularPolygon(cx, cy, 3.05 * c, 6, -Math.PI / 2);

        this.fillPolygon(ctx, pts);
        ctx.save();
        ctx.lineWidth = Math.max(0.78, ctx.lineWidth * 0.65);
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          for (let j = i + 2; j < 6; j++) {
            if (i === 0 && j === 5) continue;
            ctx.moveTo(pts[i].x, pts[i].y);
            ctx.lineTo(pts[j].x, pts[j].y);
          }
        }
        ctx.stroke();
        ctx.restore();
        this.strokePolygon(ctx, pts);
        break;
      }

      // --- 6D Polypetons ---
      case 'hexeract': {
        // 9x9 6D Hexeract (B6 dodecagonal Coxeter projection: 12-gon + inner 6-gon core + 12 spokes)
        const cx = x0 + 4.5 * c;
        const cy = y0 + 4.5 * c;
        const outer = this.regularPolygon(cx, cy, 4.05 * c, 12, Math.PI / 12);
        const mid = this.regularPolygon(cx, cy, 2.35 * c, 12, Math.PI / 12);
        const core = this.regularPolygon(cx, cy, 1.15 * c, 6, 0);

        this.fillPolygon(ctx, outer);
        ctx.fillStyle = shadeDark;
        this.fillPolygon(ctx, core);

        ctx.save();
        ctx.lineWidth = Math.max(0.7, ctx.lineWidth * 0.58);
        ctx.beginPath();
        for (let i = 0; i < 12; i++) {
          ctx.moveTo(outer[i].x, outer[i].y);
          ctx.lineTo(mid[i].x, mid[i].y);
          ctx.moveTo(mid[i].x, mid[i].y);
          ctx.lineTo(outer[(i + 2) % 12].x, outer[(i + 2) % 12].y);
          ctx.moveTo(mid[i].x, mid[i].y);
          ctx.lineTo(core[Math.floor(i / 2) % 6].x, core[Math.floor(i / 2) % 6].y);
        }
        ctx.stroke();
        ctx.restore();

        this.strokePolygon(ctx, core);
        this.strokePolygon(ctx, outer);
        break;
      }

      case 'hexacross': {
        // 9x9 6D 6-Orthoplex (12-gon + interwoven step-3 & step-5 dodecagram chords)
        const cx = x0 + 4.5 * c;
        const cy = y0 + 4.5 * c;
        const pts = this.regularPolygon(cx, cy, 4.05 * c, 12, Math.PI / 12);

        this.fillPolygon(ctx, pts);
        ctx.save();
        ctx.lineWidth = Math.max(0.68, ctx.lineWidth * 0.55);
        ctx.beginPath();
        for (let i = 0; i < 12; i++) {
          const p3 = pts[(i + 3) % 12];
          const p5 = pts[(i + 5) % 12];
          ctx.moveTo(pts[i].x, pts[i].y);
          ctx.lineTo(p3.x, p3.y);
          ctx.moveTo(pts[i].x, pts[i].y);
          ctx.lineTo(p5.x, p5.y);
        }
        ctx.stroke();
        ctx.restore();
        this.strokePolygon(ctx, pts);
        break;
      }

      // --- 7D Polyzettons ---
      case 'hepteract': {
        // 9x9 7D Hepteract (B7 14-gon Coxeter projection + dual 7-fold nested star rings)
        const cx = x0 + 4.5 * c;
        const cy = y0 + 4.5 * c;
        const outer = this.regularPolygon(cx, cy, 4.1 * c, 14, -Math.PI / 2);
        const inner = this.regularPolygon(cx, cy, 2.25 * c, 7, -Math.PI / 2);
        const core = this.regularPolygon(cx, cy, 1.0 * c, 7, -Math.PI / 2 + Math.PI / 7);

        this.fillPolygon(ctx, outer);
        ctx.fillStyle = shadeDark;
        this.fillPolygon(ctx, core);

        ctx.save();
        ctx.lineWidth = Math.max(0.68, ctx.lineWidth * 0.55);
        ctx.beginPath();
        for (let i = 0; i < 14; i++) {
          const targetInner = inner[Math.floor(i / 2) % 7];
          const nextInner = inner[(Math.floor(i / 2) + 1) % 7];
          ctx.moveTo(outer[i].x, outer[i].y);
          ctx.lineTo(targetInner.x, targetInner.y);
          if (i % 2 === 1) {
            ctx.moveTo(outer[i].x, outer[i].y);
            ctx.lineTo(nextInner.x, nextInner.y);
          }
        }
        // Heptagram star chords on inner ring (step 2 & step 3)
        for (let i = 0; i < 7; i++) {
          ctx.moveTo(inner[i].x, inner[i].y);
          ctx.lineTo(inner[(i + 2) % 7].x, inner[(i + 2) % 7].y);
          ctx.moveTo(inner[i].x, inner[i].y);
          ctx.lineTo(core[i].x, core[i].y);
        }
        ctx.stroke();
        ctx.restore();

        this.strokePolygon(ctx, core);
        this.strokePolygon(ctx, outer);
        break;
      }

      case 'octazetton': {
        // 9x9 7D 7-Simplex (complete graph K8: all 8 vertices joined pairwise = 28 edges)
        const cx = x0 + 4.5 * c;
        const cy = y0 + 4.5 * c;
        const pts = this.regularPolygon(cx, cy, 4.05 * c, 8, Math.PI / 8);

        this.fillPolygon(ctx, pts);
        ctx.save();
        ctx.lineWidth = Math.max(0.65, ctx.lineWidth * 0.52);
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          for (let j = i + 2; j < 8; j++) {
            if (i === 0 && j === 7) continue;
            ctx.moveTo(pts[i].x, pts[i].y);
            ctx.lineTo(pts[j].x, pts[j].y);
          }
        }
        ctx.stroke();
        ctx.restore();
        this.strokePolygon(ctx, pts);
        break;
      }

      // --- Mythic / Fantasy / Impossible Geometry ---
      case 'penrose-tribar': {
        // 7x7 impossible Penrose triangle with 3 cyclically shaded interwoven beams
        const cx = x0 + 3.5 * c;
        const cy = y0 + 3.85 * c;
        const R = 3.25 * c;
        const rIn = 1.25 * c;
        const outer = this.regularPolygon(cx, cy, R, 3, -Math.PI / 2);
        const inner = this.regularPolygon(cx, cy, rIn, 3, -Math.PI / 2);
        const fills = [shadeLight, FORM_BY_ID['penrose-tribar'].fillColor, shadeDark];

        for (let i = 0; i < 3; i++) {
          const a = outer[i];
          const b = outer[(i + 1) % 3];
          const midAB = { x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 };
          const cIn = inner[(i + 1) % 3];
          const dIn = inner[i];
          const prevOut = outer[(i + 2) % 3];
          const corner = { x: a.x * 0.78 + prevOut.x * 0.22, y: a.y * 0.78 + prevOut.y * 0.22 };

          ctx.fillStyle = fills[i];
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(midAB.x, midAB.y);
          ctx.lineTo(cIn.x, cIn.y);
          ctx.lineTo(dIn.x, dIn.y);
          ctx.lineTo(corner.x, corner.y);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
        break;
      }

      case 'klein-portal': {
        // 7x7 non-orientable Klein figure-8 self-immersion manifold
        const cx = x0 + 3.5 * c;
        const cy = y0 + 3.5 * c;

        // Upper & lower twisted lobes
        ctx.fillStyle = shadeLight;
        ctx.beginPath();
        ctx.ellipse(cx, cy - 1.55 * c, 2.35 * c, 1.55 * c, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = shadeDark;
        ctx.beginPath();
        ctx.ellipse(cx, cy + 1.55 * c, 2.35 * c, 1.55 * c, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Self-intersection throat loop (inside-out transition)
        ctx.save();
        ctx.lineWidth = Math.max(0.85, ctx.lineWidth * 0.78);
        ctx.beginPath();
        ctx.moveTo(cx - 1.9 * c, cy - 1.2 * c);
        ctx.bezierCurveTo(cx - 0.3 * c, cy - 0.1 * c, cx + 0.3 * c, cy + 0.1 * c, cx + 1.9 * c, cy + 1.2 * c);
        ctx.moveTo(cx + 1.9 * c, cy - 1.2 * c);
        ctx.bezierCurveTo(cx + 0.3 * c, cy - 0.1 * c, cx - 0.3 * c, cy + 0.1 * c, cx - 1.9 * c, cy + 1.2 * c);
        ctx.stroke();

        // Center immersion portal ring
        ctx.fillStyle = '#F7F5F0';
        ctx.beginPath();
        ctx.arc(cx, cy, 0.72 * c, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
        break;
      }

      case 'hyperbolic-eye': {
        // 7x7 Poincare disk (K < 0) with 4 inward-curving hyperbolic geodesics + iris singularity
        const cx = x0 + 3.5 * c;
        const cy = y0 + 3.5 * c;
        const r = 3.05 * c;

        // Horizon disk
        ctx.fillStyle = shadeLight;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // 4 inward-curving hyperbolic geodesic arcs
        const cardinals = [
          { x: cx, y: cy - r },
          { x: cx + r, y: cy },
          { x: cx, y: cy + r },
          { x: cx - r, y: cy },
        ];
        ctx.fillStyle = shadeDark;
        ctx.beginPath();
        ctx.moveTo(cardinals[0].x, cardinals[0].y);
        for (let i = 0; i < 4; i++) {
          const next = cardinals[(i + 1) % 4];
          ctx.quadraticCurveTo(cx, cy, next.x, next.y);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Central non-Euclidean pupil
        ctx.fillStyle = FORM_BY_ID['hyperbolic-eye'].color;
        ctx.beginPath();
        ctx.arc(cx, cy, 0.72 * c, 0, Math.PI * 2);
        ctx.fill();
        break;
      }

      case 'chrono-spiral': {
        // 7x7 dual-arm logarithmic temporal vortex + central phase diamond
        const cx = x0 + 3.5 * c;
        const cy = y0 + 3.5 * c;

        ctx.fillStyle = shadeLight;
        ctx.beginPath();
        ctx.arc(cx, cy, 2.95 * c, 0, Math.PI * 2);
        ctx.fill();

        // Dual counter-phased logarithmic arms
        for (let arm = 0; arm < 2; arm++) {
          const baseAngle = arm * Math.PI;
          ctx.beginPath();
          for (let s = 0; s <= 18; s++) {
            const t = s / 18;
            const ang = baseAngle + t * Math.PI * 2.15;
            const rad = (0.45 + t * 2.65) * c;
            const px = cx + Math.cos(ang) * rad;
            const py = cy + Math.sin(ang) * rad;
            if (s === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.stroke();
        }

        // Temporal singularity core
        ctx.fillStyle = shadeDark;
        ctx.beginPath();
        ctx.moveTo(cx, cy - 0.95 * c);
        ctx.lineTo(cx + 0.95 * c, cy);
        ctx.lineTo(cx, cy + 0.95 * c);
        ctx.lineTo(cx - 0.95 * c, cy);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        break;
      }

      case 'phase-rift': {
        // 7x6 twin phase-shifted concave astroid shards connected by a space-jump rift
        const drawAstroid = (ax: number, ay: number, r: number, fill: string) => {
          ctx.fillStyle = fill;
          ctx.beginPath();
          ctx.moveTo(ax, ay - r);
          ctx.quadraticCurveTo(ax, ay, ax + r, ay);
          ctx.quadraticCurveTo(ax, ay, ax, ay + r);
          ctx.quadraticCurveTo(ax, ay, ax - r, ay);
          ctx.quadraticCurveTo(ax, ay, ax, ay - r);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        };

        const p1 = { x: x0 + 2.35 * c, y: y0 + 2.25 * c };
        const p2 = { x: x0 + 4.65 * c, y: y0 + 3.75 * c };

        // Folded space-jump tether
        ctx.save();
        ctx.setLineDash([Math.max(1.5, c * 0.35), Math.max(1.2, c * 0.25)]);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
        ctx.restore();

        drawAstroid(p1.x, p1.y, 1.95 * c, shadeLight);
        drawAstroid(p2.x, p2.y, 1.95 * c, shadeDark);
        break;
      }

      case 'aether-sigil': {
        // 7x7 arcane astrolabe: outer ring + counter-rotated star triangles + inner core
        const cx = x0 + 3.5 * c;
        const cy = y0 + 3.5 * c;
        const rOut = 3.05 * c;
        const rIn = 1.65 * c;

        ctx.fillStyle = shadeLight;
        ctx.beginPath();
        ctx.arc(cx, cy, rOut, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        const triUp = this.regularPolygon(cx, cy, rOut * 0.92, 3, -Math.PI / 2);
        const triDn = this.regularPolygon(cx, cy, rOut * 0.92, 3, Math.PI / 2);
        ctx.save();
        ctx.lineWidth = Math.max(0.85, ctx.lineWidth * 0.76);
        this.strokePolygon(ctx, triUp);
        this.strokePolygon(ctx, triDn);
        ctx.restore();

        ctx.fillStyle = shadeDark;
        ctx.beginPath();
        ctx.arc(cx, cy, rIn * 0.65, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        break;
      }
    }
  }

  private regularPolygon(
    cx: number,
    cy: number,
    r: number,
    sides: number,
    startAngle: number
  ): Array<{ x: number; y: number }> {
    const pts: Array<{ x: number; y: number }> = [];
    for (let i = 0; i < sides; i++) {
      const a = startAngle + (Math.PI * 2 * i) / sides;
      pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
    }
    return pts;
  }

  private fillPolygon(ctx: CanvasRenderingContext2D, pts: Array<{ x: number; y: number }>): void {
    if (pts.length < 3) return;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i].x, pts[i].y);
    }
    ctx.closePath();
    ctx.fill();
  }

  private strokePolygon(ctx: CanvasRenderingContext2D, pts: Array<{ x: number; y: number }>): void {
    if (pts.length < 3) return;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i].x, pts[i].y);
    }
    ctx.closePath();
    ctx.stroke();
  }

  private drawBitLoupe(ctx: CanvasRenderingContext2D, viewW: number, viewH: number): void {
    const cells = 9;
    const half = 4;
    const cellSz = 16;
    const pad = 8;
    const headerH = 22;
    const boxW = cells * cellSz + pad * 2;
    const boxH = cells * cellSz + pad * 2 + headerH;

    // Position offset away from cursor and strictly clear of top/bottom HUD strips
    const minY = this.topInset + 10;
    const maxY = viewH - this.bottomInset - boxH - 10;
    let lx = this.pointerCssX + 22;
    let ly = this.pointerCssY - boxH - 18;
    if (lx + boxW > viewW - 14) lx = this.pointerCssX - boxW - 22;
    if (ly < minY) ly = this.pointerCssY + 22;
    if (ly > maxY) ly = Math.max(minY, maxY);

    ctx.save();
    // Crisp zero-blur architectural drop shadow + solid panel
    const r = 8;
    ctx.fillStyle = 'rgba(24, 28, 34, 0.12)';
    ctx.beginPath();
    ctx.roundRect(lx + 3, ly + 4, boxW, boxH, r);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#C7C1B4';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(lx, ly, boxW, boxH, r);
    ctx.fill();
    ctx.stroke();

    // Header row inside loupe
    const cxBit = this.lastHoverBitX;
    const cyBit = this.lastHoverBitY;
    const centerVal = this.grid[cyBit * GRID_SIZE + cxBit];
    const hoverShape = this.findMatchAtBit(cxBit, cyBit);
    const hoverForm = hoverShape ? resolveFormDef(hoverShape, this.customForms) : undefined;
    const activeColor = hoverForm ? hoverForm.color : '#1D222B';

    ctx.font = '600 10px "JetBrains Mono", monospace';
    ctx.fillStyle = '#4B473F';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(`(${cxBit}, ${cyBit})`, lx + pad, ly + headerH / 2 + 2);

    ctx.textAlign = 'right';
    ctx.fillStyle = hoverForm ? activeColor : centerVal === 1 ? '#181C22' : '#736E63';
    ctx.fillText(
      hoverForm
        ? `${hoverForm.dimension} ${hoverForm.name.toUpperCase()}`
        : `BIT ${centerVal}`,
      lx + boxW - pad,
      ly + headerH / 2 + 2
    );

    // 9x9 magnified binary cells
    const gridOriginX = lx + pad;
    const gridOriginY = ly + headerH + 4;
    ctx.font = '600 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let dy = -half; dy <= half; dy++) {
      for (let dx = -half; dx <= half; dx++) {
        const bx = cxBit + dx;
        const by = cyBit + dy;
        const rx = gridOriginX + (dx + half) * cellSz;
        const ry = gridOriginY + (dy + half) * cellSz;

        if (bx < 0 || bx >= GRID_SIZE || by < 0 || by >= GRID_SIZE) {
          ctx.fillStyle = '#EFECE4';
          ctx.fillRect(rx, ry, cellSz, cellSz);
          continue;
        }

        const idx = by * GRID_SIZE + bx;
        const bit = this.grid[idx];
        const isMatched = this.matchedBitMask[idx] === 1;

        ctx.fillStyle = isMatched ? activeColor : bit === 1 ? '#DCD7CC' : '#F7F5F0';
        ctx.fillRect(rx, ry, cellSz, cellSz);

        ctx.strokeStyle = 'rgba(24, 28, 34, 0.08)';
        ctx.lineWidth = 0.5;
        ctx.strokeRect(rx, ry, cellSz, cellSz);

        ctx.fillStyle = isMatched ? '#FFFFFF' : bit === 1 ? '#2A2F38' : '#A6A095';
        ctx.fillText(bit === 1 ? '1' : '0', rx + cellSz / 2, ry + cellSz / 2 + 0.5);
      }
    }

    // Center reticle box
    ctx.strokeStyle = '#295CE0';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(
      gridOriginX + half * cellSz,
      gridOriginY + half * cellSz,
      cellSz,
      cellSz
    );

    ctx.restore();
  }
}
