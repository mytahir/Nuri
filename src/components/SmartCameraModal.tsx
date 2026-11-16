import React, { useCallback, useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Camera,
  CheckCircle2,
  Eye,
  FolderOpen,
  Grid3X3,
  Loader2,
  Lock,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Ruler,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  CalibrationInfo,
  CapturedScanPhoto,
  DetectedFeatureItem,
  DeviceDepthCapabilities,
  RegisteredBusiness,
  RoomMeasurements,
  RoomType,
  SCAN_AREA_GUIDANCE,
  ScanAreaId,
  SpaceScanRecord,
  UnitSystem,
} from '../types/spaceScan';
import {
  analyzeCanvasQuality,
  analyzeCapturedRoomPhotos,
  buildManualFallbackMeasurements,
  buildMeasurementsFromAnalysis,
  captureCompressedPhotoFromVideo,
  detectDeviceDepthCapabilities,
  formatDimension,
  processUploadedPhotoFile,
  roundM,
} from '../services/depthAndVisionService';
import {
  auth,
  deleteCustomerScan,
  listCustomerScans,
  loadScanPhotos,
  saveCustomerScan,
  signOutCustomer,
  submitQuotationRequest,
  subscribeAuthState,
  verifyFirestoreConnection,
} from '../services/firebaseService';
import { notifyBusinessOnNewRequest } from '../services/fcmService';
import { formatSpaceProductLine } from '../constants/spaceCategories';
import { SpaceMeasurementReport } from './SpaceMeasurementReport';
import { ScanResultsPage } from './ScanResultsPage';
import { SavedScansPanel } from './SavedScansModal';

type ModalStage = 'camera' | 'analyzing' | 'report' | 'results' | 'saved';
type PermissionState = 'prompt' | 'requesting' | 'granted' | 'denied' | 'unavailable';
type ScanRunState = 'ready' | 'scanning' | 'paused';
type ViewOverlayMode = 'live' | 'measurement' | 'grid';

interface Point2D {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
}

export const SmartCameraModal: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [stage, setStage] = useState<ModalStage>('camera');

  // Firebase Auth & Saved Scans
  const [user, setUser] = useState<User | null>(null);
  const [savedScans, setSavedScans] = useState<SpaceScanRecord[]>([]);
  const [loadingSaved, setLoadingSaved] = useState(false);
  const [isSavingCloud, setIsSavingCloud] = useState(false);

  // Camera Hardware & Permission State
  const [permission, setPermission] = useState<PermissionState>('prompt');
  const [streamVersion, setStreamVersion] = useState(0);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [scanRunState, setScanRunState] = useState<ScanRunState>('scanning');
  const [overlayMode, setOverlayMode] = useState<ViewOverlayMode>('live');
  const [depthCaps, setDepthCaps] = useState<DeviceDepthCapabilities>({
    webxrSupported: false,
    webxrDepthSensing: false,
    androidArcoreBridge: false,
    arcoreAvailable: false,
    modeLabel: '2D Camera',
  });

  // Live Quality Diagnostics
  const [liveLightStatus, setLiveLightStatus] = useState<'good' | 'low'>('good');
  const [liveBlurStatus, setLiveBlurStatus] = useState<'sharp' | 'blurry'>('sharp');
  const [captureWarning, setCaptureWarning] = useState<string | null>(null);

  // Interactive Live Camera Multi-Line Ruler State (normalized 0..1 across viewport)
  interface MeasureLine {
    id: string;
    a: Point2D;
    b: Point2D;
  }
  const [measureLines, setMeasureLines] = useState<MeasureLine[]>([
    { id: 'mline_1', a: { x: 0.25, y: 0.52 }, b: { x: 0.75, y: 0.52 } },
  ]);
  const [activeLineId, setActiveLineId] = useState<string>('mline_1');
  const [deleteTargetLineId, setDeleteTargetLineId] = useState<string | null>(null);
  const [pendingStartPt, setPendingStartPt] = useState<Point2D | null>(null);
  const [placingNextPoint, setPlacingNextPoint] = useState<'A' | 'B'>('B');
  const [metersPerScreenWidth, setMetersPerScreenWidth] = useState<number>(3.2);
  const [calInputM, setCalInputM] = useState<string>('0.90');
  const [savedLiveToast, setSavedLiveToast] = useState<string | null>(null);
  const dragEndpointRef = useRef<Array<{ lineId: string; end: 'a' | 'b' }> | null>(null);

  // Guided Multi-Angle Captures
  const [activeAreaIdx, setActiveAreaIdx] = useState(0);
  const [photos, setPhotos] = useState<CapturedScanPhoto[]>([]);
  const [isCapturing, setIsCapturing] = useState(false);
  const [captureFlash, setCaptureFlash] = useState(false);
  const [showPrivacyConfirm, setShowPrivacyConfirm] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  // Active Scan Record State
  const [activeScanId, setActiveScanId] = useState<string>(() => `scan_${Date.now()}`);
  const [roomType, setRoomType] = useState<RoomType>('Living room');
  const [selectedSpaceOption, setSelectedSpaceOption] = useState<string | null>(null);
  const [unit, setUnit] = useState<UnitSystem>('m');
  const [measurements, setMeasurements] = useState<RoomMeasurements>(
    () => buildManualFallbackMeasurements('Living room').measurements
  );
  const [calibration, setCalibration] = useState<CalibrationInfo | null>(null);
  const [detectedFeatures, setDetectedFeatures] = useState<DetectedFeatureItem[]>([]);
  const [obstructions, setObstructions] = useState<string[]>([]);
  const [confirmationStatus, setConfirmationStatus] = useState<'pending' | 'confirmed'>('pending');
  const [vendorShareConsent, setVendorShareConsent] = useState(false);
  const [quotationSubmittedId, setQuotationSubmittedId] = useState<string | null>(null);
  const [quotationPushNote, setQuotationPushNote] = useState<string | null>(null);
  const [createdAt, setCreatedAt] = useState<string>(() => new Date().toISOString());

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Pinch-to-Zoom & Pan State for Smart Camera <video> Preview
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [panOffset, setPanOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const lastGestureAtRef = useRef<number>(0);
  const pinchStateRef = useRef<{
    isPinching: boolean;
    startDistance: number;
    startZoom: number;
    startPanX: number;
    startPanY: number;
    startMidOffsetX: number;
    startMidOffsetY: number;
    isPanning: boolean;
    panStartClientX: number;
    panStartClientY: number;
    didMoveGesture: boolean;
  }>({
    isPinching: false,
    startDistance: 0,
    startZoom: 1,
    startPanX: 0,
    startPanY: 0,
    startMidOffsetX: 0,
    startMidOffsetY: 0,
    isPanning: false,
    panStartClientX: 0,
    panStartClientY: 0,
    didMoveGesture: false,
  });

  const clampPanOffset = useCallback((x: number, y: number, zoom: number) => {
    if (zoom <= 1.01) return { x: 0, y: 0 };
    const rect = viewportRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) {
      return { x: 0, y: 0 };
    }
    const maxPanX = ((zoom - 1) * rect.width) / 2;
    const maxPanY = ((zoom - 1) * rect.height) / 2;
    return {
      x: Math.min(maxPanX, Math.max(-maxPanX, x)),
      y: Math.min(maxPanY, Math.max(-maxPanY, y)),
    };
  }, []);

  const resetPreviewZoom = useCallback(() => {
    setZoomLevel(1);
    setPanOffset({ x: 0, y: 0 });
    pinchStateRef.current.isPinching = false;
    pinchStateRef.current.isPanning = false;
  }, []);

  const currentArea = SCAN_AREA_GUIDANCE[activeAreaIdx] || SCAN_AREA_GUIDANCE[0];
  const capturedAreaIds = Array.from(new Set(photos.map((p) => p.areaId))) as ScanAreaId[];

  // Compute live span in metres for any measurement line and the active line
  const aspectRatio =
    typeof window !== 'undefined' && window.innerHeight > 0
      ? window.innerWidth / window.innerHeight
      : 1.5;
  const hardwareDepthSpan =
    typeof window !== 'undefined' &&
    window.NuurAndroidBridge &&
    typeof window.NuurAndroidBridge.getLastDepthSpanMeters === 'function'
      ? window.NuurAndroidBridge.getLastDepthSpanMeters()
      : null;

  const computeLineMetrics = useCallback(
    (a: Point2D, b: Point2D, totalLines: number) => {
      const ldx = b.x - a.x;
      const ldy = b.y - a.y;
      const dist = Math.sqrt(ldx * ldx + (ldy / aspectRatio) * (ldy / aspectRatio));
      const meters = roundM(
        hardwareDepthSpan && hardwareDepthSpan > 0 && totalLines === 1
          ? hardwareDepthSpan
          : dist * metersPerScreenWidth
      );
      return { normDist: dist, meters };
    },
    [aspectRatio, hardwareDepthSpan, metersPerScreenWidth]
  );

  const activeMeasureLine =
    measureLines.find((l) => l.id === activeLineId) || measureLines[0] || null;
  const activeLineMetrics = activeMeasureLine
    ? computeLineMetrics(activeMeasureLine.a, activeMeasureLine.b, measureLines.length)
    : { normDist: 0, meters: 0 };
  const normDist = activeLineMetrics.normDist;
  const liveSpanMeters = activeLineMetrics.meters;

  const stopCameraStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const startCameraStream = useCallback(
    async (requestedFacing: 'environment' | 'user') => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setPermission('unavailable');
        return;
      }

      stopCameraStream();
      setPermission('requesting');

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: requestedFacing },
              width: { ideal: 1920 },
              height: { ideal: 1080 },
            },
            audio: false,
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }

        streamRef.current = stream;
        setPermission('granted');
        setStreamVersion((v) => v + 1);
      } catch (err) {
        const name = err instanceof Error ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setPermission('denied');
        } else {
          setPermission('unavailable');
        }
      }
    },
    [stopCameraStream]
  );

  // Lock underlying home page scroll while full-screen camera/results view is open
  useEffect(() => {
    if (!isOpen) return;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
    };
  }, [isOpen]);

  // Attach active MediaStream reliably whenever <video> is mounted in stage === 'camera'
  useEffect(() => {
    if (!isOpen || stage !== 'camera' || permission !== 'granted') return;
    const videoEl = videoRef.current;
    const stream = streamRef.current;
    if (!videoEl || !stream) return;

    if (videoEl.srcObject !== stream) {
      videoEl.srcObject = stream;
    }
    videoEl.muted = true;
    videoEl.playsInline = true;
    videoEl.play().catch(() => {});
  }, [isOpen, stage, permission, streamVersion]);

  // Boot Firebase auth listener & FAB listener
  useEffect(() => {
    verifyFirestoreConnection().catch(() => {});
    const unsub = subscribeAuthState((u) => {
      setUser(u);
      if (u) {
        setCaptureWarning((prev) =>
          prev && prev.toLowerCase().includes('sign in') ? null : prev
        );
      }
    });

    const openCameraDirectly = async () => {
      setIsOpen(true);
      setStage('camera');
      document.body.classList.remove('menu', 'search', 'drawer');
      document.body.classList.add('cam-open');
      const caps = await detectDeviceDepthCapabilities();
      setDepthCaps(caps);

      if (navigator.permissions && navigator.permissions.query) {
        try {
          const st = await navigator.permissions.query({ name: 'camera' as PermissionName });
          if (st.state === 'granted') {
            startCameraStream(facingMode);
          } else if (st.state === 'denied') {
            setPermission('denied');
          } else {
            setPermission('prompt');
          }
        } catch {
          setPermission('prompt');
        }
      }
    };

    const handleOpenEvent = async () => {
      const fabEl = document.getElementById('smart-cam-fab');
      if (fabEl?.getAttribute('data-mode') === 'business') {
        window.dispatchEvent(
          new CustomEvent('nuur:open-auth', { detail: { preferredView: 'business-home' } })
        );
        return;
      }
      await openCameraDirectly();
    };

    const handleDirectCameraEvent = () => {
      void openCameraDirectly();
    };

    const fab = document.getElementById('smart-cam-fab');
    if (fab) {
      fab.addEventListener('click', handleOpenEvent);
    }
    window.addEventListener('nuur:open-camera', handleDirectCameraEvent);

    return () => {
      unsub();
      if (fab) fab.removeEventListener('click', handleOpenEvent);
      window.removeEventListener('nuur:open-camera', handleDirectCameraEvent);
      stopCameraStream();
    };
  }, [facingMode, startCameraStream, stopCameraStream]);

  // Real-time lighting & blur monitor while camera stream is live
  useEffect(() => {
    if (!isOpen || stage !== 'camera' || permission !== 'granted') return;
    const interval = setInterval(() => {
      const video = videoRef.current;
      if (!video || !video.videoWidth || !video.videoHeight) return;
      const c = document.createElement('canvas');
      c.width = 160;
      c.height = 120;
      const ctx = c.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, c.width, c.height);
      const q = analyzeCanvasQuality(c);
      setLiveLightStatus(q.lightingStatus);
      setLiveBlurStatus(q.blurStatus);
    }, 1400);
    return () => clearInterval(interval);
  }, [isOpen, stage, permission]);

  // Escape key closes modal cleanly
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleCloseModal();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const handleCloseModal = () => {
    stopCameraStream();
    resetPreviewZoom();
    setShowPrivacyConfirm(false);
    setIsOpen(false);
    document.body.classList.remove('cam-open');
  };

  const refreshSavedScans = async (targetUser: User | null = user) => {
    if (!targetUser) return;
    setLoadingSaved(true);
    try {
      const list = await listCustomerScans(targetUser.uid);
      setSavedScans(list);
    } catch (err) {
      console.error('Failed to list saved scans:', err);
    } finally {
      setLoadingSaved(false);
    }
  };

  const handleSignIn = async () => {
    window.dispatchEvent(
      new CustomEvent('nuur:open-auth', {
        detail: {
          onClientSignedIn: () => {
            if (auth.currentUser) {
              setUser(auth.currentUser);
              refreshSavedScans(auth.currentUser);
            }
          },
        },
      })
    );
  };

  const handleSignOut = async () => {
    await signOutCustomer();
    setUser(null);
    setSavedScans([]);
  };

  // --- TouchEvent Pinch-to-Zoom & Pan Handlers on the <video> preview element ---
  const handleVideoTouchStart = (e: React.TouchEvent<HTMLVideoElement>) => {
    if (permission !== 'granted') return;

    if (e.touches.length === 2) {
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
      const rect = viewportRef.current?.getBoundingClientRect();
      const midX = (t1.clientX + t2.clientX) / 2;
      const midY = (t1.clientY + t2.clientY) / 2;
      const midOffsetX = rect ? midX - (rect.left + rect.width / 2) : 0;
      const midOffsetY = rect ? midY - (rect.top + rect.height / 2) : 0;

      pinchStateRef.current = {
        ...pinchStateRef.current,
        isPinching: true,
        isPanning: false,
        startDistance: Math.max(10, dist),
        startZoom: zoomLevel,
        startPanX: panOffset.x,
        startPanY: panOffset.y,
        startMidOffsetX: midOffsetX,
        startMidOffsetY: midOffsetY,
        didMoveGesture: true,
      };
      lastGestureAtRef.current = Date.now();
    } else if (e.touches.length === 1 && zoomLevel > 1.02) {
      const t = e.touches[0];
      pinchStateRef.current = {
        ...pinchStateRef.current,
        isPinching: false,
        isPanning: true,
        panStartClientX: t.clientX,
        panStartClientY: t.clientY,
        startPanX: panOffset.x,
        startPanY: panOffset.y,
        didMoveGesture: false,
      };
    }
  };

  const handleVideoTouchMove = (e: React.TouchEvent<HTMLVideoElement>) => {
    if (permission !== 'granted') return;

    if (e.touches.length === 2 && pinchStateRef.current.isPinching) {
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
      const ratio = dist / Math.max(10, pinchStateRef.current.startDistance);
      const rawNextZoom = pinchStateRef.current.startZoom * ratio;
      const nextZoom =
        rawNextZoom <= 1.02
          ? 1
          : Math.min(4, Math.max(1, Math.round(rawNextZoom * 100) / 100));

      const zoomRatio = nextZoom / Math.max(1, pinchStateRef.current.startZoom);
      const targetPanX =
        pinchStateRef.current.startPanX * zoomRatio +
        pinchStateRef.current.startMidOffsetX * (1 - zoomRatio);
      const targetPanY =
        pinchStateRef.current.startPanY * zoomRatio +
        pinchStateRef.current.startMidOffsetY * (1 - zoomRatio);

      setZoomLevel(nextZoom);
      setPanOffset(clampPanOffset(targetPanX, targetPanY, nextZoom));
      pinchStateRef.current.didMoveGesture = true;
      lastGestureAtRef.current = Date.now();
    } else if (
      e.touches.length === 1 &&
      pinchStateRef.current.isPanning &&
      zoomLevel > 1.02
    ) {
      const t = e.touches[0];
      const dxPan = t.clientX - pinchStateRef.current.panStartClientX;
      const dyPan = t.clientY - pinchStateRef.current.panStartClientY;
      if (Math.hypot(dxPan, dyPan) > 4) {
        pinchStateRef.current.didMoveGesture = true;
        lastGestureAtRef.current = Date.now();
      }
      setPanOffset(
        clampPanOffset(
          pinchStateRef.current.startPanX + dxPan,
          pinchStateRef.current.startPanY + dyPan,
          zoomLevel
        )
      );
    }
  };

  const handleVideoTouchEnd = (e: React.TouchEvent<HTMLVideoElement>) => {
    if (e.touches.length < 2) {
      pinchStateRef.current.isPinching = false;
    }
    if (e.touches.length === 0) {
      if (pinchStateRef.current.didMoveGesture) {
        lastGestureAtRef.current = Date.now();
      }
      pinchStateRef.current.isPanning = false;
      pinchStateRef.current.didMoveGesture = false;
    } else if (e.touches.length === 1 && zoomLevel > 1.02) {
      const t = e.touches[0];
      pinchStateRef.current.isPanning = true;
      pinchStateRef.current.panStartClientX = t.clientX;
      pinchStateRef.current.panStartClientY = t.clientY;
      pinchStateRef.current.startPanX = panOffset.x;
      pinchStateRef.current.startPanY = panOffset.y;
    }
  };

  // --- Endpoint Dragging for Measurement Corners (moves shared corners together) ---
  const startDragEndpoint = (lineId: string, end: 'a' | 'b', originPt: Point2D) => {
    const linked: Array<{ lineId: string; end: 'a' | 'b' }> = [];
    measureLines.forEach((l) => {
      if (Math.hypot(l.a.x - originPt.x, l.a.y - originPt.y) < 0.015) {
        linked.push({ lineId: l.id, end: 'a' });
      }
      if (Math.hypot(l.b.x - originPt.x, l.b.y - originPt.y) < 0.015) {
        linked.push({ lineId: l.id, end: 'b' });
      }
    });
    if (linked.length === 0) {
      linked.push({ lineId, end });
    }
    dragEndpointRef.current = linked;
    setActiveLineId(lineId);
    setDeleteTargetLineId(null);
  };

  useEffect(() => {
    const onPointerMove = (ev: PointerEvent) => {
      const targets = dragEndpointRef.current;
      if (!targets || targets.length === 0) return;
      const rect = viewportRef.current?.getBoundingClientRect();
      if (!rect || rect.width === 0 || rect.height === 0) return;

      const nx = Math.min(0.95, Math.max(0.05, (ev.clientX - rect.left) / rect.width));
      const ny = Math.min(0.84, Math.max(0.12, (ev.clientY - rect.top) / rect.height));

      setMeasureLines((prev) =>
        prev.map((line) => {
          const moveA = targets.some((t) => t.lineId === line.id && t.end === 'a');
          const moveB = targets.some((t) => t.lineId === line.id && t.end === 'b');
          if (!moveA && !moveB) return line;
          return {
            ...line,
            a: moveA ? { x: nx, y: ny } : line.a,
            b: moveB ? { x: nx, y: ny } : line.b,
          };
        })
      );
      lastGestureAtRef.current = Date.now();
    };

    const onPointerUp = () => {
      if (dragEndpointRef.current) {
        dragEndpointRef.current = null;
        lastGestureAtRef.current = Date.now();
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, []);

  // --- Add Additional Corner Measurement from Edge (+) ---
  const handleAddMeasurementFromEdge = (anchorPt: Point2D, oppositePt: Point2D) => {
    const vx = anchorPt.x - oppositePt.x;
    const vy = anchorPt.y - oppositePt.y;
    const len = Math.hypot(vx, vy) || 0.3;
    const perpX = -vy / len;
    const perpY = vx / len;

    const cand1X = anchorPt.x + perpX * 0.24;
    const cand1Y = anchorPt.y + perpY * 0.22;
    const cand2X = anchorPt.x - perpX * 0.24;
    const cand2Y = anchorPt.y - perpY * 0.22;

    const d1 = Math.hypot(cand1X - 0.5, cand1Y - 0.48);
    const d2 = Math.hypot(cand2X - 0.5, cand2Y - 0.48);
    const useFirst = d1 <= d2;

    const nextB: Point2D = {
      x: Math.min(0.92, Math.max(0.08, useFirst ? cand1X : cand2X)),
      y: Math.min(0.80, Math.max(0.15, useFirst ? cand1Y : cand2Y)),
    };

    const newId = `mline_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setMeasureLines((prev) => [...prev, { id: newId, a: { ...anchorPt }, b: nextB }]);
    setActiveLineId(newId);
    setPlacingNextPoint('B');
    setDeleteTargetLineId(null);
    setPendingStartPt(null);
  };

  // --- Delete Specific Dashed Line (first, last, or any) ---
  const handleDeleteMeasurementLine = (lineId: string) => {
    setMeasureLines((prev) => {
      const remaining = prev.filter((l) => l.id !== lineId);
      if (activeLineId === lineId) {
        setActiveLineId(remaining[remaining.length - 1]?.id || '');
      }
      return remaining;
    });
    setDeleteTargetLineId(null);
  };

  // --- Interactive Live Camera Tap-to-Measure Handlers ---
  const handleViewportTapForMeasure = (e: React.MouseEvent<HTMLDivElement>) => {
    if (Date.now() - lastGestureAtRef.current < 280) return;
    if (overlayMode !== 'measurement' || permission !== 'granted') return;

    if (deleteTargetLineId) {
      setDeleteTargetLineId(null);
      return;
    }

    const rect = viewportRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;

    const nx = Math.min(0.95, Math.max(0.05, (e.clientX - rect.left) / rect.width));
    const ny = Math.min(0.84, Math.max(0.12, (e.clientY - rect.top) / rect.height));

    if (measureLines.length === 0) {
      if (!pendingStartPt) {
        setPendingStartPt({ x: nx, y: ny });
      } else {
        const newId = `mline_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        setMeasureLines([{ id: newId, a: pendingStartPt, b: { x: nx, y: ny } }]);
        setActiveLineId(newId);
        setPendingStartPt(null);
        setPlacingNextPoint('B');
      }
      return;
    }

    const targetId = activeMeasureLine?.id || measureLines[0].id;
    if (placingNextPoint === 'A') {
      setMeasureLines((prev) =>
        prev.map((l) => (l.id === targetId ? { ...l, a: { x: nx, y: ny } } : l))
      );
      setPlacingNextPoint('B');
    } else {
      setMeasureLines((prev) =>
        prev.map((l) => (l.id === targetId ? { ...l, b: { x: nx, y: ny } } : l))
      );
      setPlacingNextPoint('A');
    }
  };

  const handleCalibrateLiveScale = () => {
    const knownM = Number(calInputM);
    if (!Number.isFinite(knownM) || knownM <= 0.05 || normDist <= 0.02) return;
    const nextMetersPerScreen = knownM / normDist;
    setMetersPerScreenWidth(nextMetersPerScreen);

    const cal: CalibrationInfo = {
      referenceType: 'custom',
      referenceLabel: 'Live Camera Reference Span',
      estimatedBeforeM: liveSpanMeters,
      referenceMeters: roundM(knownM),
      appliedScaleFactor: Math.round((knownM / Math.max(0.1, liveSpanMeters)) * 1000) / 1000,
      calibratedAt: new Date().toISOString(),
    };
    setCalibration(cal);
    setSavedLiveToast(`Calibrated: 1 span = ${knownM.toFixed(2)} m`);
    setTimeout(() => setSavedLiveToast(null), 2400);
  };

  const handleApplyLiveSpanToRoom = (target: 'length' | 'width' | 'ceiling') => {
    const next = { ...measurements, provenance: { ...measurements.provenance } };
    const val = liveSpanMeters;
    const tag = calibration
      ? ('Calibrated' as const)
      : depthCaps.arcoreAvailable
        ? ('Camera/Depth Measured' as const)
        : ('AI Estimated' as const);

    if (target === 'length') {
      next.lengthM = val;
      next.provenance.length = tag;
    } else if (target === 'width') {
      next.widthM = val;
      next.provenance.width = tag;
    } else {
      next.ceilingHeightM = val;
      next.provenance.ceilingHeight = tag;
    }
    next.floorAreaSqM = roundM(next.lengthM * next.widthM);
    next.provenance.floorArea = tag;
    setMeasurements(next);
    setSavedLiveToast(`Saved ${target}: ${formatDimension(val, unit)}`);
    setTimeout(() => setSavedLiveToast(null), 2200);
  };

  // --- 10 Required Camera Controls ---
  const handleLiveView = () => {
    setStage('camera');
    setOverlayMode('live');
    if (permission !== 'granted') {
      startCameraStream(facingMode);
    }
  };

  const handleStartScanning = () => {
    setStage('camera');
    setScanRunState('scanning');
    setCaptureWarning(null);
    if (permission !== 'granted') {
      startCameraStream(facingMode);
    }
  };

  const handlePauseScanning = () => {
    setScanRunState('paused');
  };

  const handleResumeScanning = () => {
    setScanRunState('scanning');
  };

  const handleSwitchCamera = () => {
    const nextFacing = facingMode === 'environment' ? 'user' : 'environment';
    resetPreviewZoom();
    setFacingMode(nextFacing);
    startCameraStream(nextFacing);
  };

  const handleToggleMeasurementPreview = () => {
    setOverlayMode((prev) => (prev === 'measurement' ? 'live' : 'measurement'));
  };

  const handleToggleGridView = () => {
    setOverlayMode((prev) => (prev === 'grid' ? 'live' : 'grid'));
  };

  const handleCapture = async () => {
    if (isCapturing) return;
    const activeUser = user || auth.currentUser;
    if (!activeUser) {
      setCaptureWarning('Please sign in to capture photos');
      handleSignIn();
      return;
    }
    const video = videoRef.current;
    if (!video || !video.videoWidth || permission !== 'granted') {
      setCaptureWarning('Enable camera first');
      return;
    }
    if (scanRunState === 'ready') {
      setScanRunState('scanning');
    }

    setIsCapturing(true);
    setCaptureFlash(true);
    window.setTimeout(() => setCaptureFlash(false), 160);

    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => window.setTimeout(resolve, 260))
    );

    try {
      const rect = viewportRef.current?.getBoundingClientRect();
      const captured = captureCompressedPhotoFromVideo(
        video,
        currentArea,
        rect && zoomLevel > 1.01
          ? {
              zoom: zoomLevel,
              panX: panOffset.x,
              panY: panOffset.y,
              viewportWidth: rect.width,
              viewportHeight: rect.height,
            }
          : undefined
      );
      if (!captured) {
        setCaptureWarning('Could not capture frame — try again');
        return;
      }

      setPhotos((prev) => [...prev, captured]);
      if (captured.blurStatus === 'blurry') {
        setCaptureWarning('Captured (slightly blurry — hold steady)');
      } else if (captured.lightingStatus === 'low') {
        setCaptureWarning('Captured (low lighting)');
      } else {
        setCaptureWarning(null);
        setSavedLiveToast(`Captured ${currentArea.label}`);
        window.setTimeout(() => {
          setSavedLiveToast((cur) =>
            cur === `Captured ${currentArea.label}` ? null : cur
          );
        }, 1600);
      }

      const updatedSet = new Set([...capturedAreaIds, currentArea.id]);
      const nextUncaptured = SCAN_AREA_GUIDANCE.findIndex((g) => !updatedSet.has(g.id));
      if (nextUncaptured !== -1) {
        setActiveAreaIdx(nextUncaptured);
      }
    } finally {
      setIsCapturing(false);
    }
  };

  const handleRetakeScan = () => {
    resetPreviewZoom();
    setPhotos([]);
    setActiveAreaIdx(0);
    setScanRunState('scanning');
    setCaptureWarning(null);
    setAnalysisError(null);
    setCalibration(null);
    setDetectedFeatures([]);
    setObstructions([]);
    setSelectedSpaceOption(null);
    setConfirmationStatus('pending');
    setVendorShareConsent(false);
    setQuotationSubmittedId(null);
    setActiveScanId(`scan_${Date.now()}`);
    setCreatedAt(new Date().toISOString());
    setStage('camera');
    if (permission !== 'granted') {
      startCameraStream(facingMode);
    }
  };

  const handleFinishScanClick = () => {
    if (photos.length === 0) {
      setCaptureWarning('Capture at least 1 photo');
      return;
    }
    setCaptureWarning(null);
    setShowPrivacyConfirm(true);
  };

  const handleConfirmUploadAndAnalyze = async () => {
    setShowPrivacyConfirm(false);
    setStage('analyzing');
    setAnalysisError(null);
    stopCameraStream();

    try {
      const res = await analyzeCapturedRoomPhotos({
        images: photos,
        calibration: calibration
          ? { referenceLabel: calibration.referenceLabel, referenceMeters: calibration.referenceMeters }
          : null,
        depthCapabilities: depthCaps,
      });

      const { analysis } = res;
      const nextMeasurements = buildMeasurementsFromAnalysis(analysis, depthCaps);
      const nextFeatures: DetectedFeatureItem[] = (analysis.detectedFeatures || []).map((f) => ({
        ...f,
        confirmedByCustomer: f.confident,
      }));
      const defaultOpt = formatSpaceProductLine(analysis.roomType);

      setRoomType(analysis.roomType);
      setSelectedSpaceOption(defaultOpt);
      setMeasurements(nextMeasurements);
      setDetectedFeatures(nextFeatures);
      setObstructions(analysis.obstructions || []);
      setConfirmationStatus('pending');
      setStage('results');

      if (user) {
        await persistScanToFirestore(
          user,
          analysis.roomType,
          nextMeasurements,
          calibration,
          nextFeatures,
          analysis.obstructions || [],
          'pending',
          vendorShareConsent,
          defaultOpt
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to analyze photographs right now.';
      setAnalysisError(msg);
      const fallback = buildManualFallbackMeasurements(roomType);
      setMeasurements(fallback.measurements);
      setStage('report');
    }
  };

  const handleFallbackFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const activeUser = user || auth.currentUser;
    if (!activeUser) {
      e.target.value = '';
      setCaptureWarning('Please sign in to capture or upload photos');
      handleSignIn();
      return;
    }
    try {
      const uploaded: CapturedScanPhoto[] = [];
      for (let i = 0; i < Math.min(files.length, 6); i++) {
        const photo = await processUploadedPhotoFile(files[i], currentArea);
        uploaded.push(photo);
      }
      setPhotos((prev) => [...prev, ...uploaded]);
      setCaptureWarning(null);
    } catch (err) {
      setCaptureWarning(err instanceof Error ? err.message : 'Unable to read photo.');
    } finally {
      e.target.value = '';
    }
  };

  const buildScanRecord = (
    overrideRoomType = roomType,
    overrideMeas = measurements,
    overrideCal = calibration,
    overrideFeats = detectedFeatures,
    overrideObs = obstructions,
    overrideConfStatus = confirmationStatus,
    overrideConsent = vendorShareConsent,
    overrideSpaceOption = selectedSpaceOption
  ): SpaceScanRecord => ({
    scanId: activeScanId,
    customerId: user?.uid || 'guest',
    roomType: overrideRoomType,
    confirmationStatus: overrideConfStatus,
    vendorShareConsent: overrideConsent,
    quotationRequestedAt: null,
    selectedSpaceOption: overrideSpaceOption ? overrideSpaceOption.slice(0, 120) : null,
    preferredUnit: unit,
    measurements: overrideMeas,
    calibration: overrideCal,
    detectedFeatures: overrideFeats,
    obstructions: overrideObs,
    capturedAreaIds,
    photoCount: photos.length,
    createdAt,
    updatedAt: new Date().toISOString(),
  });

  const persistScanToFirestore = async (
    targetUser: User,
    rt = roomType,
    meas = measurements,
    cal = calibration,
    feats = detectedFeatures,
    obs = obstructions,
    confStatus = confirmationStatus,
    consent = vendorShareConsent,
    spaceOption = selectedSpaceOption
  ) => {
    setIsSavingCloud(true);
    try {
      const record = buildScanRecord(rt, meas, cal, feats, obs, confStatus, consent, spaceOption);
      await saveCustomerScan(targetUser, record, photos);
      await refreshSavedScans(targetUser);
    } catch (err) {
      console.error('Error saving scan to Firestore:', err);
    } finally {
      setIsSavingCloud(false);
    }
  };

  const handleConfirmMeasurementsAndViewResults = async () => {
    setConfirmationStatus('confirmed');
    if (user) {
      await persistScanToFirestore(
        user,
        roomType,
        measurements,
        calibration,
        detectedFeatures,
        obstructions,
        'confirmed',
        vendorShareConsent,
        selectedSpaceOption
      );
    }
    setStage('results');
  };

  const handleDeleteCurrentScan = async () => {
    if (user) {
      await deleteCustomerScan(activeScanId);
      await refreshSavedScans(user);
    }
    handleRetakeScan();
  };

  const handleOpenSavedScan = async (record: SpaceScanRecord) => {
    setActiveScanId(record.scanId);
    setRoomType(record.roomType);
    setSelectedSpaceOption(record.selectedSpaceOption || null);
    setUnit(record.preferredUnit || 'm');
    setMeasurements(record.measurements);
    setCalibration(record.calibration || null);
    setDetectedFeatures(record.detectedFeatures || []);
    setObstructions(record.obstructions || []);
    setConfirmationStatus(record.confirmationStatus || 'confirmed');
    setVendorShareConsent(Boolean(record.vendorShareConsent));
    setCreatedAt(record.createdAt);
    setQuotationSubmittedId(null);
    setQuotationPushNote(null);

    const loadedPhotos = await loadScanPhotos(record.scanId);
    setPhotos(loadedPhotos);
    setStage('results');
  };

  const handleSubmitQuotation = async (
    productLine: string,
    notes: string,
    consentChecked: boolean,
    selectedBusiness: RegisteredBusiness | null
  ) => {
    if (!user) return;
    setIsSavingCloud(true);
    setQuotationPushNote(null);
    try {
      const boundedOption = productLine.slice(0, 120);
      setSelectedSpaceOption(boundedOption);
      const record = buildScanRecord(
        roomType,
        measurements,
        calibration,
        detectedFeatures,
        obstructions,
        'confirmed',
        consentChecked,
        boundedOption
      );
      setVendorShareConsent(consentChecked);
      await saveCustomerScan(user, record, photos);
      const reqId = await submitQuotationRequest({
        user,
        scan: record,
        selectedProductLine: boundedOption,
        notes,
        selectedBusiness,
        photos,
      });
      if (selectedBusiness) {
        const pushRes = await notifyBusinessOnNewRequest({
          user,
          businessId: selectedBusiness.businessId,
          businessName: selectedBusiness.businessName,
          requestId: reqId,
          roomType,
          customerName: user.displayName || user.email || 'noor-smart Customer',
        });
        if (pushRes.sent > 0) {
          setQuotationPushNote(
            `Push notification delivered to ${selectedBusiness.businessName} (${pushRes.sent} device${pushRes.sent === 1 ? '' : 's'}).`
          );
        } else {
          setQuotationPushNote(
            `Saved to ${selectedBusiness.businessName}'s dashboard (${pushRes.reason || 'store has not enabled device push alerts yet'}).`
          );
        }
      }
      setQuotationSubmittedId(reqId);
    } finally {
      setIsSavingCloud(false);
    }
  };

  if (!isOpen) return null;

  const activeScanRecord = buildScanRecord();

  return (
    <div
      className="fixed inset-0 z-[120] overflow-hidden bg-black text-white"
      role="dialog"
      aria-modal="true"
      aria-label="noor-smart Camera"
    >
      {/* STAGE 1: CLEAN FULL-SCREEN TRANSPARENT CAMERA VIEWFINDER */}
      {stage === 'camera' && (
        <div
          ref={viewportRef}
          onClick={handleViewportTapForMeasure}
          className="relative h-full w-full overflow-hidden bg-black"
        >
          {/* Full-bleed Live Camera Vision (with Pinch-to-Zoom TouchEvent handlers) */}
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            onTouchStart={handleVideoTouchStart}
            onTouchMove={handleVideoTouchMove}
            onTouchEnd={handleVideoTouchEnd}
            onTouchCancel={handleVideoTouchEnd}
            style={{
              touchAction: 'none',
              transform: `translate3d(${panOffset.x}px, ${panOffset.y}px, 0) scale(${zoomLevel})`,
              transformOrigin: 'center center',
            }}
            className="absolute inset-0 h-full w-full object-cover will-change-transform"
          />

          {/* Camera Shutter Flash Feedback */}
          {captureFlash && (
            <div className="pointer-events-none absolute inset-0 z-20 bg-white/65 transition-opacity duration-150" />
          )}

          {/* Capturing Loader Pill */}
          {isCapturing && (
            <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
              <div className="inline-flex items-center gap-2 rounded-full bg-black/75 px-4 py-2 text-xs font-semibold text-[#f7d23a] shadow-xl backdrop-blur-md">
                <Loader2 className="h-4 w-4 animate-spin" />
                Capturing photo…
              </div>
            </div>
          )}

          {/* Grid View Overlay */}
          {permission === 'granted' && overlayMode === 'grid' && (
            <div
              className="pointer-events-none absolute inset-0 z-10"
              style={{
                backgroundImage:
                  'linear-gradient(to right, rgba(247,210,58,0.32) 1px, transparent 1px), linear-gradient(to bottom, rgba(247,210,58,0.32) 1px, transparent 1px)',
                backgroundSize: '33.333% 33.333%',
              }}
            />
          )}

          {/* Interactive Live Measurement Preview Overlay (Multi-Line + Corner + & Center Delete Bin) */}
          {permission === 'granted' && overlayMode === 'measurement' && (
            <div className="pointer-events-none absolute inset-0 z-10">
              <svg className="h-full w-full">
                {measureLines.map((line) => {
                  const isActive = line.id === activeMeasureLine?.id;
                  const isDeleteTarget = line.id === deleteTargetLineId;
                  return (
                    <g key={line.id}>
                      <line
                        x1={`${line.a.x * 100}%`}
                        y1={`${line.a.y * 100}%`}
                        x2={`${line.b.x * 100}%`}
                        y2={`${line.b.y * 100}%`}
                        stroke="transparent"
                        strokeWidth="28"
                        style={{ pointerEvents: 'stroke' }}
                        className="cursor-pointer"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          setActiveLineId(line.id);
                          setDeleteTargetLineId((prev) => (prev === line.id ? null : line.id));
                        }}
                      />
                      <line
                        x1={`${line.a.x * 100}%`}
                        y1={`${line.a.y * 100}%`}
                        x2={`${line.b.x * 100}%`}
                        y2={`${line.b.y * 100}%`}
                        stroke={isDeleteTarget ? '#f87171' : '#f7d23a'}
                        strokeWidth={isActive ? '3' : '2.2'}
                        strokeDasharray="6 4"
                      />
                    </g>
                  );
                })}

                {pendingStartPt && (
                  <circle
                    cx={`${pendingStartPt.x * 100}%`}
                    cy={`${pendingStartPt.y * 100}%`}
                    r="8"
                    fill="#f7d23a"
                    stroke="#141a4a"
                    strokeWidth="2.5"
                  />
                )}
              </svg>

              {/* Draggable Endpoint Handles + Edge (+) Corner Add Buttons + Center Pill with Delete Bin */}
              {measureLines.map((line) => {
                const metrics = computeLineMetrics(line.a, line.b, measureLines.length);
                const midX = (line.a.x + line.b.x) / 2;
                const midY = (line.a.y + line.b.y) / 2;
                const isActive = line.id === activeMeasureLine?.id;
                const isDeleteTarget = line.id === deleteTargetLineId;

                const isEndpointShared = (pt: Point2D, selfEnd: 'a' | 'b') =>
                  measureLines.some((other) => {
                    if (other.id === line.id) {
                      const otherPt = selfEnd === 'a' ? other.b : other.a;
                      return Math.hypot(otherPt.x - pt.x, otherPt.y - pt.y) < 0.015;
                    }
                    return (
                      Math.hypot(other.a.x - pt.x, other.a.y - pt.y) < 0.015 ||
                      Math.hypot(other.b.x - pt.x, other.b.y - pt.y) < 0.015
                    );
                  });

                const lvx = line.b.x - line.a.x;
                const lvy = line.b.y - line.a.y;
                const lLen = Math.hypot(lvx, lvy) || 1;
                const ux = lvx / lLen;
                const uy = lvy / lLen;

                const plusOffsetA: Point2D = {
                  x: Math.min(0.95, Math.max(0.05, line.a.x - ux * 0.045)),
                  y: Math.min(0.84, Math.max(0.12, line.a.y - uy * 0.045)),
                };
                const plusOffsetB: Point2D = {
                  x: Math.min(0.95, Math.max(0.05, line.b.x + ux * 0.045)),
                  y: Math.min(0.84, Math.max(0.12, line.b.y + uy * 0.045)),
                };

                const showPlusAtA = isActive || !isEndpointShared(line.a, 'a');
                const showPlusAtB = isActive || !isEndpointShared(line.b, 'b');

                return (
                  <React.Fragment key={`${line.id}_controls`}>
                    {/* Endpoint A Drag Handle */}
                    <button
                      type="button"
                      aria-label="Drag measurement corner A"
                      onPointerDown={(ev) => {
                        ev.stopPropagation();
                        startDragEndpoint(line.id, 'a', line.a);
                      }}
                      onClick={(ev) => ev.stopPropagation()}
                      style={{
                        left: `${line.a.x * 100}%`,
                        top: `${line.a.y * 100}%`,
                      }}
                      className={`pointer-events-auto absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 touch-none rounded-full border-2 border-[#141a4a] shadow ${
                        isActive ? 'bg-[#f7d23a]' : 'bg-white'
                      }`}
                    />

                    {/* Endpoint B Drag Handle */}
                    <button
                      type="button"
                      aria-label="Drag measurement corner B"
                      onPointerDown={(ev) => {
                        ev.stopPropagation();
                        startDragEndpoint(line.id, 'b', line.b);
                      }}
                      onClick={(ev) => ev.stopPropagation()}
                      style={{
                        left: `${line.b.x * 100}%`,
                        top: `${line.b.y * 100}%`,
                      }}
                      className={`pointer-events-auto absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 touch-none rounded-full border-2 border-[#141a4a] shadow ${
                        isActive ? 'bg-[#f7d23a]' : 'bg-white'
                      }`}
                    />

                    {/* + Button at Edge A to add corner/branch measurement */}
                    {showPlusAtA && (
                      <button
                        type="button"
                        aria-label="Add additional measurement at edge"
                        title="Add measurement at corner"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          handleAddMeasurementFromEdge(line.a, line.b);
                        }}
                        style={{
                          left: `${plusOffsetA.x * 100}%`,
                          top: `${plusOffsetA.y * 100}%`,
                        }}
                        className="pointer-events-auto absolute flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white/60 bg-[#141a4a]/90 text-[#f7d23a] shadow-lg backdrop-blur-md transition hover:scale-110"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    )}

                    {/* + Button at Edge B to add corner/branch measurement */}
                    {showPlusAtB && (
                      <button
                        type="button"
                        aria-label="Add additional measurement at edge"
                        title="Add measurement at corner"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          handleAddMeasurementFromEdge(line.b, line.a);
                        }}
                        style={{
                          left: `${plusOffsetB.x * 100}%`,
                          top: `${plusOffsetB.y * 100}%`,
                        }}
                        className="pointer-events-auto absolute flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white/60 bg-[#141a4a]/90 text-[#f7d23a] shadow-lg backdrop-blur-md transition hover:scale-110"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    )}

                    {/* Center Label + Delete Bin Button (tapping center toggles Delete Bin icon) */}
                    <div
                      style={{
                        left: `${midX * 100}%`,
                        top: `${midY * 100}%`,
                      }}
                      onClick={(ev) => ev.stopPropagation()}
                      className="pointer-events-auto absolute flex -translate-x-1/2 -translate-y-1/2 items-center gap-1.5"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setActiveLineId(line.id);
                          setDeleteTargetLineId((prev) => (prev === line.id ? null : line.id));
                        }}
                        title="Tap center to delete line"
                        className={`rounded-full px-2.5 py-1 text-xs font-semibold shadow-lg backdrop-blur-md transition ${
                          isDeleteTarget
                            ? 'bg-red-600 text-white'
                            : isActive
                              ? 'bg-[#141a4a]/90 text-[#f7d23a]'
                              : 'bg-black/65 text-white'
                        }`}
                      >
                        {formatDimension(metrics.meters, unit)}
                        {isActive && measureLines.length === 1
                          ? ` · ${calibration ? 'Calibrated' : depthCaps.arcoreAvailable ? 'Depth' : 'Est.'}`
                          : ''}
                      </button>

                      {isDeleteTarget && (
                        <button
                          type="button"
                          aria-label="Delete measurement line"
                          title="Delete line"
                          onClick={() => handleDeleteMeasurementLine(line.id)}
                          className="flex h-7 w-7 items-center justify-center rounded-full bg-red-600 text-white shadow-lg transition hover:bg-red-700"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </React.Fragment>
                );
              })}

              {measureLines.length === 0 && (
                <button
                  type="button"
                  aria-label="Add new measurement line"
                  onClick={(ev) => {
                    ev.stopPropagation();
                    const newId = `mline_${Date.now()}`;
                    setMeasureLines([
                      { id: newId, a: { x: 0.25, y: 0.52 }, b: { x: 0.75, y: 0.52 } },
                    ]);
                    setActiveLineId(newId);
                    setPendingStartPt(null);
                  }}
                  className="pointer-events-auto absolute left-1/2 top-1/2 flex h-10 w-10 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white/60 bg-[#141a4a]/90 text-[#f7d23a] shadow-lg backdrop-blur-md"
                >
                  <Plus className="h-5 w-5" />
                </button>
              )}

            </div>
          )}

          {/* Top-Left Measurements Calibration Bar (in place of removed wall pill) + Zoom Badge */}
          {permission === 'granted' && (overlayMode === 'measurement' || zoomLevel > 1.02) && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="pointer-events-auto absolute left-4 top-4 z-20 flex max-w-[calc(100vw-11.5rem)] flex-wrap items-center gap-1.5"
            >
              {overlayMode === 'measurement' && (
                <div className="flex flex-wrap items-center gap-1.5 rounded-2xl bg-black/55 px-3 py-1.5 backdrop-blur-md">
                  <input
                    type="number"
                    step="0.05"
                    min="0.1"
                    value={calInputM}
                    onChange={(e) => setCalInputM(e.target.value)}
                    className="w-16 rounded-lg bg-white/15 px-2 py-1 text-center text-xs font-semibold text-white outline-none"
                    aria-label="Reference metres"
                  />
                  <button
                    type="button"
                    onClick={handleCalibrateLiveScale}
                    className="rounded-lg bg-[#f7d23a] px-2.5 py-1 text-[11px] font-semibold text-[#141a4a]"
                  >
                    Calibrate (m)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApplyLiveSpanToRoom('length')}
                    className="rounded-lg bg-white/15 px-2 py-1 text-[11px] font-medium text-white hover:bg-white/25"
                  >
                    Set L
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApplyLiveSpanToRoom('width')}
                    className="rounded-lg bg-white/15 px-2 py-1 text-[11px] font-medium text-white hover:bg-white/25"
                  >
                    Set W
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApplyLiveSpanToRoom('ceiling')}
                    className="rounded-lg bg-white/15 px-2 py-1 text-[11px] font-medium text-white hover:bg-white/25"
                  >
                    Set H
                  </button>
                </div>
              )}

              {zoomLevel > 1.02 && (
                <button
                  type="button"
                  onClick={resetPreviewZoom}
                  title="Tap to reset zoom"
                  className="rounded-full bg-[#141a4a]/80 px-2.5 py-1 text-[11px] font-semibold text-[#f7d23a] backdrop-blur-md hover:bg-[#141a4a]"
                >
                  {zoomLevel.toFixed(1)}×
                </button>
              )}
            </div>
          )}

          {/* Hold Steady / Low Light Status Pill in Measurements' Previous Top-Center Slot */}
          {permission === 'granted' && (liveLightStatus === 'low' || liveBlurStatus === 'blurry') && (
            <div className="pointer-events-none absolute left-1/2 top-16 z-20 -translate-x-1/2">
              <span className="rounded-full bg-amber-500/85 px-3 py-1 text-[11px] font-semibold text-black shadow-md backdrop-blur-md">
                {liveBlurStatus === 'blurry' ? 'Hold steady' : 'Low light'}
              </span>
            </div>
          )}

          {/* Top-Right Floating Buttons: Folder, Switch Camera, Close */}
          <div
            onClick={(e) => e.stopPropagation()}
            className="pointer-events-auto fixed right-4 top-4 z-30 flex items-center gap-2"
          >
            <button
              type="button"
              onClick={() => {
                stopCameraStream();
                setStage('saved');
                if (user) refreshSavedScans(user);
              }}
              aria-label="Saved Scans Folder"
              title="Saved Scans"
              className="flex h-11 w-11 items-center justify-center rounded-full bg-black/45 text-white shadow-lg backdrop-blur-md transition hover:bg-black/70"
            >
              <FolderOpen className="h-5 w-5" />
            </button>

            <button
              type="button"
              onClick={handleSwitchCamera}
              aria-label="Switch Camera"
              title="Switch Camera"
              className="flex h-11 w-11 items-center justify-center rounded-full bg-black/45 text-white shadow-lg backdrop-blur-md transition hover:bg-black/70"
            >
              <RefreshCw className="h-5 w-5" />
            </button>

            <button
              type="button"
              onClick={handleCloseModal}
              aria-label="Close Camera"
              title="Close"
              className="flex h-11 w-11 items-center justify-center rounded-full bg-black/45 text-white shadow-lg backdrop-blur-md transition hover:bg-black/70"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Brief Floating Toast / Warning */}
          {(captureWarning || savedLiveToast) && (
            <div
              className={`pointer-events-none absolute left-1/2 z-20 -translate-x-1/2 rounded-full bg-black/70 px-3.5 py-1.5 text-xs font-medium text-[#f7d23a] backdrop-blur-md ${
                liveLightStatus === 'low' || liveBlurStatus === 'blurry' ? 'top-24' : 'top-16'
              }`}
            >
              {savedLiveToast || captureWarning}
            </div>
          )}

          {/* Camera Permission Prompt (Compact Floating Card only when camera is not active) */}
          {permission !== 'granted' && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute inset-0 z-20 flex items-center justify-center bg-black/75 p-5"
            >
              <div className="w-full max-w-sm rounded-3xl border border-white/15 bg-[#141a4a]/90 p-6 text-center shadow-2xl backdrop-blur-md">
                <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[#f7d23a] text-[#141a4a]">
                  <Camera className="h-6 w-6" />
                </div>
                <h2 className="text-lg font-semibold text-white">
                  {permission === 'requesting'
                    ? 'Opening Camera…'
                    : permission === 'denied'
                      ? 'Camera Access Blocked'
                      : permission === 'unavailable'
                        ? 'Camera Unavailable'
                        : 'Enable Smart Camera'}
                </h2>
                <div className="mt-4 flex flex-col gap-2.5">
                  {!user && (
                    <button
                      type="button"
                      onClick={handleSignIn}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-white py-2.5 text-xs font-semibold text-[#141a4a] hover:bg-white/90"
                    >
                      <Lock className="h-3.5 w-3.5" />
                      Sign In to Capture
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={permission === 'requesting'}
                    onClick={() => startCameraStream(facingMode)}
                    className="w-full rounded-full bg-[#f7d23a] py-2.5 text-xs font-semibold text-[#141a4a] hover:bg-[#eab32e] disabled:opacity-60"
                  >
                    {permission === 'requesting' ? 'Waiting…' : 'Allow Camera'}
                  </button>

                  <label
                    onClick={(ev) => {
                      if (!user && !auth.currentUser) {
                        ev.preventDefault();
                        setCaptureWarning('Please sign in to upload photos');
                        handleSignIn();
                      }
                    }}
                    className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-white/15 py-2.5 text-xs font-semibold text-white hover:bg-white/25"
                  >
                    <Upload className="h-4 w-4" />
                    Upload Photos
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={handleFallbackFileUpload}
                      className="hidden"
                    />
                  </label>

                  {photos.length > 0 && (
                    <button
                      type="button"
                      onClick={handleFinishScanClick}
                      className="w-full rounded-full bg-emerald-500 py-2.5 text-xs font-semibold text-white"
                    >
                      Finish Scan ({photos.length})
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      const fb = buildManualFallbackMeasurements(roomType);
                      setMeasurements(fb.measurements);
                      setStage('report');
                    }}
                    className="text-xs text-white/75 underline hover:text-white"
                  >
                    Enter Dimensions Manually
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Thumbnail Strip over Bottom Floating Controls */}
          {photos.length > 0 && permission === 'granted' && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="pointer-events-auto absolute bottom-28 left-4 right-4 z-20 flex gap-2 overflow-x-auto pb-1"
            >
              {photos.map((p) => (
                <div
                  key={p.photoId}
                  className="relative h-14 w-16 shrink-0 overflow-hidden rounded-xl border border-white/40 bg-black/40"
                >
                  <img src={p.dataUrl} alt={p.areaLabel} className="h-full w-full object-cover" />
                  <button
                    type="button"
                    onClick={() => setPhotos((prev) => prev.filter((item) => item.photoId !== p.photoId))}
                    aria-label="Remove photo"
                    className="absolute right-0.5 top-0.5 rounded-full bg-black/70 p-0.5 text-white hover:text-red-400"
                  >
                    <Trash2 className="h-2.5 w-2.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Transparent Floating Bottom Controls (No Heavy Background Box) */}
          <div
            onClick={(e) => e.stopPropagation()}
            className="pointer-events-none absolute bottom-4 left-0 right-0 z-20 flex flex-col items-center gap-2.5 px-3"
          >
            {!user && (
              <div className="pointer-events-auto flex items-center gap-2.5 rounded-full border border-[#f7d23a]/50 bg-[#141a4a]/90 px-3.5 py-1.5 text-xs text-white shadow-lg backdrop-blur-md">
                <Lock className="h-3.5 w-3.5 text-[#f7d23a]" />
                <span>Sign in required to capture</span>
                <button
                  type="button"
                  onClick={handleSignIn}
                  className="rounded-full bg-[#f7d23a] px-2.5 py-0.5 text-[11px] font-semibold text-[#141a4a] hover:bg-[#eab32e]"
                >
                  Sign In
                </button>
              </div>
            )}

            {/* Compact Translucent Mode & Scan State Floating Pills */}
            <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-1.5">
              <button
                type="button"
                onClick={handleLiveView}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium backdrop-blur-md ${
                  overlayMode === 'live' ? 'bg-[#f7d23a] text-[#141a4a]' : 'bg-black/45 text-white'
                }`}
              >
                <Eye className="h-3 w-3" /> Live View
              </button>

              {scanRunState === 'ready' && (
                <button
                  type="button"
                  onClick={handleStartScanning}
                  className="inline-flex items-center gap-1 rounded-full bg-emerald-500/90 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-md"
                >
                  <Play className="h-3 w-3" /> Start Scanning
                </button>
              )}

              {scanRunState === 'scanning' && (
                <button
                  type="button"
                  onClick={handlePauseScanning}
                  className="inline-flex items-center gap-1 rounded-full bg-black/45 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-md"
                >
                  <Pause className="h-3 w-3" /> Pause Scanning
                </button>
              )}

              {scanRunState === 'paused' && (
                <button
                  type="button"
                  onClick={handleResumeScanning}
                  className="inline-flex items-center gap-1 rounded-full bg-emerald-500/90 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-md"
                >
                  <Play className="h-3 w-3" /> Resume Scanning
                </button>
              )}

              <button
                type="button"
                onClick={handleToggleMeasurementPreview}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium backdrop-blur-md ${
                  overlayMode === 'measurement'
                    ? 'bg-[#f7d23a] text-[#141a4a]'
                    : 'bg-black/45 text-white'
                }`}
              >
                <Ruler className="h-3 w-3" /> Measurement Preview
              </button>

              <button
                type="button"
                onClick={handleToggleGridView}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium backdrop-blur-md ${
                  overlayMode === 'grid'
                    ? 'bg-[#f7d23a] text-[#141a4a]'
                    : 'bg-black/45 text-white'
                }`}
              >
                <Grid3X3 className="h-3 w-3" /> Grid View
              </button>
            </div>

            {/* Primary Floating Shutter Row */}
            <div className="pointer-events-auto flex items-center justify-center gap-4">
              <button
                type="button"
                onClick={handleRetakeScan}
                className="inline-flex items-center gap-1 rounded-full bg-black/50 px-3.5 py-2 text-xs font-semibold text-white backdrop-blur-md hover:bg-black/70"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Retake Scan
              </button>

              <button
                type="button"
                onClick={handleCapture}
                disabled={permission !== 'granted' || scanRunState === 'paused' || isCapturing}
                aria-label={isCapturing ? 'Capturing photo' : user ? 'Capture' : 'Sign in required to capture'}
                title={isCapturing ? 'Capturing photo…' : user ? 'Capture' : 'Sign in required to capture'}
                className={`relative flex h-16 w-16 items-center justify-center rounded-full border-4 shadow-xl transition active:scale-95 disabled:opacity-65 ${
                  user
                    ? 'border-[#f7d23a] bg-white text-[#141a4a] hover:scale-105'
                    : 'border-white/50 bg-white/75 text-[#141a4a]/70'
                }`}
              >
                {isCapturing ? (
                  <Loader2 className="h-6 w-6 animate-spin text-[#141a4a]" />
                ) : user ? (
                  <Camera className="h-6 w-6" />
                ) : (
                  <Lock className="h-6 w-6" />
                )}
              </button>

              <button
                type="button"
                onClick={handleFinishScanClick}
                className="inline-flex items-center gap-1 rounded-full bg-emerald-500/90 px-4 py-2 text-xs font-semibold text-white shadow-lg backdrop-blur-md hover:bg-emerald-500"
              >
                <CheckCircle2 className="h-3.5 w-3.5" /> Finish Scan
              </button>
            </div>
          </div>

          {/* Privacy Confirmation Modal before uploading room captures */}
          {showPrivacyConfirm && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute inset-0 z-30 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
            >
              <div className="w-full max-w-md rounded-3xl bg-white p-6 text-[#141a4a] shadow-2xl">
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <ShieldCheck className="h-5 w-5 text-emerald-600" />
                  Confirm Photo Analysis
                </div>
                <p className="mt-2 text-xs leading-relaxed text-[#555977]">
                  Analyze {photos.length} captured photo{photos.length === 1 ? '' : 's'} to detect space type & dimensions? Photos remain private unless you submit a quotation request.
                </p>
                <div className="mt-5 flex justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={() => setShowPrivacyConfirm(false)}
                    className="rounded-xl border border-[#dcd8cc] px-4 py-2 text-xs font-semibold text-[#555977]"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmUploadAndAnalyze}
                    className="rounded-xl bg-[#141a4a] px-5 py-2 text-xs font-semibold text-white"
                  >
                    Analyze Space
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* STAGE 2: ANALYZING */}
      {stage === 'analyzing' && (
        <div className="flex h-full flex-col items-center justify-center bg-[#f6f4ee] p-6 text-center text-[#141a4a]">
          <button
            type="button"
            onClick={handleCloseModal}
            aria-label="Close"
            className="fixed right-4 top-4 flex h-10 w-10 items-center justify-center rounded-full bg-[#141a4a] text-white"
          >
            <X className="h-4 w-4" />
          </button>
          <div className="h-12 w-12 animate-spin rounded-full border-4 border-[#141a4a]/20 border-t-[#141a4a]" />
          <h2 className="mt-4 text-xl font-semibold">Analyzing Space…</h2>
          <button
            type="button"
            onClick={() => {
              const fb = buildManualFallbackMeasurements(roomType);
              setMeasurements(fb.measurements);
              setStage('report');
            }}
            className="mt-5 rounded-xl border border-[#dcd8cc] bg-white px-4 py-2 text-xs font-semibold text-[#141a4a]"
          >
            Enter Manually
          </button>
        </div>
      )}

      {/* STAGE 3, 4, 5: REPORT / RESULTS / SAVED SCANS WITH FLOATING TOP BUTTONS */}
      {(stage === 'report' || stage === 'results' || stage === 'saved') && (
        <div className="h-full overflow-y-auto overscroll-contain bg-[#f6f4ee] px-4 pb-8 pt-16 text-[#141a4a]">
          {/* Floating Camera, Folder & Close buttons cleanly positioned */}
          <div className="fixed right-4 top-3 z-30 flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setStage('camera');
                startCameraStream(facingMode);
              }}
              aria-label="Back to Camera"
              title="Open Camera"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-[#141a4a] text-white shadow-md hover:bg-[#232c75]"
            >
              <Camera className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setStage('saved');
                if (user) refreshSavedScans(user);
              }}
              aria-label="Saved Scans"
              title="Saved Scans"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-[#141a4a] text-white shadow-md hover:bg-[#232c75]"
            >
              <FolderOpen className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleCloseModal}
              aria-label="Close"
              title="Close"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-[#141a4a] text-white shadow-md hover:bg-[#232c75]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {analysisError && stage === 'report' && (
            <div className="mx-auto mb-5 flex max-w-5xl items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900">
              <span>{analysisError}</span>
              <button
                type="button"
                onClick={handleConfirmUploadAndAnalyze}
                className="shrink-0 rounded-lg bg-[#141a4a] px-3 py-1.5 font-semibold text-white"
              >
                Retry
              </button>
            </div>
          )}

          {stage === 'report' && (
            <SpaceMeasurementReport
              roomType={roomType}
              selectedSpaceOption={selectedSpaceOption}
              measurements={measurements}
              calibration={calibration}
              photos={photos}
              unit={unit}
              onChangeUnit={setUnit}
              onChangeRoomType={setRoomType}
              onChangeSelectedSpaceOption={setSelectedSpaceOption}
              onUpdateMeasurements={(nextMeas, nextCal) => {
                setMeasurements(nextMeas);
                if (nextCal !== undefined) setCalibration(nextCal);
              }}
              onDeletePhoto={(pid) => setPhotos((prev) => prev.filter((p) => p.photoId !== pid))}
              onAddMorePhotos={() => {
                setStage('camera');
                startCameraStream(facingMode);
              }}
              onRescanRoom={handleRetakeScan}
              onConfirmAndFinish={handleConfirmMeasurementsAndViewResults}
              isSaving={isSavingCloud}
            />
          )}

          {stage === 'results' && (
            <ScanResultsPage
              scan={activeScanRecord}
              photos={photos}
              unit={unit}
              onChangeUnit={setUnit}
              onChangeRoomType={setRoomType}
              onChangeSelectedSpaceOption={setSelectedSpaceOption}
              user={user}
              onSignIn={handleSignIn}
              onSaveToAccount={async () => {
                if (user) await persistScanToFirestore(user);
              }}
              onEditMeasurements={() => setStage('report')}
              onDeleteScan={handleDeleteCurrentScan}
              onSubmitQuotation={handleSubmitQuotation}
              isSaving={isSavingCloud}
              quotationSubmittedId={quotationSubmittedId}
              quotationPushNote={quotationPushNote}
            />
          )}

          {stage === 'saved' && (
            <SavedScansPanel
              user={user}
              scans={savedScans}
              loading={loadingSaved}
              onSignIn={handleSignIn}
              onSignOut={handleSignOut}
              onOpenScan={handleOpenSavedScan}
              onDeleteScan={async (scanId) => {
                await deleteCustomerScan(scanId);
                await refreshSavedScans(user);
              }}
              onStartNewScan={() => {
                handleRetakeScan();
              }}
            />
          )}
        </div>
      )}
    </div>
  );
};
