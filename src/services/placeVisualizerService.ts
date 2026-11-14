import {
  AiPlacementItem,
  PlaceVisualizationResponse,
  UploadedMaterialItem,
} from '../types/spaceScan';

export function formatNaira(amount: number | null | undefined): string {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) return '₦0';
  return `₦${Math.round(amount).toLocaleString('en-NG')}`;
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

/**
 * Compresses an image file uploaded from a Business device's Gallery into a crisp thumbnail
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
  const maxDim = 560;
  const scale = Math.min(1, maxDim / Math.max(1, img.naturalWidth, img.naturalHeight));
  const w = Math.max(80, Math.round(img.naturalWidth * scale));
  const h = Math.max(80, Math.round(img.naturalHeight * scale));

  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D unavailable.');
  ctx.drawImage(img, 0, 0, w, h);

  let dataUrl = c.toDataURL('image/jpeg', 0.78);
  if (dataUrl.length > 72000) {
    dataUrl = c.toDataURL('image/jpeg', 0.62);
  }

  const baseName = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
  return {
    materialId: `mat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    label: (baseName || 'Gallery Item').slice(0, 60),
    dataUrl,
  };
}

/**
 * Performs perimeter flood-fill background separation for studio/light-background product photos
 * (e.g., flasks, cookware, kitchenware) and trims transparent padding to a tight foreground box.
 */
async function extractCleanForegroundCanvas(dataUrl: string): Promise<HTMLCanvasElement> {
  const img = await loadImage(dataUrl);
  const w = Math.min(480, Math.max(64, img.naturalWidth));
  const h = Math.min(480, Math.max(64, Math.round((img.naturalHeight / Math.max(1, img.naturalWidth)) * w)));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return canvas;

  ctx.drawImage(img, 0, 0, w, h);
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;

  // Sample 4 corners to estimate perimeter backdrop color
  const cornerIdx = [0, (w - 1) * 4, ((h - 1) * w) * 4, (h * w - 1) * 4];
  let rBg = 0;
  let gBg = 0;
  let bBg = 0;
  let alphaZeroCount = 0;
  cornerIdx.forEach((idx) => {
    rBg += d[idx];
    gBg += d[idx + 1];
    bBg += d[idx + 2];
    if (d[idx + 3] < 40) alphaZeroCount++;
  });
  rBg /= 4;
  gBg /= 4;
  bBg /= 4;

  // If image doesn't already have alpha transparency and corners look reasonably uniform, flood-fill backdrop
  if (alphaZeroCount === 0) {
    const visited = new Uint8Array(w * h);
    const queue = new Int32Array(w * h);
    let head = 0;
    let tail = 0;
    const push = (x: number, y: number) => {
      const p = y * w + x;
      if (visited[p]) return;
      visited[p] = 1;
      queue[tail++] = p;
    };

    for (let x = 0; x < w; x++) {
      push(x, 0);
      push(x, h - 1);
    }
    for (let y = 0; y < h; y++) {
      push(0, y);
      push(w - 1, y);
    }

    let clearedCount = 0;
    while (head < tail) {
      const p = queue[head++];
      const x = p % w;
      const y = (p - x) / w;
      const pi = p * 4;
      const dr = d[pi] - rBg;
      const dg = d[pi + 1] - gBg;
      const db = d[pi + 2] - bBg;
      const dist = Math.sqrt(dr * dr + dg * dg + db * db);

      if (dist < 32) {
        d[pi + 3] = 0;
        clearedCount++;
        if (x > 0) push(x - 1, y);
        if (x < w - 1) push(x + 1, y);
        if (y > 0) push(x, y - 1);
        if (y < h - 1) push(x, y + 1);
      } else if (dist < 50) {
        d[pi + 3] = Math.round(((dist - 32) / 18) * 255);
      }
    }

    // Safety fallback: if flood-fill removed > 88% (uniform solid-color item) or < 3% (busy photo backdrop), restore soft rounded card
    const ratio = clearedCount / (w * h);
    if (ratio > 0.88 || ratio < 0.03) {
      ctx.drawImage(img, 0, 0, w, h);
      return canvas;
    }

    ctx.putImageData(imgData, 0, 0);
  }

  // Tightly crop non-transparent bounding box
  const croppedData = ctx.getImageData(0, 0, w, h).data;
  let minX = w;
  let maxX = 0;
  let minY = h;
  let maxY = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (croppedData[(y * w + x) * 4 + 3] > 30) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX <= minX || maxY <= minY) return canvas;

  const cw = maxX - minX + 1;
  const ch = maxY - minY + 1;
  const out = document.createElement('canvas');
  out.width = cw;
  out.height = ch;
  const outCtx = out.getContext('2d');
  outCtx?.drawImage(canvas, minX, minY, cw, ch, 0, 0, cw, ch);
  return out;
}

export async function requestAiSpatialPlacement(params: {
  roomPhotoDataUrl: string;
  roomType: string;
  lengthM: number;
  widthM: number;
  items: UploadedMaterialItem[];
}): Promise<PlaceVisualizationResponse> {
  try {
    const resp = await fetch('/api/business/visualize-place', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roomPhotoDataUrl: params.roomPhotoDataUrl,
        roomType: params.roomType,
        lengthM: params.lengthM,
        widthM: params.widthM,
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
    // Graceful architectural placement fallback if offline or API throttled
    const count = params.items.length;
    const placements: AiPlacementItem[] = params.items.map((item, idx) => ({
      materialIndex: idx,
      itemLabel: item.label,
      surfaceName: 'Primary Counter / Floor Surface',
      targetX: count === 1 ? 0.5 : 0.28 + (idx / Math.max(1, count - 1)) * 0.44,
      targetY: 0.64 + (idx % 2) * 0.05,
      scaleWidthFraction: count === 1 ? 0.24 : 0.18,
      rotationDeg: idx % 2 === 0 ? -1.5 : 1.5,
      shadowIntensity: 0.55,
      warmthShift: 4,
    }));
    return {
      placements,
      designSummary: `Staged ${params.items.map((i) => i.label).join(', ')} inside the Customer's ${params.roomType}.`,
      modelUsed: 'spatial-fallback',
    };
  }
}

export async function renderPlacedRoomComposite(params: {
  roomPhotoDataUrl: string;
  items: UploadedMaterialItem[];
  placements: AiPlacementItem[];
}): Promise<string> {
  const roomImg = await loadImage(params.roomPhotoDataUrl);
  const outW = 920;
  const outH = Math.max(460, Math.round((roomImg.naturalHeight / Math.max(1, roomImg.naturalWidth)) * outW));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return params.roomPhotoDataUrl;

  ctx.drawImage(roomImg, 0, 0, outW, outH);

  // Pre-extract clean foreground canvases for all uploaded items
  const cutouts = await Promise.all(params.items.map((it) => extractCleanForegroundCanvas(it.dataUrl)));

  params.placements.forEach((p) => {
    const idx = Math.max(0, Math.min(cutouts.length - 1, p.materialIndex));
    const fg = cutouts[idx];
    if (!fg || fg.width === 0 || fg.height === 0) return;

    const targetW = Math.min(outW * 0.45, Math.max(outW * 0.1, outW * p.scaleWidthFraction));
    const targetH = (fg.height / fg.width) * targetW;

    const cx = Math.min(outW - targetW * 0.45, Math.max(targetW * 0.45, p.targetX * outW));
    const cy = Math.min(outH - targetH * 0.35, Math.max(targetH * 0.4, p.targetY * outH));
    const bottomY = cy + targetH * 0.46;

    // 1. Soft grounded contact shadow underneath the placed item
    ctx.save();
    const shadowGrad = ctx.createRadialGradient(
      cx,
      bottomY,
      targetW * 0.08,
      cx,
      bottomY,
      targetW * 0.56
    );
    const alpha = Math.min(0.75, Math.max(0.2, p.shadowIntensity));
    shadowGrad.addColorStop(0, `rgba(12, 16, 36, ${alpha.toFixed(2)})`);
    shadowGrad.addColorStop(0.65, `rgba(12, 16, 36, ${(alpha * 0.35).toFixed(2)})`);
    shadowGrad.addColorStop(1, 'rgba(12, 16, 36, 0)');
    ctx.translate(cx, bottomY);
    ctx.scale(1.12, 0.24);
    ctx.fillStyle = shadowGrad;
    ctx.beginPath();
    ctx.arc(0, 0, targetW * 0.56, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 2. Render uploaded Gallery item onto the Customer's room with subtle warmth & drop shadow
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((p.rotationDeg * Math.PI) / 180);
    ctx.shadowColor = `rgba(10, 14, 30, ${(alpha * 0.55).toFixed(2)})`;
    ctx.shadowBlur = 16;
    ctx.shadowOffsetX = 3;
    ctx.shadowOffsetY = 8;

    if (Math.abs(p.warmthShift) > 1) {
      const sepia = p.warmthShift > 0 ? Math.min(0.18, p.warmthShift * 0.012) : 0;
      const hue = p.warmthShift < 0 ? `${p.warmthShift}deg` : '0deg';
      ctx.filter = `sepia(${sepia.toFixed(2)}) hue-rotate(${hue}) saturate(1.03)`;
    }

    ctx.drawImage(fg, -targetW / 2, -targetH / 2, targetW, targetH);
    ctx.restore();
  });

  // Compress cleanly so it fits comfortably in Firestore (< 260 KB)
  let outUrl = canvas.toDataURL('image/jpeg', 0.8);
  if (outUrl.length > 260000) {
    outUrl = canvas.toDataURL('image/jpeg', 0.66);
  }
  return outUrl;
}
