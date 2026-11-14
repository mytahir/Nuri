import {
  CalibrationInfo,
  CapturedScanPhoto,
  DeviceDepthCapabilities,
  GeminiScanAnalysisResponse,
  MeasurementProvenance,
  RoomMeasurements,
  RoomType,
  ScanAreaGuidance,
  ScanAreaId,
  UnitSystem,
} from '../types/spaceScan';

declare global {
  interface Window {
    NuurAndroidBridge?: {
      isARCoreDepthSupported?: () => boolean;
      getLastDepthSpanMeters?: () => number | null;
    };
  }
}

export async function detectDeviceDepthCapabilities(): Promise<DeviceDepthCapabilities> {
  let webxrSupported = false;
  let webxrDepthSensing = false;
  const androidArcoreBridge = Boolean(
    typeof window !== 'undefined' &&
      window.NuurAndroidBridge &&
      typeof window.NuurAndroidBridge.isARCoreDepthSupported === 'function' &&
      window.NuurAndroidBridge.isARCoreDepthSupported()
  );

  const navWithXr = navigator as Navigator & {
    xr?: { isSessionSupported?: (mode: string) => Promise<boolean> };
  };
  if (typeof navigator !== 'undefined' && navWithXr.xr && typeof navWithXr.xr.isSessionSupported === 'function') {
    try {
      webxrSupported = await navWithXr.xr.isSessionSupported('immersive-ar');
      if (webxrSupported) {
        // Depth sensing requires active immersive-ar session negotiation with 'depth-sensing' optional/required feature
        webxrDepthSensing = 'XRDepthInformation' in window;
      }
    } catch {
      webxrSupported = false;
      webxrDepthSensing = false;
    }
  }

  const arcoreAvailable = androidArcoreBridge || webxrDepthSensing;
  let modeLabel = 'Standard 2D Camera (Calibration Recommended)';
  if (androidArcoreBridge) {
    modeLabel = 'Android ARCore Depth Bridge Connected';
  } else if (webxrDepthSensing) {
    modeLabel = 'WebXR Depth Sensing Ready';
  } else if (webxrSupported) {
    modeLabel = 'WebXR AR Available (No Hardware Depth)';
  }

  return {
    webxrSupported,
    webxrDepthSensing,
    androidArcoreBridge,
    arcoreAvailable,
    modeLabel,
  };
}

export interface FrameQualityResult {
  lightingScore: number;
  sharpnessScore: number;
  lightingStatus: 'good' | 'low';
  blurStatus: 'sharp' | 'blurry';
}

export function analyzeCanvasQuality(canvas: HTMLCanvasElement): FrameQualityResult {
  const sampleW = 128;
  const sampleH = 96;
  const off = document.createElement('canvas');
  off.width = sampleW;
  off.height = sampleH;
  const ctx = off.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return {
      lightingScore: 120,
      sharpnessScore: 30,
      lightingStatus: 'good',
      blurStatus: 'sharp',
    };
  }

  ctx.drawImage(canvas, 0, 0, sampleW, sampleH);
  const { data } = ctx.getImageData(0, 0, sampleW, sampleH);
  const lum = new Float32Array(sampleW * sampleH);

  let lumSum = 0;
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const y = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    lum[p] = y;
    lumSum += y;
  }
  const lightingScore = Math.round(lumSum / lum.length);

  // Discrete 3x3 Laplacian variance for blur estimation
  let lapSum = 0;
  let lapSqSum = 0;
  let count = 0;
  for (let y = 1; y < sampleH - 1; y++) {
    for (let x = 1; x < sampleW - 1; x++) {
      const idx = y * sampleW + x;
      const lap =
        4 * lum[idx] -
        lum[idx - 1] -
        lum[idx + 1] -
        lum[idx - sampleW] -
        lum[idx + sampleW];
      lapSum += lap;
      lapSqSum += lap * lap;
      count++;
    }
  }
  const meanLap = count > 0 ? lapSum / count : 0;
  const variance = count > 0 ? lapSqSum / count - meanLap * meanLap : 0;
  const sharpnessScore = Math.round(Math.sqrt(Math.max(0, variance)));

  return {
    lightingScore,
    sharpnessScore,
    lightingStatus: lightingScore < 52 ? 'low' : 'good',
    blurStatus: sharpnessScore < 16 ? 'blurry' : 'sharp',
  };
}

export interface VideoZoomCropOptions {
  zoom: number;
  panX: number;
  panY: number;
  viewportWidth: number;
  viewportHeight: number;
}

export function captureCompressedPhotoFromVideo(
  video: HTMLVideoElement,
  area: ScanAreaGuidance,
  zoomCrop?: VideoZoomCropOptions
): CapturedScanPhoto | null {
  if (!video.videoWidth || !video.videoHeight) return null;

  const vw = video.videoWidth;
  const vh = video.videoHeight;

  let sx = 0;
  let sy = 0;
  let sWidth = vw;
  let sHeight = vh;

  if (
    zoomCrop &&
    zoomCrop.zoom > 1.01 &&
    zoomCrop.viewportWidth > 0 &&
    zoomCrop.viewportHeight > 0
  ) {
    const coverScale = Math.max(zoomCrop.viewportWidth / vw, zoomCrop.viewportHeight / vh);
    sWidth = Math.min(vw, zoomCrop.viewportWidth / zoomCrop.zoom / coverScale);
    sHeight = Math.min(vh, zoomCrop.viewportHeight / zoomCrop.zoom / coverScale);
    const centerX = vw / 2 - zoomCrop.panX / (zoomCrop.zoom * coverScale);
    const centerY = vh / 2 - zoomCrop.panY / (zoomCrop.zoom * coverScale);
    sx = Math.max(0, Math.min(vw - sWidth, centerX - sWidth / 2));
    sy = Math.max(0, Math.min(vh - sHeight, centerY - sHeight / 2));
  }

  const maxSide = 1024;
  const scale = Math.min(1, maxSide / Math.max(sWidth, sHeight));
  const width = Math.max(160, Math.round(sWidth * scale));
  const height = Math.max(120, Math.round(sHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.drawImage(video, sx, sy, sWidth, sHeight, 0, 0, width, height);
  const quality = analyzeCanvasQuality(canvas);
  let dataUrl = canvas.toDataURL('image/jpeg', 0.78);
  if (dataUrl.length > 360000) {
    dataUrl = canvas.toDataURL('image/jpeg', 0.62);
  }

  return {
    photoId: `ph_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    areaId: area.id,
    areaLabel: area.label,
    dataUrl,
    width,
    height,
    lightingScore: quality.lightingScore,
    sharpnessScore: quality.sharpnessScore,
    lightingStatus: quality.lightingStatus,
    blurStatus: quality.blurStatus,
    capturedAt: new Date().toISOString(),
  };
}

export async function processUploadedPhotoFile(
  file: File,
  area: ScanAreaGuidance
): Promise<CapturedScanPhoto> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to load selected image file.'));
      el.src = objectUrl;
    });

    const maxSide = 1024;
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const width = Math.max(160, Math.round(img.naturalWidth * scale));
    const height = Math.max(120, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Unable to initialize canvas for image processing.');
    ctx.drawImage(img, 0, 0, width, height);

    const quality = analyzeCanvasQuality(canvas);
    let dataUrl = canvas.toDataURL('image/jpeg', 0.78);
    if (dataUrl.length > 360000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.62);
    }

    return {
      photoId: `ph_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      areaId: area.id,
      areaLabel: area.label,
      dataUrl,
      width,
      height,
      lightingScore: quality.lightingScore,
      sharpnessScore: quality.sharpnessScore,
      lightingStatus: quality.lightingStatus,
      blurStatus: quality.blurStatus,
      capturedAt: new Date().toISOString(),
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function formatDimension(meters: number, unit: UnitSystem): string {
  if (!Number.isFinite(meters) || meters <= 0) {
    return unit === 'm' ? '0.00 m' : '0 cm';
  }
  if (unit === 'cm') {
    return `${Math.round(meters * 100)} cm`;
  }
  return `${meters.toFixed(2)} m`;
}

export function formatArea(sqMeters: number): string {
  if (!Number.isFinite(sqMeters) || sqMeters <= 0) return '0.00 m²';
  return `${sqMeters.toFixed(2)} m²`;
}

export function roundM(val: number): number {
  return Math.max(0.1, Math.round(val * 100) / 100);
}

export function applyCalibrationReference(
  current: RoomMeasurements,
  referenceType: CalibrationInfo['referenceType'],
  referenceLabel: string,
  actualMeters: number,
  targetOpeningOrWallId?: string
): { measurements: RoomMeasurements; calibration: CalibrationInfo } {
  let baselineEstimatedM = 0.85;

  if (referenceType === 'door-width') {
    const door =
      (targetOpeningOrWallId &&
        current.openings.find((o) => o.id === targetOpeningOrWallId)) ||
      current.openings.find((o) => o.type === 'door');
    baselineEstimatedM = door ? door.widthM : 0.85;
  } else if (referenceType === 'wall-length') {
    const wall =
      (targetOpeningOrWallId &&
        current.walls.find((w) => w.id === targetOpeningOrWallId)) ||
      current.walls[0];
    baselineEstimatedM = wall ? wall.lengthM : current.lengthM;
  } else if (referenceType === 'floor-tile') {
    baselineEstimatedM = 0.6;
  } else if (referenceType === 'object-height') {
    baselineEstimatedM = 0.9;
  } else {
    baselineEstimatedM = current.widthM > 0 ? current.widthM : 1.0;
  }

  const safeBase = Math.max(0.1, baselineEstimatedM);
  const rawScale = actualMeters / safeBase;
  const scaleFactor =
    referenceType === 'floor-tile' || referenceType === 'object-height'
      ? Math.min(2.5, Math.max(0.45, rawScale))
      : Math.min(3.0, Math.max(0.35, rawScale));

  const nextLength = roundM(current.lengthM * scaleFactor);
  const nextWidth = roundM(current.widthM * scaleFactor);
  const nextCeiling = roundM(
    Math.min(6.0, Math.max(1.9, current.ceilingHeightM * Math.pow(scaleFactor, 0.35)))
  );
  const nextArea = roundM(nextLength * nextWidth);
  const nextInstallL = roundM(Math.min(nextLength, current.availableInstallLengthM * scaleFactor));
  const nextInstallW = roundM(Math.min(nextWidth, current.availableInstallWidthM * scaleFactor));

  const promoteProv = (prev: MeasurementProvenance): MeasurementProvenance =>
    prev === 'Manually Verified' ? 'Manually Verified' : 'Calibrated';

  const nextWalls = current.walls.map((w) => ({
    ...w,
    lengthM: roundM(w.lengthM * scaleFactor),
    heightM: nextCeiling,
    provenance: promoteProv(w.provenance),
  }));

  const nextOpenings = current.openings.map((o) => ({
    ...o,
    widthM:
      referenceType === 'door-width' && o.type === 'door' && (!targetOpeningOrWallId || o.id === targetOpeningOrWallId)
        ? roundM(actualMeters)
        : roundM(o.widthM * scaleFactor),
    heightM: roundM(o.heightM * Math.pow(scaleFactor, 0.35)),
    provenance: promoteProv(o.provenance),
  }));

  const nextConfidence = Math.min(92, Math.max(current.confidencePercent + 18, 72));

  return {
    measurements: {
      ...current,
      lengthM: nextLength,
      widthM: nextWidth,
      ceilingHeightM: nextCeiling,
      floorAreaSqM: nextArea,
      availableInstallLengthM: nextInstallL,
      availableInstallWidthM: nextInstallW,
      walls: nextWalls,
      openings: nextOpenings,
      overallConfidence: nextConfidence >= 78 ? 'high' : 'medium',
      confidencePercent: nextConfidence,
      insufficientDataWarning: null,
      methodSummary: `Calibrated from customer reference (${referenceLabel}: ${actualMeters.toFixed(2)} m)`,
      provenance: {
        length: promoteProv(current.provenance.length),
        width: promoteProv(current.provenance.width),
        ceilingHeight: promoteProv(current.provenance.ceilingHeight),
        floorArea: promoteProv(current.provenance.floorArea),
        installSpace: promoteProv(current.provenance.installSpace),
      },
    },
    calibration: {
      referenceType,
      referenceLabel,
      estimatedBeforeM: roundM(safeBase),
      referenceMeters: roundM(actualMeters),
      appliedScaleFactor: Math.round(scaleFactor * 1000) / 1000,
      calibratedAt: new Date().toISOString(),
    },
  };
}

export async function analyzeCapturedRoomPhotos(params: {
  images: CapturedScanPhoto[];
  calibration?: { referenceLabel: string; referenceMeters: number } | null;
  depthCapabilities: DeviceDepthCapabilities;
}): Promise<GeminiScanAnalysisResponse> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 55000);

  try {
    const response = await fetch('/api/scans/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        images: params.images.map((img) => ({
          photoId: img.photoId,
          areaId: img.areaId,
          areaLabel: img.areaLabel,
          dataUrl: img.dataUrl,
          lightingStatus: img.lightingStatus,
          blurStatus: img.blurStatus,
        })),
        calibration: params.calibration || null,
        depthCapabilities: {
          webxrDepthSensing: params.depthCapabilities.webxrDepthSensing,
          androidArcoreBridge: params.depthCapabilities.androidArcoreBridge,
        },
      }),
    });

    const data = await response.json();
    if (!response.ok) {
      throw new Error(data?.error || `Analysis request failed (${response.status})`);
    }
    return data as GeminiScanAnalysisResponse;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Analysis timed out due to a slow network connection. You can retry or calibrate measurements manually.');
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

export function buildMeasurementsFromAnalysis(
  analysis: GeminiScanAnalysisResponse['analysis'],
  depthCapabilities: DeviceDepthCapabilities
): RoomMeasurements {
  const lengthM = roundM(analysis.estimatedLengthM || 4.0);
  const widthM = roundM(analysis.estimatedWidthM || 3.4);
  const ceilingHeightM = roundM(analysis.estimatedCeilingHeightM || 2.7);
  const floorAreaSqM = roundM(lengthM * widthM);
  const availableInstallLengthM = roundM(Math.min(lengthM, analysis.availableInstallLengthM || lengthM * 0.65));
  const availableInstallWidthM = roundM(Math.min(widthM, analysis.availableInstallWidthM || widthM * 0.65));

  const baseProvenance: MeasurementProvenance = depthCapabilities.arcoreAvailable
    ? 'Camera/Depth Measured'
    : 'AI Estimated';

  const walls = (analysis.walls && analysis.walls.length > 0
    ? analysis.walls
    : [
        { id: 'front-wall', label: 'Front Wall', lengthM, heightM: ceilingHeightM },
        { id: 'back-wall', label: 'Back Wall', lengthM, heightM: ceilingHeightM },
        { id: 'left-wall', label: 'Left Wall', lengthM: widthM, heightM: ceilingHeightM },
        { id: 'right-wall', label: 'Right Wall', lengthM: widthM, heightM: ceilingHeightM },
      ]
  ).map((w) => ({
    ...w,
    lengthM: roundM(w.lengthM),
    heightM: roundM(w.heightM || ceilingHeightM),
    provenance: baseProvenance,
  }));

  const openings = (analysis.openings || []).map((o) => ({
    ...o,
    widthM: roundM(o.widthM),
    heightM: roundM(o.heightM),
    provenance: baseProvenance,
  }));

  const warning = analysis.insufficientVisualInfo
    ? analysis.insufficientInfoReason ||
      'Monocular camera captures provide approximate visual estimates only. Provide one known reference dimension to calibrate.'
    : !depthCapabilities.arcoreAvailable
      ? 'Estimated from visual cues without physical depth hardware. Calibrate with one known door, tile, or wall measurement for higher accuracy.'
      : null;

  return {
    lengthM,
    widthM,
    ceilingHeightM,
    floorAreaSqM,
    availableInstallLengthM,
    availableInstallWidthM,
    walls,
    openings,
    overallConfidence: analysis.confidenceLabel || 'medium',
    confidencePercent: Math.round(Math.min(95, Math.max(15, analysis.confidencePercent || 55))),
    insufficientDataWarning: warning,
    methodSummary: depthCapabilities.arcoreAvailable
      ? 'Depth Sensor + Gemini Multimodal Room Analysis'
      : 'AI Vision Visual Proportion Estimate (Calibration Recommended)',
    provenance: {
      length: baseProvenance,
      width: baseProvenance,
      ceilingHeight: baseProvenance,
      floorArea: baseProvenance,
      installSpace: baseProvenance,
    },
  };
}

export function buildManualFallbackMeasurements(roomType: RoomType = 'Other'): {
  roomType: RoomType;
  measurements: RoomMeasurements;
} {
  return {
    roomType,
    measurements: {
      lengthM: 4.0,
      widthM: 3.5,
      ceilingHeightM: 2.7,
      floorAreaSqM: 14.0,
      availableInstallLengthM: 2.6,
      availableInstallWidthM: 2.2,
      walls: [
        { id: 'front-wall', label: 'Front Wall', lengthM: 4.0, heightM: 2.7, provenance: 'AI Estimated' },
        { id: 'back-wall', label: 'Back Wall', lengthM: 4.0, heightM: 2.7, provenance: 'AI Estimated' },
        { id: 'left-wall', label: 'Left Wall', lengthM: 3.5, heightM: 2.7, provenance: 'AI Estimated' },
        { id: 'right-wall', label: 'Right Wall', lengthM: 3.5, heightM: 2.7, provenance: 'AI Estimated' },
      ],
      openings: [],
      overallConfidence: 'low',
      confidencePercent: 25,
      insufficientDataWarning:
        'AI analysis could not be completed automatically. Please enter or calibrate your real room measurements below.',
      methodSummary: 'Manual Entry / Calibration Pending',
      provenance: {
        length: 'AI Estimated',
        width: 'AI Estimated',
        ceilingHeight: 'AI Estimated',
        floorArea: 'AI Estimated',
        installSpace: 'AI Estimated',
      },
    },
  };
}

export function computeScanProgressPercent(capturedAreaIds: ScanAreaId[]): number {
  const unique = new Set(capturedAreaIds);
  const requiredAreas = ['front-wall', 'right-wall', 'back-wall', 'left-wall', 'floor', 'openings'];
  let score = 0;
  requiredAreas.forEach((id) => {
    if (unique.has(id as ScanAreaId)) score += 13;
  });
  if (unique.has('ceiling')) score += 11;
  if (unique.has('obstacles')) score += 11;
  return Math.min(100, score);
}
