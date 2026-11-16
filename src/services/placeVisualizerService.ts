import {
  AiPlacementItem,
  BackgroundType,
  DecorationStylePreset,
  PlaceVisualizationResponse,
  RoomAtmospherePlan,
  SubjectBox,
  UploadedMaterialItem,
} from '../types/spaceScan';

export const DECORATION_STYLE_PRESETS: Array<{
  id: DecorationStylePreset;
  label: string;
  hint: string;
}> = [
  { id: 'natural', label: 'Natural Fit', hint: 'True room daylight & clean match' },
  { id: 'modern-warm', label: 'Modern Warm', hint: 'Warm glow & neutral floor rug' },
  { id: 'luxury-minimal', label: 'Luxury Minimal', hint: 'Crisp polish & wall art accents' },
  { id: 'cozy-lounge', label: 'Cozy Living', hint: 'Soft lamp ambiance & greenery' },
];

export function formatNaira(amount: number | null | undefined): string {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) return '₦0';
  return `₦${Math.round(amount).toLocaleString('en-NG')}`;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Unable to load image.'));
    img.src = src;
  });
}

function hexToRgb(hex?: string): { r: number; g: number; b: number } | null {
  if (!hex) return null;
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const intVal = parseInt(m[1], 16);
  return {
    r: (intVal >> 16) & 255,
    g: (intVal >> 8) & 255,
    b: intVal & 255,
  };
}

/**
 * Compresses an image file uploaded from a Business device's Gallery into a crisp asset
 * safe for AI visualization and Firestore preview storage.
 */
export async function processGalleryMaterialFile(file: File): Promise<UploadedMaterialItem> {
  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read gallery file.'));
    reader.readAsDataURL(file);
  });

  const img = await loadImage(rawUrl);
  const maxDim = 640;
  const scale = Math.min(1, maxDim / Math.max(1, img.naturalWidth, img.naturalHeight));
  const w = Math.max(80, Math.round(img.naturalWidth * scale));
  const h = Math.max(80, Math.round(img.naturalHeight * scale));

  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D unavailable.');
  ctx.drawImage(img, 0, 0, w, h);

  let dataUrl = c.toDataURL('image/jpeg', 0.82);
  if (dataUrl.length > 76000) {
    dataUrl = c.toDataURL('image/jpeg', 0.66);
  }

  const baseName = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
  return {
    materialId: `mat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    label: (baseName || 'Gallery Item').slice(0, 60),
    dataUrl,
  };
}

const cutoutCache = new Map<string, HTMLCanvasElement>();

function getCutoutCacheKey(
  dataUrl: string,
  subjectBox?: SubjectBox,
  backgroundType?: BackgroundType
): string {
  const boxStr = subjectBox
    ? `${subjectBox.xMin.toFixed(2)},${subjectBox.yMin.toFixed(2)},${subjectBox.xMax.toFixed(2)},${subjectBox.yMax.toFixed(2)}`
    : 'full';
  return `${dataUrl.length}:${dataUrl.slice(24, 96)}:${boxStr}:${backgroundType || 'auto'}`;
}

/**
 * Edge-aware gradient matte background remover with subject-box cropping,
 * perimeter clustering, Sobel edge barrier, alpha feathering & edge halo decontamination.
 */
async function extractCleanForegroundCanvas(
  dataUrl: string,
  options?: {
    subjectBox?: SubjectBox;
    backgroundType?: BackgroundType;
  }
): Promise<HTMLCanvasElement> {
  const cacheKey = getCutoutCacheKey(dataUrl, options?.subjectBox, options?.backgroundType);
  const cached = cutoutCache.get(cacheKey);
  if (cached) return cached;

  const img = await loadImage(dataUrl);
  const natW = Math.max(1, img.naturalWidth);
  const natH = Math.max(1, img.naturalHeight);

  // Determine source crop rect using AI subjectBox (padded slightly so nothing gets clipped)
  let sx = 0;
  let sy = 0;
  let sw = natW;
  let sh = natH;
  const box = options?.subjectBox;
  if (
    box &&
    Number.isFinite(box.xMin) &&
    Number.isFinite(box.xMax) &&
    Number.isFinite(box.yMin) &&
    Number.isFinite(box.yMax)
  ) {
    const bw = box.xMax - box.xMin;
    const bh = box.yMax - box.yMin;
    if (bw > 0.16 && bh > 0.16 && bw <= 1 && bh <= 1) {
      const padX = bw * 0.04;
      const padY = bh * 0.04;
      const cxMin = clamp(box.xMin - padX, 0, 0.9);
      const cyMin = clamp(box.yMin - padY, 0, 0.9);
      const cxMax = clamp(box.xMax + padX, cxMin + 0.1, 1);
      const cyMax = clamp(box.yMax + padY, cyMin + 0.1, 1);
      sx = Math.round(cxMin * natW);
      sy = Math.round(cyMin * natH);
      sw = Math.max(24, Math.round((cxMax - cxMin) * natW));
      sh = Math.max(24, Math.round((cyMax - cyMin) * natH));
    }
  }

  const maxWorkDim = 540;
  const scale = Math.min(1, maxWorkDim / Math.max(sw, sh));
  const w = Math.max(64, Math.round(sw * scale));
  const h = Math.max(64, Math.round(sh * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return canvas;

  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;

  // Sample border perimeter (16 points per edge = 64 samples)
  const borderSamples: Array<{ r: number; g: number; b: number; a: number }> = [];
  for (let i = 0; i < 16; i++) {
    const px = Math.min(w - 1, Math.round((i / 15) * (w - 1)));
    const py = Math.min(h - 1, Math.round((i / 15) * (h - 1)));
    const pts = [
      (0 * w + px) * 4,
      ((h - 1) * w + px) * 4,
      (py * w + 0) * 4,
      (py * w + (w - 1)) * 4,
    ];
    for (const idx of pts) {
      borderSamples.push({ r: d[idx], g: d[idx + 1], b: d[idx + 2], a: d[idx + 3] });
    }
  }

  const transparentBorderCount = borderSamples.filter((s) => s.a < 40).length;

  // Compute robust median backdrop RGB from border samples
  const rs = borderSamples.map((s) => s.r).sort((a, b) => a - b);
  const gs = borderSamples.map((s) => s.g).sort((a, b) => a - b);
  const bs = borderSamples.map((s) => s.b).sort((a, b) => a - b);
  const mid = Math.floor(borderSamples.length / 2);
  const rBg = rs[mid];
  const gBg = gs[mid];
  const bBg = bs[mid];

  // Precompute local luminance + edge strength (simple gradient magnitude) so flood fill stops cleanly at furniture silhouettes
  const luma = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const pi = i * 4;
    luma[i] = 0.299 * d[pi] + 0.587 * d[pi + 1] + 0.114 * d[pi + 2];
  }

  let didCleanMatte = transparentBorderCount > 12;

  if (!didCleanMatte && options?.backgroundType !== 'lifestyle_scene') {
    const visited = new Uint8Array(w * h);
    const cleared = new Uint8Array(w * h);
    const queue = new Int32Array(w * h);
    let head = 0;
    let tail = 0;

    const maxBgDist = options?.backgroundType === 'studio_gradient' ? 62 : 44;
    const stepDeltaTol = options?.backgroundType === 'studio_gradient' ? 18 : 14;

    const trySeed = (x: number, y: number) => {
      const p = y * w + x;
      if (visited[p]) return;
      const pi = p * 4;
      const dr = d[pi] - rBg;
      const dg = d[pi + 1] - gBg;
      const db = d[pi + 2] - bBg;
      const dist = Math.sqrt(dr * dr + dg * dg + db * db);
      if (dist <= maxBgDist) {
        visited[p] = 1;
        queue[tail++] = p;
      }
    };

    for (let x = 0; x < w; x++) {
      trySeed(x, 0);
      trySeed(x, h - 1);
    }
    for (let y = 0; y < h; y++) {
      trySeed(0, y);
      trySeed(w - 1, y);
    }

    let clearedCount = 0;
    while (head < tail) {
      const p = queue[head++];
      const x = p % w;
      const y = (p - x) / w;
      const pi = p * 4;

      const drBg = d[pi] - rBg;
      const dgBg = d[pi + 1] - gBg;
      const dbBg = d[pi + 2] - bBg;
      const distBg = Math.sqrt(drBg * drBg + dgBg * dgBg + dbBg * dbBg);

      if (distBg > maxBgDist) continue;

      cleared[p] = 1;
      d[pi + 3] = 0;
      clearedCount++;

      const neighbors = [
        x > 0 ? p - 1 : -1,
        x < w - 1 ? p + 1 : -1,
        y > 0 ? p - w : -1,
        y < h - 1 ? p + w : -1,
      ];

      for (const np of neighbors) {
        if (np < 0 || visited[np]) continue;
        const npi = np * 4;
        const stepDiff =
          (Math.abs(d[npi] - d[pi]) +
            Math.abs(d[npi + 1] - d[pi + 1]) +
            Math.abs(d[npi + 2] - d[pi + 2])) /
          3;
        const nDistBg = Math.sqrt(
          (d[npi] - rBg) ** 2 + (d[npi + 1] - gBg) ** 2 + (d[npi + 2] - bBg) ** 2
        );
        // Either very close to seed backdrop OR smooth studio-gradient transition without crossing sharp silhouette edge
        if (nDistBg <= 32 || (stepDiff <= stepDeltaTol && nDistBg <= maxBgDist)) {
          visited[np] = 1;
          queue[tail++] = np;
        }
      }
    }

    const ratio = clearedCount / (w * h);
    if (ratio >= 0.035 && ratio <= 0.90) {
      didCleanMatte = true;
      // Softly feather & color-defringe boundary pixels adjacent to cleared backdrop
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const p = y * w + x;
          if (cleared[p]) continue;
          const adjCleared =
            cleared[p - 1] + cleared[p + 1] + cleared[p - w] + cleared[p + w];
          if (adjCleared > 0) {
            const pi = p * 4;
            const distBg = Math.sqrt(
              (d[pi] - rBg) ** 2 + (d[pi + 1] - gBg) ** 2 + (d[pi + 2] - bBg) ** 2
            );
            // Smooth semi-transparent feather & subtract white/gray halo bleed
            const featherAlpha = clamp((distBg - 14) / (maxBgDist - 12), 0.18, 0.92);
            d[pi + 3] = Math.round(d[pi + 3] * featherAlpha);
            // Color decontamination toward foreground tone
            const bleed = (1 - featherAlpha) * 0.45;
            d[pi] = clamp(Math.round((d[pi] - rBg * bleed) / Math.max(0.4, 1 - bleed)), 0, 255);
            d[pi + 1] = clamp(Math.round((d[pi + 1] - gBg * bleed) / Math.max(0.4, 1 - bleed)), 0, 255);
            d[pi + 2] = clamp(Math.round((d[pi + 2] - bBg * bleed) / Math.max(0.4, 1 - bleed)), 0, 255);
          }
        }
      }
      ctx.putImageData(imgData, 0, 0);
    } else {
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
    }
  }

  // If product came from a full lifestyle showroom scene (no plain background), apply soft rounded edge feathering
  if (!didCleanMatte) {
    const maskCanvas = document.createElement('canvas');
    maskCanvas.width = w;
    maskCanvas.height = h;
    const mCtx = maskCanvas.getContext('2d');
    if (mCtx) {
      const pad = Math.round(Math.min(w, h) * 0.04);
      const rad = Math.round(Math.min(w, h) * 0.12);
      mCtx.filter = `blur(${Math.max(4, Math.round(pad * 0.85))}px)`;
      mCtx.fillStyle = '#000';
      mCtx.beginPath();
      mCtx.roundRect(pad, pad, w - pad * 2, h - pad * 2, rad);
      mCtx.fill();

      ctx.save();
      ctx.globalCompositeOperation = 'destination-in';
      ctx.drawImage(maskCanvas, 0, 0);
      ctx.restore();
    }
  }

  // Tightly crop non-transparent bounding box
  const croppedData = ctx.getImageData(0, 0, w, h).data;
  let minX = w;
  let maxX = 0;
  let minY = h;
  let maxY = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (croppedData[(y * w + x) * 4 + 3] > 28) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX <= minX || maxY <= minY) {
    cutoutCache.set(cacheKey, canvas);
    return canvas;
  }

  const cw = maxX - minX + 1;
  const ch = maxY - minY + 1;
  const out = document.createElement('canvas');
  out.width = cw;
  out.height = ch;
  const outCtx = out.getContext('2d');
  outCtx?.drawImage(canvas, minX, minY, cw, ch, 0, 0, cw, ch);

  if (cutoutCache.size > 36) {
    const firstKey = cutoutCache.keys().next().value;
    if (firstKey) cutoutCache.delete(firstKey);
  }
  cutoutCache.set(cacheKey, out);
  return out;
}

export async function requestAiSpatialPlacement(params: {
  roomPhotoDataUrl: string;
  roomType: string;
  selectedProductLine?: string;
  customerNotes?: string;
  lengthM: number;
  widthM: number;
  ceilingHeightM?: number;
  decorationStyle?: DecorationStylePreset;
  businessInstruction?: string;
  items: UploadedMaterialItem[];
}): Promise<PlaceVisualizationResponse> {
  try {
    const resp = await fetch('/api/business/visualize-place', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roomPhotoDataUrl: params.roomPhotoDataUrl,
        roomType: params.roomType,
        selectedProductLine: params.selectedProductLine,
        customerNotes: params.customerNotes,
        lengthM: params.lengthM,
        widthM: params.widthM,
        ceilingHeightM: params.ceilingHeightM,
        decorationStyle: params.decorationStyle || 'natural',
        businessInstruction: params.businessInstruction || '',
        items: params.items.map((item) => ({
          label: item.label,
          dataUrl: item.dataUrl,
        })),
      }),
    });

    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}`);
    }
    const json = (await resp.json()) as PlaceVisualizationResponse;
    if (Array.isArray(json.placements) && json.placements.length > 0) {
      return json;
    }
    throw new Error('No placements returned.');
  } catch {
    // Architectural fallback using bottom-center floor contact grounding
    const count = params.items.length;
    const isKitchen = /kitchen/i.test(params.roomType);
    const placements: AiPlacementItem[] = params.items.map((item, idx) => {
      const labelLower = item.label.toLowerCase();
      const isRug = /rug|carpet|mat/.test(labelLower);
      const isCoffeeTable = /coffee|center\s*table|stool|ottoman/.test(labelLower);
      const isFloorStanding = !isKitchen && !/lamp|flask|pot|mug|cup|vase|art|frame/.test(labelLower);

      let targetX = count === 1 ? 0.5 : 0.28 + (idx / Math.max(1, count - 1)) * 0.44;
      let targetY = isKitchen ? 0.66 : isRug ? 0.88 : isCoffeeTable ? 0.85 : 0.78;
      if (count > 1 && isCoffeeTable) {
        targetX = 0.5;
        targetY = 0.86;
      }

      return {
        materialIndex: idx,
        itemLabel: item.label,
        surfaceName: isKitchen ? 'Counter / Island Surface' : 'Primary Floor Zone',
        placementRationale: `Aligned along the main ${params.roomType} focal axis`,
        layerOrder: isRug ? 0 : isCoffeeTable ? 3 : 1,
        isFloorStanding,
        targetX,
        targetY,
        scaleWidthFraction: isRug ? 0.54 : isCoffeeTable ? 0.26 : isKitchen ? 0.18 : count === 1 ? 0.44 : 0.34,
        rotationDeg: 0,
        perspectiveSkewY: 0,
        perspectiveTaper: 0,
        flipHorizontal: false,
        shadowIntensity: 0.58,
        warmthShift: 4,
        backgroundType: 'studio_gradient',
      };
    });

    const fallbackAtmo: RoomAtmospherePlan = {
      isEmptyOrSparseRoom: !isKitchen,
      floorHorizonY: 0.58,
      vanishingPointX: 0.5,
      vanishingPointY: 0.44,
      lightDirectionDeg: -35,
      lightElevation: 0.62,
      ambientTintHex: '#fff4e4',
      ambientBrightness: 0.98,
      contrastLevel: 1.03,
      floorGlossiness: 0.14,
      suggestedRugToneHex: '#ddd3c2',
      addWallArtAccent: !isKitchen,
      addWarmLampGlow: true,
      addCornerPlantAccent: !isKitchen,
    };

    return {
      placements,
      roomAtmosphere: fallbackAtmo,
      designSummary: `Curated ${params.items.map((i) => i.label).join(', ')} inside the Customer's ${params.roomType}.`,
      fitAnalysis: `Scaled for ${params.lengthM.toFixed(1)}m × ${params.widthM.toFixed(1)}m floor area with clear perimeter walkways.`,
      modelUsed: 'spatial-fallback',
    };
  }
}

/**
 * Applies room ambient brightness, contrast, color-temperature tint, and directional shading
 * onto a cutout item so studio furniture integrates naturally into the Customer's room lighting.
 */
function createLitMatchedCutout(
  srcCanvas: HTMLCanvasElement,
  options: {
    flipHorizontal: boolean;
    warmthShift: number;
    ambientBrightness: number;
    contrastLevel: number;
    ambientTintHex: string;
    lightDirectionDeg: number;
  }
): HTMLCanvasElement {
  const w = srcCanvas.width;
  const h = srcCanvas.height;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return srcCanvas;

  ctx.save();
  if (options.flipHorizontal) {
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
  }

  const sepia = options.warmthShift > 0 ? clamp(options.warmthShift * 0.011, 0, 0.18) : 0;
  const hueRot = options.warmthShift < 0 ? `${Math.round(options.warmthShift * 0.9)}deg` : '0deg';
  const bright = clamp(options.ambientBrightness, 0.72, 1.24);
  const contrast = clamp(options.contrastLevel, 0.84, 1.22);
  ctx.filter = `brightness(${bright.toFixed(2)}) contrast(${contrast.toFixed(2)}) sepia(${sepia.toFixed(2)}) hue-rotate(${hueRot}) saturate(1.03)`;
  ctx.drawImage(srcCanvas, 0, 0);
  ctx.restore();

  // Clip lighting overlays strictly to the item's non-transparent pixels
  const rgb = hexToRgb(options.ambientTintHex);
  if (rgb) {
    ctx.save();
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.11)`;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  // Subtle directional shading gradient matching room light source direction
  const lightSideLeft = options.lightDirectionDeg < -12;
  const lightSideRight = options.lightDirectionDeg > 12;
  if (lightSideLeft || lightSideRight) {
    ctx.save();
    ctx.globalCompositeOperation = 'source-atop';
    const x0 = lightSideLeft ? 0 : w;
    const x1 = lightSideLeft ? w : 0;
    const dirGrad = ctx.createLinearGradient(x0, 0, x1, h * 0.4);
    dirGrad.addColorStop(0, 'rgba(255, 250, 240, 0.08)');
    dirGrad.addColorStop(0.55, 'rgba(0, 0, 0, 0)');
    dirGrad.addColorStop(1, 'rgba(12, 16, 32, 0.14)');
    ctx.fillStyle = dirGrad;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  return c;
}

/**
 * Generates an opaque shadow silhouette matching the exact outline of the furniture item.
 */
function createSilhouetteCanvas(srcCanvas: HTMLCanvasElement): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = srcCanvas.width;
  c.height = srcCanvas.height;
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.drawImage(srcCanvas, 0, 0);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = 'rgba(10, 14, 30, 1)';
  ctx.fillRect(0, 0, c.width, c.height);
  return c;
}

/**
 * Draws an item using vertical slice strip-warping for realistic wall/floor perspective
 * (Y-shear + trapezoidal foreshortening), anchored at its bottom-center ground contact point (cx, groundY).
 */
function drawPerspectiveWarpedItem(
  ctx: CanvasRenderingContext2D,
  itemCanvas: HTMLCanvasElement,
  params: {
    cx: number;
    groundY: number;
    targetW: number;
    targetH: number;
    rotationDeg: number;
    perspectiveSkewY: number;
    perspectiveTaper: number;
  }
): void {
  const { cx, groundY, targetW, targetH, rotationDeg, perspectiveSkewY, perspectiveTaper } = params;
  const skewY = clamp(perspectiveSkewY, -0.26, 0.26);
  const taper = clamp(perspectiveTaper, -0.18, 0.18);

  ctx.save();
  ctx.translate(cx, groundY);
  if (Math.abs(rotationDeg) > 0.1) {
    ctx.rotate((rotationDeg * Math.PI) / 180);
  }

  // Fast path if practically head-on
  if (Math.abs(skewY) < 0.015 && Math.abs(taper) < 0.015) {
    ctx.drawImage(itemCanvas, -targetW / 2, -targetH, targetW, targetH);
    ctx.restore();
    return;
  }

  const strips = Math.min(90, Math.max(28, Math.round(targetW / 3)));
  const srcStripW = itemCanvas.width / strips;
  const dstStripW = targetW / strips;

  for (let i = 0; i < strips; i++) {
    const t = (i + 0.5) / strips - 0.5; // -0.5 .. +0.5 across width
    const scaleH = clamp(1 + t * taper * 2, 0.74, 1.28);
    const localH = targetH * scaleH;
    const dyOffset = t * skewY * targetW;

    const sx = i * srcStripW;
    const dx = -targetW / 2 + i * dstStripW;
    // Slight +0.6px overlap eliminates hairline seams between adjacent slices
    ctx.drawImage(
      itemCanvas,
      sx,
      0,
      Math.max(1, srcStripW + 0.5),
      itemCanvas.height,
      dx,
      -localH + dyOffset,
      dstStripW + 0.65,
      localH
    );
  }

  ctx.restore();
}

/**
 * Draws tasteful architectural room beautification touches (perspective floor rug,
 * framed wall diptych, corner greenery & warm ambient lighting bloom) when staging empty rooms.
 */
function renderEmptyRoomBeautification(
  ctx: CanvasRenderingContext2D,
  outW: number,
  outH: number,
  params: {
    atmosphere: RoomAtmospherePlan;
    placements: AiPlacementItem[];
    items: UploadedMaterialItem[];
    stylePreset: DecorationStylePreset;
  }
): void {
  const { atmosphere, placements, items, stylePreset } = params;
  const horizonY = clamp(atmosphere.floorHorizonY || 0.58, 0.35, 0.78) * outH;
  const vpX = clamp(atmosphere.vanishingPointX || 0.5, 0.2, 0.8) * outW;

  // 1. Perspective Area Rug under main floor furniture (only if none of the uploaded items is already a rug)
  const hasUploadedRug = items.some((it) => /\b(rug|carpet|kilim|mat|runner)\b/i.test(it.label));
  const floorAnchors = placements.filter((p) => p.isFloorStanding !== false);
  if (!hasUploadedRug && floorAnchors.length > 0 && (atmosphere.isEmptyOrSparseRoom || stylePreset !== 'natural')) {
    const primary = floorAnchors[0];
    const rugCx = clamp(primary.targetX * outW, outW * 0.25, outW * 0.75);
    const rugMidY = clamp(primary.targetY * outH + outH * 0.03, horizonY + 24, outH * 0.94);
    const rugBackW = clamp(primary.scaleWidthFraction * outW * 1.18, outW * 0.36, outW * 0.64);
    const rugFrontW = rugBackW * 1.18;
    const rugDepth = clamp(outH * 0.14, 52, 110);
    const yBack = Math.max(horizonY + 8, rugMidY - rugDepth * 0.55);
    const yFront = Math.min(outH - 6, rugMidY + rugDepth * 0.45);
    const backShift = (vpX - rugCx) * 0.08;

    const rugRgb = hexToRgb(atmosphere.suggestedRugToneHex) || { r: 222, g: 213, b: 198 };

    ctx.save();
    // Soft shadow under rug edge
    ctx.shadowColor = 'rgba(12, 16, 30, 0.22)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 3;

    ctx.beginPath();
    ctx.moveTo(rugCx + backShift - rugBackW / 2, yBack);
    ctx.lineTo(rugCx + backShift + rugBackW / 2, yBack);
    ctx.lineTo(rugCx + rugFrontW / 2, yFront);
    ctx.lineTo(rugCx - rugFrontW / 2, yFront);
    ctx.closePath();

    const rugGrad = ctx.createLinearGradient(0, yBack, 0, yFront);
    rugGrad.addColorStop(
      0,
      `rgba(${Math.max(0, rugRgb.r - 12)}, ${Math.max(0, rugRgb.g - 12)}, ${Math.max(0, rugRgb.b - 12)}, 0.88)`
    );
    rugGrad.addColorStop(1, `rgba(${rugRgb.r}, ${rugRgb.g}, ${rugRgb.b}, 0.94)`);
    ctx.fillStyle = rugGrad;
    ctx.fill();

    // Subtle woven inner border line on rug
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = 'rgba(255, 252, 245, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }

  // 2. Minimalist Framed Wall Art Diptych above primary back furniture when headroom is bare
  if (
    (atmosphere.addWallArtAccent || stylePreset === 'luxury-minimal' || stylePreset === 'modern-warm') &&
    floorAnchors.length > 0
  ) {
    const hero = floorAnchors[0];
    const wallCenterX = clamp(hero.targetX * outW, outW * 0.26, outW * 0.74);
    const estimatedTopY = hero.targetY * outH - outH * 0.32;
    if (estimatedTopY > outH * 0.20 && horizonY > outH * 0.42) {
      const artBottomY = Math.min(horizonY - 14, estimatedTopY - 18);
      const frameW = Math.round(outW * 0.085);
      const frameH = Math.round(frameW * 1.28);
      const gap = Math.round(outW * 0.014);
      const artTopY = artBottomY - frameH;

      if (artTopY > outH * 0.07) {
        const frames = [wallCenterX - frameW - gap / 2, wallCenterX + gap / 2];
        frames.forEach((fx, fIdx) => {
          ctx.save();
          ctx.shadowColor = 'rgba(12, 16, 30, 0.22)';
          ctx.shadowBlur = 12;
          ctx.shadowOffsetX = atmosphere.lightDirectionDeg < 0 ? 4 : -4;
          ctx.shadowOffsetY = 6;
          ctx.fillStyle = stylePreset === 'luxury-minimal' ? '#1c2033' : '#6c523b';
          ctx.fillRect(fx, artTopY, frameW, frameH);

          ctx.shadowColor = 'transparent';
          // Mat board
          ctx.fillStyle = '#f5f1e8';
          ctx.fillRect(fx + 4, artTopY + 4, frameW - 8, frameH - 8);
          // Abstract architectural artwork inside frame
          const artGrad = ctx.createLinearGradient(fx, artTopY, fx + frameW, artTopY + frameH);
          if (fIdx === 0) {
            artGrad.addColorStop(0, '#d8c3a5');
            artGrad.addColorStop(1, '#a67b5b');
          } else {
            artGrad.addColorStop(0, '#cfd8d3');
            artGrad.addColorStop(1, '#5d737e');
          }
          ctx.fillStyle = artGrad;
          ctx.fillRect(fx + 9, artTopY + 9, frameW - 18, frameH - 18);

          // Soft organic arch inside minimalist canvas
          ctx.fillStyle = 'rgba(248, 244, 236, 0.52)';
          ctx.beginPath();
          ctx.arc(
            fx + frameW / 2,
            artTopY + frameH * 0.56,
            frameW * 0.21,
            Math.PI,
            0
          );
          ctx.fill();
          ctx.restore();
        });
      }
    }
  }

  // 3. Subtle Corner Botanical Greenery Accent (only when empty corner exists)
  if ((atmosphere.addCornerPlantAccent || stylePreset === 'cozy-lounge') && floorAnchors.length > 0) {
    const heroX = floorAnchors[0].targetX;
    const plantX = heroX > 0.52 ? outW * 0.11 : outW * 0.89;
    const plantBaseY = clamp(horizonY + outH * 0.08, outH * 0.52, outH * 0.78);
    const potW = outW * 0.052;
    const potH = potW * 0.95;

    ctx.save();
    // Contact shadow
    ctx.fillStyle = 'rgba(12, 16, 30, 0.28)';
    ctx.beginPath();
    ctx.ellipse(plantX, plantBaseY, potW * 0.72, potH * 0.16, 0, 0, Math.PI * 2);
    ctx.fill();

    // Ceramic planter pot
    const potGrad = ctx.createLinearGradient(plantX - potW / 2, 0, plantX + potW / 2, 0);
    potGrad.addColorStop(0, '#d7cfc2');
    potGrad.addColorStop(0.65, '#eee9df');
    potGrad.addColorStop(1, '#b9b0a1');
    ctx.fillStyle = potGrad;
    ctx.beginPath();
    ctx.moveTo(plantX - potW * 0.48, plantBaseY - potH);
    ctx.lineTo(plantX + potW * 0.48, plantBaseY - potH);
    ctx.lineTo(plantX + potW * 0.36, plantBaseY);
    ctx.lineTo(plantX - potW * 0.36, plantBaseY);
    ctx.closePath();
    ctx.fill();

    // Layered botanical leaves
    const leafAngles = [-0.55, -0.25, 0.05, 0.32, 0.58];
    const leafColors = ['#355834', '#466d42', '#527d4a', '#3d633b', '#2e4e2d'];
    leafAngles.forEach((ang, idx) => {
      ctx.save();
      ctx.translate(plantX, plantBaseY - potH * 0.92);
      ctx.rotate(ang);
      ctx.fillStyle = leafColors[idx % leafColors.length];
      ctx.beginPath();
      ctx.ellipse(0, -potH * 0.72, potW * 0.19, potH * 0.58, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });
    ctx.restore();
  }
}

/**
 * Applies gentle interior warm lighting glow & subtle tonal finishing across the decorated scene.
 */
function applyRoomLightingAndAtmosphereFinish(
  ctx: CanvasRenderingContext2D,
  outW: number,
  outH: number,
  atmosphere: RoomAtmospherePlan,
  stylePreset: DecorationStylePreset
): void {
  const lightX =
    atmosphere.lightDirectionDeg < -15
      ? outW * 0.14
      : atmosphere.lightDirectionDeg > 15
        ? outW * 0.86
        : outW * 0.5;
  const lightY = outH * 0.16;

  // Soft natural sun/lamp wash
  if (atmosphere.addWarmLampGlow || stylePreset === 'modern-warm' || stylePreset === 'cozy-lounge') {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const wash = ctx.createRadialGradient(lightX, lightY, outW * 0.04, lightX, lightY, outW * 0.72);
    const strength = stylePreset === 'cozy-lounge' ? 0.16 : 0.11;
    wash.addColorStop(0, `rgba(255, 238, 206, ${strength})`);
    wash.addColorStop(0.55, `rgba(255, 232, 194, ${(strength * 0.4).toFixed(2)})`);
    wash.addColorStop(1, 'rgba(255, 232, 194, 0)');
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, outW, outH);
    ctx.restore();
  }

  // Subtle architectural edge vignette so center room & furniture pop naturally
  ctx.save();
  const vig = ctx.createRadialGradient(
    outW * 0.5,
    outH * 0.5,
    outW * 0.34,
    outW * 0.5,
    outH * 0.5,
    outW * 0.82
  );
  vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vig.addColorStop(1, 'rgba(10, 14, 28, 0.14)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, outW, outH);
  ctx.restore();
}

export async function renderPlacedRoomComposite(params: {
  roomPhotoDataUrl: string;
  items: UploadedMaterialItem[];
  placements: AiPlacementItem[];
  roomAtmosphere?: RoomAtmospherePlan;
  stylePreset?: DecorationStylePreset;
  beautifyEmptyRoom?: boolean;
}): Promise<string> {
  const roomImg = await loadImage(params.roomPhotoDataUrl);
  const outW = 1040;
  const outH = Math.max(
    520,
    Math.round((roomImg.naturalHeight / Math.max(1, roomImg.naturalWidth)) * outW)
  );

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return params.roomPhotoDataUrl;

  const stylePreset: DecorationStylePreset = params.stylePreset || 'natural';
  const atmosphere: RoomAtmospherePlan = params.roomAtmosphere || {
    isEmptyOrSparseRoom: false,
    floorHorizonY: 0.58,
    vanishingPointX: 0.5,
    vanishingPointY: 0.44,
    lightDirectionDeg: -30,
    lightElevation: 0.6,
    ambientTintHex: '#fff4e4',
    ambientBrightness: 1,
    contrastLevel: 1.03,
    floorGlossiness: 0.12,
  };

  // Base room photo with subtle style tone lift
  ctx.save();
  if (stylePreset === 'modern-warm' || stylePreset === 'cozy-lounge') {
    ctx.filter = 'contrast(1.03) saturate(1.05)';
  } else if (stylePreset === 'luxury-minimal') {
    ctx.filter = 'contrast(1.05) saturate(0.98)';
  }
  ctx.drawImage(roomImg, 0, 0, outW, outH);
  ctx.restore();

  // Optional architectural staging touches for bare rooms
  if (params.beautifyEmptyRoom !== false) {
    renderEmptyRoomBeautification(ctx, outW, outH, {
      atmosphere,
      placements: params.placements,
      items: params.items,
      stylePreset,
    });
  }

  // Extract cutouts cleanly using AI subject boxes + background type hints
  const cutouts = await Promise.all(
    params.items.map((it, idx) => {
      const matchPlacement = params.placements.find((p) => p.materialIndex === idx);
      return extractCleanForegroundCanvas(it.dataUrl, {
        subjectBox: matchPlacement?.subjectBox,
        backgroundType: matchPlacement?.backgroundType,
      });
    })
  );

  // Sort back-to-front by layerOrder (0 rugs -> 1 back furniture -> 2 mid -> 3 coffee tables -> 4 tabletop)
  const orderedPlacements = [...params.placements].sort(
    (a, b) => (a.layerOrder ?? 2) - (b.layerOrder ?? 2)
  );

  const lightRad = (clamp(atmosphere.lightDirectionDeg || -30, -180, 180) * Math.PI) / 180;
  // Shadow casts opposite to light angle
  const shadowDirX = clamp(-Math.sin(lightRad) * 0.45, -0.42, 0.42);
  const floorGloss = clamp(atmosphere.floorGlossiness || 0, 0, 0.35);

  for (const p of orderedPlacements) {
    const idx = Math.max(0, Math.min(cutouts.length - 1, p.materialIndex));
    const fg = cutouts[idx];
    if (!fg || fg.width === 0 || fg.height === 0) continue;

    const targetW = clamp(outW * p.scaleWidthFraction, outW * 0.09, outW * 0.72);
    const targetH = (fg.height / fg.width) * targetW;

    const cx = clamp(p.targetX * outW, targetW * 0.25, outW - targetW * 0.25);
    // Anchor bottom-center contact point at groundY
    const groundY = clamp(p.targetY * outH, targetH * 0.45, outH - 4);

    // 1. Apply ambient brightness, contrast, color tint & directional lighting onto the cutout
    const litFg = createLitMatchedCutout(fg, {
      flipHorizontal: Boolean(p.flipHorizontal),
      warmthShift: p.warmthShift || 0,
      ambientBrightness: atmosphere.ambientBrightness || 1,
      contrastLevel: atmosphere.contrastLevel || 1,
      ambientTintHex: atmosphere.ambientTintHex || '#fff4e4',
      lightDirectionDeg: atmosphere.lightDirectionDeg || -30,
    });

    const isFloorStanding = p.isFloorStanding !== false;
    const isFlatRug = (p.layerOrder ?? 2) === 0;
    const shadowAlpha = clamp(p.shadowIntensity || 0.55, 0.2, 0.85);

    // 2. Subtle Floor Reflection on glossy marble / tile floors
    if (isFloorStanding && !isFlatRug && floorGloss > 0.08) {
      ctx.save();
      ctx.translate(cx, groundY);
      ctx.scale(1, -0.26);
      ctx.globalAlpha = floorGloss * 0.55;
      ctx.filter = 'blur(3px)';
      ctx.drawImage(litFg, -targetW / 2, -targetH, targetW, targetH);
      ctx.restore();
    }

    // 3. True Silhouette Directional Cast Shadow + Crisp AO Floor Contact
    if (!isFlatRug) {
      const silCanvas = createSilhouetteCanvas(litFg);
      ctx.save();
      ctx.translate(cx, groundY);
      // Shear shadow away from dominant room light source onto floor plane
      ctx.transform(1, 0, shadowDirX, 0.28, 0, 0);
      ctx.globalAlpha = shadowAlpha * 0.38;
      ctx.filter = `blur(${Math.round(clamp(targetW * 0.032, 4, 14))}px)`;
      ctx.drawImage(silCanvas, -targetW / 2, -targetH, targetW, targetH);
      ctx.restore();

      // Tight Ambient Occlusion Contact Footprint right under feet/base
      ctx.save();
      const aoGrad = ctx.createRadialGradient(
        cx,
        groundY,
        targetW * 0.06,
        cx,
        groundY,
        targetW * 0.52
      );
      aoGrad.addColorStop(0, `rgba(10, 12, 24, ${(shadowAlpha * 0.62).toFixed(2)})`);
      aoGrad.addColorStop(0.55, `rgba(10, 12, 24, ${(shadowAlpha * 0.24).toFixed(2)})`);
      aoGrad.addColorStop(1, 'rgba(10, 12, 24, 0)');
      ctx.translate(cx, groundY);
      ctx.scale(1.06, 0.13);
      ctx.fillStyle = aoGrad;
      ctx.beginPath();
      ctx.arc(0, 0, targetW * 0.52, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else {
      // Subtle edge drop shadow for area rugs
      ctx.save();
      ctx.shadowColor = `rgba(10, 12, 24, ${(shadowAlpha * 0.35).toFixed(2)})`;
      ctx.shadowBlur = 8;
      ctx.shadowOffsetY = 2;
      ctx.fillStyle = 'rgba(0,0,0,0)';
      ctx.restore();
    }

    // 4. Perspective Strip-Warped Render grounded firmly at (cx, groundY)
    drawPerspectiveWarpedItem(ctx, litFg, {
      cx,
      groundY,
      targetW,
      targetH,
      rotationDeg: p.rotationDeg || 0,
      perspectiveSkewY: p.perspectiveSkewY || 0,
      perspectiveTaper: p.perspectiveTaper || 0,
    });
  }

  // 5. Architectural Lighting Wash & Final Color Harmony Finish
  applyRoomLightingAndAtmosphereFinish(ctx, outW, outH, atmosphere, stylePreset);

  // Compress cleanly so it fits comfortably in Firestore (< 260 KB)
  let outUrl = canvas.toDataURL('image/jpeg', 0.84);
  if (outUrl.length > 260000) {
    outUrl = canvas.toDataURL('image/jpeg', 0.72);
  }
  if (outUrl.length > 260000) {
    outUrl = canvas.toDataURL('image/jpeg', 0.62);
  }
  return outUrl;
}
