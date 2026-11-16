export type RoomType =
  | 'Kitchen'
  | 'Bedroom'
  | 'Living room'
  | 'Bathroom'
  | 'Dining room'
  | 'Office'
  | 'Restaurant'
  | 'Retail shop'
  | 'Commercial kitchen'
  | 'Storage room'
  | 'Other';

export const ROOM_TYPES: RoomType[] = [
  'Kitchen',
  'Bedroom',
  'Living room',
  'Bathroom',
  'Dining room',
  'Office',
  'Restaurant',
  'Retail shop',
  'Commercial kitchen',
  'Storage room',
  'Other',
];

export type UnitSystem = 'm' | 'cm';

export type MeasurementProvenance =
  | 'AI Estimated'
  | 'Camera/Depth Measured'
  | 'Calibrated'
  | 'Manually Verified';

export type ScanAreaId =
  | 'front-wall'
  | 'back-wall'
  | 'left-wall'
  | 'right-wall'
  | 'floor'
  | 'ceiling'
  | 'openings'
  | 'obstacles';

export interface ScanAreaGuidance {
  id: ScanAreaId;
  label: string;
  instruction: string;
  required: boolean;
}

export const SCAN_AREA_GUIDANCE: ScanAreaGuidance[] = [
  {
    id: 'front-wall',
    label: 'Front Wall',
    instruction: 'Hold steady facing the front wall and slowly pan left to right.',
    required: true,
  },
  {
    id: 'right-wall',
    label: 'Right Wall',
    instruction: 'Rotate smoothly to capture the right wall and corner junction.',
    required: true,
  },
  {
    id: 'back-wall',
    label: 'Back Wall',
    instruction: 'Turn toward the back wall and capture full wall height.',
    required: true,
  },
  {
    id: 'left-wall',
    label: 'Left Wall',
    instruction: 'Capture the left wall from corner to corner.',
    required: true,
  },
  {
    id: 'floor',
    label: 'Floor',
    instruction: 'Tilt camera slightly down to scan the floor perimeter and clear space.',
    required: true,
  },
  {
    id: 'ceiling',
    label: 'Ceiling',
    instruction: 'Tilt slightly up to capture the ceiling line and lighting height.',
    required: false,
  },
  {
    id: 'openings',
    label: 'Windows & Doors',
    instruction: 'Frame doorways and windows clearly so openings can be mapped.',
    required: true,
  },
  {
    id: 'obstacles',
    label: 'Furniture & Fittings',
    instruction: 'Capture existing furniture, counters, appliances, outlets, and obstacles.',
    required: false,
  },
];

export interface CapturedScanPhoto {
  photoId: string;
  areaId: ScanAreaId;
  areaLabel: string;
  dataUrl: string;
  width: number;
  height: number;
  lightingScore: number;
  sharpnessScore: number;
  lightingStatus: 'good' | 'low';
  blurStatus: 'sharp' | 'blurry';
  capturedAt: string;
}

export interface WallDimension {
  id: string;
  label: string;
  lengthM: number;
  heightM: number;
  provenance: MeasurementProvenance;
}

export interface OpeningDimension {
  id: string;
  type: 'door' | 'window';
  wallId: string;
  widthM: number;
  heightM: number;
  provenance: MeasurementProvenance;
}

export type FeatureCategory =
  | 'Walls'
  | 'Floors'
  | 'Ceilings'
  | 'Windows'
  | 'Doors'
  | 'Cabinets'
  | 'Countertops'
  | 'Sinks'
  | 'Existing appliances'
  | 'Furniture'
  | 'Electrical points'
  | 'Plumbing fixtures';

export interface DetectedFeatureItem {
  id: string;
  label: string;
  category: FeatureCategory;
  confident: boolean;
  confirmedByCustomer: boolean;
  notes: string;
}

export interface CalibrationInfo {
  referenceType: 'door-width' | 'wall-length' | 'floor-tile' | 'object-height' | 'custom';
  referenceLabel: string;
  estimatedBeforeM: number;
  referenceMeters: number;
  appliedScaleFactor: number;
  calibratedAt: string;
}

export interface RoomMeasurements {
  lengthM: number;
  widthM: number;
  ceilingHeightM: number;
  floorAreaSqM: number;
  availableInstallLengthM: number;
  availableInstallWidthM: number;
  walls: WallDimension[];
  openings: OpeningDimension[];
  overallConfidence: 'low' | 'medium' | 'high';
  confidencePercent: number;
  insufficientDataWarning: string | null;
  methodSummary: string;
  provenance: {
    length: MeasurementProvenance;
    width: MeasurementProvenance;
    ceilingHeight: MeasurementProvenance;
    floorArea: MeasurementProvenance;
    installSpace: MeasurementProvenance;
  };
}

export interface DeviceDepthCapabilities {
  webxrSupported: boolean;
  webxrDepthSensing: boolean;
  androidArcoreBridge: boolean;
  arcoreAvailable: boolean;
  modeLabel: string;
}

export interface SpaceScanRecord {
  scanId: string;
  customerId: string;
  roomType: RoomType;
  confirmationStatus: 'pending' | 'confirmed';
  vendorShareConsent: boolean;
  quotationRequestedAt: string | null;
  selectedSpaceOption: string | null;
  preferredUnit: UnitSystem;
  measurements: RoomMeasurements;
  calibration: CalibrationInfo | null;
  detectedFeatures: DetectedFeatureItem[];
  obstructions: string[];
  capturedAreaIds: ScanAreaId[];
  photoCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface GeminiScanAnalysisResponse {
  analysis: {
    roomType: RoomType;
    estimatedLengthM: number;
    estimatedWidthM: number;
    estimatedCeilingHeightM: number;
    availableInstallLengthM: number;
    availableInstallWidthM: number;
    confidencePercent: number;
    confidenceLabel: 'low' | 'medium' | 'high';
    insufficientVisualInfo: boolean;
    insufficientInfoReason: string;
    walls: Array<{ id: string; label: string; lengthM: number; heightM: number }>;
    openings: Array<{ id: string; type: 'door' | 'window'; wallId: string; widthM: number; heightM: number }>;
    detectedFeatures: Array<{
      id: string;
      label: string;
      category: FeatureCategory;
      confident: boolean;
      notes: string;
    }>;
    obstructions: string[];
    spatialSummary: string;
  };
  modelUsed: string;
  analyzedImageCount: number;
  analyzedAt: string;
}

export type AccountType = 'client' | 'business';

export type BusinessCategory =
  | 'Kitchens & Cookware'
  | 'Living & Modular Seating'
  | 'Full Home Architecture'
  | 'Commercial & Hospitality'
  | 'Lighting & Interior Design';

export const BUSINESS_CATEGORIES: BusinessCategory[] = [
  'Kitchens & Cookware',
  'Living & Modular Seating',
  'Full Home Architecture',
  'Commercial & Hospitality',
  'Lighting & Interior Design',
];

export interface StoreRating {
  ratingId: string;
  businessId: string;
  customerUid: string;
  customerName: string;
  rating: number;
  review?: string;
  requestId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RegisteredBusiness {
  businessId: string;
  ownerId: string;
  businessName: string;
  category: BusinessCategory;
  city: string;
  contactEmail: string;
  phone: string;
  description: string;
  status: 'active' | 'paused';
  averageRating?: number;
  ratingCount?: number;
  recentReviews?: StoreRating[];
  createdAt: string;
  updatedAt: string;
}

export type StoreRequestStatus =
  | 'new'
  | 'reviewed'
  | 'quoted'
  | 'accepted'
  | 'payment_started'
  | 'paid'
  | 'archived';

export type CustomerDecision = 'accepted' | 'changes_requested';
export type PaymentStatus = 'pending_payment' | 'proof_submitted' | 'paid';
export type PaymentMethod = 'bank_transfer' | 'card' | 'pay_on_delivery';

export interface UploadedMaterialItem {
  materialId: string;
  label: string;
  dataUrl: string;
}

export type DecorationStylePreset =
  | 'natural'
  | 'modern-warm'
  | 'luxury-minimal'
  | 'cozy-lounge';

export type BackgroundType =
  | 'solid_light'
  | 'solid_dark'
  | 'studio_gradient'
  | 'lifestyle_scene';

export interface SubjectBox {
  xMin: number;
  yMin: number;
  xMax: number;
  yMax: number;
}

export interface RoomAtmospherePlan {
  isEmptyOrSparseRoom: boolean;
  floorHorizonY: number;
  vanishingPointX: number;
  vanishingPointY: number;
  lightDirectionDeg: number;
  lightElevation: number;
  ambientTintHex: string;
  ambientBrightness: number;
  contrastLevel: number;
  floorGlossiness: number;
  suggestedRugToneHex?: string;
  addWallArtAccent?: boolean;
  addWarmLampGlow?: boolean;
  addCornerPlantAccent?: boolean;
}

export interface AiPlacementItem {
  materialIndex: number;
  itemLabel: string;
  surfaceName: string;
  placementRationale?: string;
  layerOrder?: number;
  isFloorStanding?: boolean;
  targetX: number;
  targetY: number;
  scaleWidthFraction: number;
  rotationDeg: number;
  perspectiveSkewY?: number;
  perspectiveTaper?: number;
  flipHorizontal?: boolean;
  shadowIntensity: number;
  warmthShift: number;
  subjectBox?: SubjectBox;
  backgroundType?: BackgroundType;
}

export interface PlaceVisualizationResponse {
  placements: AiPlacementItem[];
  roomAtmosphere?: RoomAtmospherePlan;
  designSummary: string;
  fitAnalysis?: string;
  modelUsed: string;
}

export interface StoreClientRequest {
  requestId: string;
  businessId: string;
  businessName: string;
  clientUid: string;
  clientName: string;
  clientEmail: string;
  scanId: string;
  roomType: RoomType;
  selectedProductLine: string;
  lengthM: number;
  widthM: number;
  ceilingHeightM: number;
  floorAreaSqM: number;
  confidencePercent: number;
  photoPreviews: Array<{ areaLabel: string; dataUrl: string }>;
  notes: string;
  consentToSharePhotosAndMeasurements: boolean;
  status: StoreRequestStatus;
  materialPreviews?: Array<{ label: string; dataUrl: string }>;
  generatedDesignImageUrl?: string | null;
  quotedPriceNgn?: number | null;
  businessQuoteNotes?: string | null;
  quotedAt?: string | null;
  customerDecision?: CustomerDecision | null;
  customerReply?: string | null;
  customerRespondedAt?: string | null;
  paymentStatus?: PaymentStatus | null;
  paymentMethod?: PaymentMethod | null;
  paymentReference?: string | null;
  paymentAmountNgn?: number | null;
  paymentStartedAt?: string | null;
  paidAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UserProfileOrderSummary {
  orderId: string;
  businessId?: string;
  businessName: string;
  roomType: string;
  selectedProductLine?: string;
  status: StoreRequestStatus;
  quotedPriceNgn?: number | null;
  paymentReference?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FcmTokenRecord {
  tokenId: string;
  uid: string;
  token: string;
  role: AccountType;
  platform?: string;
  userAgent?: string;
  createdAt: string;
  updatedAt: string;
}

export type FcmNotificationType =
  | 'new_store_request'
  | 'quote_ready'
  | 'order_status'
  | 'promo_offer'
  | 'promo_restock';

export interface NotificationPreferences {
  orderQuotes: boolean;
  orderStatus: boolean;
  promoOffers: boolean;
  promoRestocks: boolean;
  updatedAt?: string;
}

export interface ForegroundNotificationBanner {
  id: string;
  title: string;
  body: string;
  notificationType?: FcmNotificationType;
  requestId?: string;
  targetRole?: AccountType;
}
