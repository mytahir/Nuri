import React, { useCallback, useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Camera,
  Check,
  CheckCircle2,
  Eye,
  FolderOpen,
  Grid3X3,
  Pause,
  Play,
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
  computeScanProgressPercent,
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

  // Interactive Live Camera Ruler State (normalized 0..1 across viewport)
  const [measurePtA, setMeasurePtA] = useState<Point2D>({ x: 0.25, y: 0.52 });
  const [measurePtB, setMeasurePtB] = useState<Point2D>({ x: 0.75, y: 0.52 });
  const [placingNextPoint, setPlacingNextPoint] = useState<'A' | 'B'>('A');
  const [metersPerScreenWidth, setMetersPerScreenWidth] = useState<number>(3.2);
  const [calInputM, setCalInputM] = useState<string>('0.90');
  const [savedLiveToast, setSavedLiveToast] = useState<string | null>(null);

  // Guided Multi-Angle Captures
  const [activeAreaIdx, setActiveAreaIdx] = useState(0);
  const [photos, setPhotos] = useState<CapturedScanPhoto[]>([]);
  const [showPrivacyConfirm, setShowPrivacyConfirm] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  // Active Scan Record State
  const [activeScanId, setActiveScanId] = useState<string>(() => `scan_${Date.now()}`);
  const [roomType, setRoomType] = useState<RoomType>('Living room');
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
  const [createdAt, setCreatedAt] = useState<string>(() => new Date().toISOString());

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const currentArea = SCAN_AREA_GUIDANCE[activeAreaIdx] || SCAN_AREA_GUIDANCE[0];
  const capturedAreaIds = Array.from(new Set(photos.map((p) => p.areaId))) as ScanAreaId[];
  const progressPercent = computeScanProgressPercent(capturedAreaIds);

  // Compute live span in metres from the two ruler points
  const dx = measurePtB.x - measurePtA.x;
  const dy = measurePtB.y - measurePtA.y;
  const aspectRatio =
    typeof window !== 'undefined' && window.innerHeight > 0
      ? window.innerWidth / window.innerHeight
      : 1.5;
  const normDist = Math.sqrt(dx * dx + (dy / aspectRatio) * (dy / aspectRatio));
  const hardwareDepthSpan =
    typeof window !== 'undefined' &&
    window.NuurAndroidBridge &&
    typeof window.NuurAndroidBridge.getLastDepthSpanMeters === 'function'
      ? window.NuurAndroidBridge.getLastDepthSpanMeters()
      : null;
  const liveSpanMeters = roundM(
    hardwareDepthSpan && hardwareDepthSpan > 0 ? hardwareDepthSpan : normDist * metersPerScreenWidth
  );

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
    });

    const handleOpenEvent = async () => {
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

    const fab = document.getElementById('smart-cam-fab');
    if (fab) {
      fab.addEventListener('click', handleOpenEvent);
    }

    return () => {
      unsub();
      if (fab) fab.removeEventListener('click', handleOpenEvent);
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

  // --- Interactive Live Camera Tap-to-Measure Handlers ---
  const handleViewportTapForMeasure = (e: React.MouseEvent<HTMLDivElement>) => {
    if (overlayMode !== 'measurement' || permission !== 'granted') return;
    const rect = viewportRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;

    const nx = Math.min(0.95, Math.max(0.05, (e.clientX - rect.left) / rect.width));
    const ny = Math.min(0.85, Math.max(0.12, (e.clientY - rect.top) / rect.height));

    if (placingNextPoint === 'A') {
      setMeasurePtA({ x: nx, y: ny });
      setPlacingNextPoint('B');
    } else {
      setMeasurePtB({ x: nx, y: ny });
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
    setFacingMode(nextFacing);
    startCameraStream(nextFacing);
  };

  const handleToggleMeasurementPreview = () => {
    setOverlayMode((prev) => (prev === 'measurement' ? 'live' : 'measurement'));
  };

  const handleToggleGridView = () => {
    setOverlayMode((prev) => (prev === 'grid' ? 'live' : 'grid'));
  };

  const handleCapture = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || permission !== 'granted') {
      setCaptureWarning('Enable camera first');
      return;
    }
    if (scanRunState === 'ready') {
      setScanRunState('scanning');
    }
    const captured = captureCompressedPhotoFromVideo(video, currentArea);
    if (!captured) return;

    setPhotos((prev) => [...prev, captured]);
    if (captured.blurStatus === 'blurry') {
      setCaptureWarning('Slightly blurry — hold steady');
    } else if (captured.lightingStatus === 'low') {
      setCaptureWarning('Low lighting');
    } else {
      setCaptureWarning(null);
    }

    const updatedSet = new Set([...capturedAreaIds, currentArea.id]);
    const nextUncaptured = SCAN_AREA_GUIDANCE.findIndex((g) => !updatedSet.has(g.id));
    if (nextUncaptured !== -1) {
      setActiveAreaIdx(nextUncaptured);
    }
  };

  const handleRetakeScan = () => {
    setPhotos([]);
    setActiveAreaIdx(0);
    setScanRunState('scanning');
    setCaptureWarning(null);
    setAnalysisError(null);
    setCalibration(null);
    setDetectedFeatures([]);
    setObstructions([]);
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

      setRoomType(analysis.roomType);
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
          vendorShareConsent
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
    overrideConsent = vendorShareConsent
  ): SpaceScanRecord => ({
    scanId: activeScanId,
    customerId: user?.uid || 'guest',
    roomType: overrideRoomType,
    confirmationStatus: overrideConfStatus,
    vendorShareConsent: overrideConsent,
    quotationRequestedAt: null,
    selectedSpaceOption: null,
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
    consent = vendorShareConsent
  ) => {
    setIsSavingCloud(true);
    try {
      const record = buildScanRecord(rt, meas, cal, feats, obs, confStatus, consent);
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
        vendorShareConsent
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
    setUnit(record.preferredUnit || 'm');
    setMeasurements(record.measurements);
    setCalibration(record.calibration || null);
    setDetectedFeatures(record.detectedFeatures || []);
    setObstructions(record.obstructions || []);
    setConfirmationStatus(record.confirmationStatus || 'confirmed');
    setVendorShareConsent(Boolean(record.vendorShareConsent));
    setCreatedAt(record.createdAt);
    setQuotationSubmittedId(null);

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
    try {
      const record = buildScanRecord(
        roomType,
        measurements,
        calibration,
        detectedFeatures,
        obstructions,
        'confirmed',
        consentChecked
      );
      setVendorShareConsent(consentChecked);
      await saveCustomerScan(user, record, photos);
      const reqId = await submitQuotationRequest({
        user,
        scan: record,
        selectedProductLine: productLine,
        notes,
        selectedBusiness,
        photos,
      });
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
      aria-label="NUUR Smart Camera"
    >
      {/* STAGE 1: CLEAN FULL-SCREEN TRANSPARENT CAMERA VIEWFINDER */}
      {stage === 'camera' && (
        <div
          ref={viewportRef}
          onClick={handleViewportTapForMeasure}
          className="relative h-full w-full overflow-hidden bg-black"
        >
          {/* Full-bleed Live Camera Vision */}
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="absolute inset-0 h-full w-full object-cover"
          />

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

          {/* Interactive Live Measurement Preview Overlay */}
          {permission === 'granted' && overlayMode === 'measurement' && (
            <div className="pointer-events-none absolute inset-0 z-10">
              <svg className="h-full w-full">
                <line
                  x1={`${measurePtA.x * 100}%`}
                  y1={`${measurePtA.y * 100}%`}
                  x2={`${measurePtB.x * 100}%`}
                  y2={`${measurePtB.y * 100}%`}
                  stroke="#f7d23a"
                  strokeWidth="2.5"
                  strokeDasharray="6 4"
                />
                <circle
                  cx={`${measurePtA.x * 100}%`}
                  cy={`${measurePtA.y * 100}%`}
                  r="8"
                  fill="#f7d23a"
                  stroke="#141a4a"
                  strokeWidth="2.5"
                />
                <circle
                  cx={`${measurePtB.x * 100}%`}
                  cy={`${measurePtB.y * 100}%`}
                  r="8"
                  fill="#f7d23a"
                  stroke="#141a4a"
                  strokeWidth="2.5"
                />
              </svg>

              {/* Floating Distance Badge right at midpoint */}
              <div
                style={{
                  left: `${((measurePtA.x + measurePtB.x) / 2) * 100}%`,
                  top: `${((measurePtA.y + measurePtB.y) / 2) * 100}%`,
                }}
                onClick={(e) => e.stopPropagation()}
                className="pointer-events-auto absolute -translate-x-1/2 -translate-y-8 rounded-full bg-[#141a4a]/85 px-3 py-1 text-xs font-semibold text-[#f7d23a] shadow-lg backdrop-blur-md"
              >
                {formatDimension(liveSpanMeters, unit)} ·{' '}
                {calibration ? 'Calibrated' : depthCaps.arcoreAvailable ? 'Depth' : 'Est.'}
              </div>

              {/* Compact Floating Calibration & Save-to-Room Bar */}
              <div
                onClick={(e) => e.stopPropagation()}
                className="pointer-events-auto absolute left-1/2 top-16 flex -translate-x-1/2 flex-wrap items-center justify-center gap-1.5 rounded-2xl bg-black/55 px-3 py-1.5 backdrop-blur-md"
              >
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
            </div>
          )}

          {/* Top-Left Minimal Floating Area & Progress Pill (no header bar) */}
          {permission === 'granted' && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="pointer-events-auto absolute left-4 top-4 z-20 flex items-center gap-2"
            >
              <button
                type="button"
                onClick={() => setActiveAreaIdx((i) => (i + 1) % SCAN_AREA_GUIDANCE.length)}
                className="flex items-center gap-2 rounded-full bg-black/45 px-3.5 py-2 text-xs font-semibold text-white backdrop-blur-md hover:bg-black/65"
                title={currentArea.instruction}
              >
                <span className="text-[#f7d23a]">{progressPercent}%</span>
                <span>{currentArea.label}</span>
                {capturedAreaIds.includes(currentArea.id) && <Check className="h-3.5 w-3.5 text-emerald-400" />}
              </button>

              {(liveLightStatus === 'low' || liveBlurStatus === 'blurry') && (
                <span className="rounded-full bg-amber-500/85 px-2.5 py-1 text-[10px] font-semibold text-black backdrop-blur-md">
                  {liveBlurStatus === 'blurry' ? 'Hold steady' : 'Low light'}
                </span>
              )}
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
            <div className="pointer-events-none absolute left-1/2 top-16 z-20 -translate-x-1/2 rounded-full bg-black/70 px-3.5 py-1.5 text-xs font-medium text-[#f7d23a] backdrop-blur-md">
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
                  <button
                    type="button"
                    disabled={permission === 'requesting'}
                    onClick={() => startCameraStream(facingMode)}
                    className="w-full rounded-full bg-[#f7d23a] py-2.5 text-xs font-semibold text-[#141a4a] hover:bg-[#eab32e] disabled:opacity-60"
                  >
                    {permission === 'requesting' ? 'Waiting…' : 'Allow Camera'}
                  </button>

                  <label className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-white/15 py-2.5 text-xs font-semibold text-white hover:bg-white/25">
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
                disabled={permission !== 'granted' || scanRunState === 'paused'}
                aria-label="Capture"
                title="Capture"
                className="flex h-16 w-16 items-center justify-center rounded-full border-4 border-[#f7d23a] bg-white text-[#141a4a] shadow-xl transition hover:scale-105 active:scale-95 disabled:opacity-45"
              >
                <Camera className="h-6 w-6" />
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
        <div className="h-full overflow-y-auto bg-[#f6f4ee] px-4 pb-8 pt-16 text-[#141a4a]">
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
              measurements={measurements}
              calibration={calibration}
              detectedFeatures={detectedFeatures}
              obstructions={obstructions}
              photos={photos}
              unit={unit}
              onChangeUnit={setUnit}
              onChangeRoomType={setRoomType}
              onUpdateMeasurements={(nextMeas, nextCal) => {
                setMeasurements(nextMeas);
                if (nextCal !== undefined) setCalibration(nextCal);
              }}
              onUpdateFeatures={setDetectedFeatures}
              onUpdateObstructions={setObstructions}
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
