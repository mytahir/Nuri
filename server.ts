import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { cert, getApps as getAdminApps, initializeApp as initializeAdminApp, App as AdminApp } from 'firebase-admin/app';
import { getAuth as getAdminAuth, Auth as AdminAuth } from 'firebase-admin/auth';
import { getFirestore as getAdminFirestore, Firestore as AdminFirestore } from 'firebase-admin/firestore';
import { getMessaging as getAdminMessaging, Messaging as AdminMessaging } from 'firebase-admin/messaging';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

interface FirebaseAppletConfig {
  projectId: string;
  apiKey: string;
  firestoreDatabaseId?: string;
}

function loadFirebaseAppletConfig(): FirebaseAppletConfig {
  try {
    const raw = fs.readFileSync(path.resolve(__dirname, 'firebase-applet-config.json'), 'utf8');
    return JSON.parse(raw) as FirebaseAppletConfig;
  } catch {
    return { projectId: '', apiKey: '' };
  }
}

const firebaseConfig = loadFirebaseAppletConfig();

let adminApp: AdminApp | null = null;
let adminAuth: AdminAuth | null = null;
let adminFirestore: AdminFirestore | null = null;
let adminMessaging: AdminMessaging | null = null;

function initFirebaseAdmin(): void {
  if (adminApp) return;
  try {
    if (getAdminApps().length > 0) {
      adminApp = getAdminApps()[0];
    } else if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
      const parsed = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
      adminApp = initializeAdminApp({
        credential: cert(parsed),
        projectId: firebaseConfig.projectId || parsed.project_id,
      });
    } else if (process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY) {
      adminApp = initializeAdminApp({
        credential: cert({
          projectId: process.env.FIREBASE_PROJECT_ID || firebaseConfig.projectId,
          clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
          privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
        }),
        projectId: process.env.FIREBASE_PROJECT_ID || firebaseConfig.projectId,
      });
    } else if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
      adminApp = initializeAdminApp({
        projectId: firebaseConfig.projectId || undefined,
      });
    }

    if (adminApp) {
      adminAuth = getAdminAuth(adminApp);
      adminFirestore = firebaseConfig.firestoreDatabaseId
        ? getAdminFirestore(adminApp, firebaseConfig.firestoreDatabaseId)
        : getAdminFirestore(adminApp);
      adminMessaging = getAdminMessaging(adminApp);
      console.log(`[NUUR FCM] Firebase Admin initialized for project "${firebaseConfig.projectId}".`);
    }
  } catch (err) {
    console.warn('[NUUR FCM] Firebase Admin could not be initialized:', err instanceof Error ? err.message : err);
    adminApp = null;
    adminAuth = null;
    adminFirestore = null;
    adminMessaging = null;
  }
}

initFirebaseAdmin();

const memoryFcmTokens = new Map<string, Map<string, { role: string; updatedAt: string }>>();

async function verifyFirebaseCallerUid(req: express.Request): Promise<string | null> {
  const authHeader = req.headers.authorization || '';
  const match = /^Bearer\s+(.+)$/i.exec(authHeader);
  if (!match) return null;
  const idToken = match[1].trim();
  if (!idToken) return null;

  if (adminAuth) {
    try {
      const decoded = await adminAuth.verifyIdToken(idToken);
      return decoded.uid;
    } catch {
      return null;
    }
  }

  if (!firebaseConfig.apiKey) return null;
  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as { users?: Array<{ localId?: string }> };
    return data.users?.[0]?.localId || null;
  } catch {
    return null;
  }
}

const ROOM_TYPES = [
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
] as const;

const FEATURE_CATEGORIES = [
  'Walls',
  'Floors',
  'Ceilings',
  'Windows',
  'Doors',
  'Cabinets',
  'Countertops',
  'Sinks',
  'Existing appliances',
  'Furniture',
  'Electrical points',
  'Plumbing fixtures',
] as const;

interface AnalyzeImageInput {
  photoId: string;
  areaId: string;
  areaLabel: string;
  dataUrl: string;
  lightingStatus?: 'good' | 'low';
  blurStatus?: 'sharp' | 'blurry';
}

interface AnalyzeRequestBody {
  images?: AnalyzeImageInput[];
  calibration?: {
    referenceLabel?: string;
    referenceMeters?: number;
  } | null;
  depthCapabilities?: {
    webxrDepthSensing?: boolean;
    androidArcoreBridge?: boolean;
  } | null;
}

function extractBase64Jpeg(dataUrl: string): { mimeType: string; data: string } | null {
  const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/.exec(dataUrl);
  if (!match) return null;
  return { mimeType: match[1], data: match[2] };
}

async function createApp() {
  const app = express();
  const httpServer = http.createServer(app);
  app.use(express.json({ limit: '20mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      aiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
      timestamp: new Date().toISOString(),
    });
  });

  app.post('/api/scans/analyze', async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        error: 'AI vision analysis service is not configured with a valid GEMINI_API_KEY.',
      });
      return;
    }

    const body = (req.body || {}) as AnalyzeRequestBody;
    const images = Array.isArray(body.images) ? body.images.slice(0, 10) : [];

    if (images.length === 0) {
      res.status(400).json({ error: 'At least one captured room photograph is required for analysis.' });
      return;
    }

    const imageParts: Array<{ inlineData: { mimeType: string; data: string } } | { text: string }> = [];

    for (let i = 0; i < images.length; i++) {
      const img = images[i];
      const parsed = extractBase64Jpeg(img.dataUrl || '');
      if (!parsed) continue;
      imageParts.push({
        text: `Capture #${i + 1} — Guided Area: ${img.areaLabel || img.areaId} (Lighting: ${img.lightingStatus || 'unknown'}, Sharpness: ${img.blurStatus || 'unknown'})`,
      });
      imageParts.push({
        inlineData: {
          mimeType: parsed.mimeType,
          data: parsed.data,
        },
      });
    }

    if (imageParts.length === 0) {
      res.status(400).json({ error: 'No valid image payloads were provided.' });
      return;
    }

    const hasDepth = Boolean(
      body.depthCapabilities?.webxrDepthSensing || body.depthCapabilities?.androidArcoreBridge
    );
    const calibrationNote = body.calibration?.referenceMeters
      ? `Customer provided a reference dimension: "${body.calibration.referenceLabel || 'Reference'}" = ${body.calibration.referenceMeters} m.`
      : 'No physical depth sensor or reference measurement was supplied; browser monocular photos alone cannot guarantee exact physical dimensions.';

    const promptText = [
      'You are an architectural space-scanning computer vision system for NUUR.',
      `Analyze these ${images.length} multi-angle room captures.`,
      calibrationNote,
      `Hardware depth available: ${hasDepth ? 'Yes' : 'No (monocular RGB camera only)'}.`,
      '',
      'Rules:',
      '1. Classify roomType strictly into one of the allowed categories.',
      '2. Identify all visible features across Walls, Floors, Ceilings, Windows, Doors, Cabinets, Countertops, Sinks, Existing appliances, Furniture, Electrical points, and Plumbing fixtures.',
      '3. Set confident=true ONLY when clearly and unambiguously visible. Set confident=false for partially occluded, distant, or uncertain items (e.g., concealed electrical points or plumbing) so the customer can confirm them.',
      '4. Estimate approximate architectural proportions in metres ONLY from visual architectural cues (e.g., standard ~2.05m door frames, ~0.90m counter heights, typical tile sizes, furniture proportions). Do NOT invent certainty: if views are incomplete, blurry, dark, or missing corners/walls, set insufficientVisualInfo=true and keep confidencePercent appropriately conservative (e.g. 25-65).',
      '5. Provide walls, doors/windows detected, obstructions, available installation floor zone (length & width in metres), and honest spatial notes.',
    ].join('\n');

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: [
          {
            role: 'user',
            parts: [{ text: promptText }, ...imageParts],
          },
        ],
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              roomType: {
                type: Type.STRING,
                enum: [...ROOM_TYPES],
              },
              estimatedLengthM: { type: Type.NUMBER },
              estimatedWidthM: { type: Type.NUMBER },
              estimatedCeilingHeightM: { type: Type.NUMBER },
              availableInstallLengthM: { type: Type.NUMBER },
              availableInstallWidthM: { type: Type.NUMBER },
              confidencePercent: { type: Type.NUMBER },
              confidenceLabel: {
                type: Type.STRING,
                enum: ['low', 'medium', 'high'],
              },
              insufficientVisualInfo: { type: Type.BOOLEAN },
              insufficientInfoReason: { type: Type.STRING },
              walls: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    label: { type: Type.STRING },
                    lengthM: { type: Type.NUMBER },
                    heightM: { type: Type.NUMBER },
                  },
                  required: ['id', 'label', 'lengthM', 'heightM'],
                },
              },
              openings: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    type: { type: Type.STRING, enum: ['door', 'window'] },
                    wallId: { type: Type.STRING },
                    widthM: { type: Type.NUMBER },
                    heightM: { type: Type.NUMBER },
                  },
                  required: ['id', 'type', 'wallId', 'widthM', 'heightM'],
                },
              },
              detectedFeatures: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    label: { type: Type.STRING },
                    category: { type: Type.STRING, enum: [...FEATURE_CATEGORIES] },
                    confident: { type: Type.BOOLEAN },
                    notes: { type: Type.STRING },
                  },
                  required: ['id', 'label', 'category', 'confident', 'notes'],
                },
              },
              obstructions: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              spatialSummary: { type: Type.STRING },
            },
            required: [
              'roomType',
              'estimatedLengthM',
              'estimatedWidthM',
              'estimatedCeilingHeightM',
              'availableInstallLengthM',
              'availableInstallWidthM',
              'confidencePercent',
              'confidenceLabel',
              'insufficientVisualInfo',
              'insufficientInfoReason',
              'walls',
              'openings',
              'detectedFeatures',
              'obstructions',
              'spatialSummary',
            ],
          },
        },
      });

      const rawText = response.text;
      if (!rawText) {
        res.status(502).json({ error: 'Vision model returned an empty response.' });
        return;
      }

      const parsed = JSON.parse(rawText);
      res.json({
        analysis: parsed,
        modelUsed: 'gemini-4-hydrogen',
        analyzedImageCount: images.length,
        analyzedAt: new Date().toISOString(),
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unknown error analyzing room photos.';
      console.error('[NUUR /api/scans/analyze] Error:', msg);
      res.status(502).json({
        error: 'Unable to complete AI vision analysis right now. Please check your connection or calibrate measurements manually.',
        detail: msg,
      });
    }
  });

  app.post('/api/business/visualize-place', async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY;
    const body = (req.body || {}) as {
      roomPhotoDataUrl?: string;
      roomType?: string;
      selectedProductLine?: string;
      customerNotes?: string;
      lengthM?: number;
      widthM?: number;
      ceilingHeightM?: number;
      decorationStyle?: string;
      businessInstruction?: string;
      items?: Array<{ label?: string; dataUrl?: string }>;
    };

    const roomPhoto = extractBase64Jpeg(body.roomPhotoDataUrl || '');
    const items = Array.isArray(body.items) ? body.items.slice(0, 4) : [];
    const parsedItems = items
      .map((item, index) => ({
        index,
        label: (item.label || `Item ${index + 1}`).slice(0, 80),
        parsed: extractBase64Jpeg(item.dataUrl || ''),
      }))
      .filter((x): x is { index: number; label: string; parsed: { mimeType: string; data: string } } => x.parsed !== null);

    if (!roomPhoto || parsedItems.length === 0) {
      res.status(400).json({ error: 'Customer room photo and at least one Gallery item photo are required.' });
      return;
    }

    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({ error: 'AI spatial visualization service is not configured.' });
      return;
    }

    const styleMap: Record<string, string> = {
      natural: 'Natural Fit — stay strictly true to existing room daylight, clean placement, and balanced scale.',
      'modern-warm': 'Modern Warm — cozy warm architectural lighting, earthy neutral rug harmony, minimalist wall art accent.',
      'luxury-minimal': 'Luxury Minimal — sculptural placement, crisp architectural contrast, subtle floor gloss reflection, gallery-grade balance.',
      'cozy-lounge': 'Cozy Living — inviting conversational arrangement, soft lamp glow, textured rug & indoor botanical warmth.',
    };
    const styleDescription = styleMap[body.decorationStyle || 'natural'] || styleMap.natural;
    const customNote = (body.businessInstruction || '').trim().slice(0, 320);

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const parts: Array<{ inlineData: { mimeType: string; data: string } } | { text: string }> = [
        {
          text: [
            'You are an expert Architectural Interior Decorator & 3D Photorealistic Compositing Planner for noor-smart.',
            `Image #0 is the Customer's actual ${body.roomType || 'room'} photo (physical dimensions: ${body.lengthM || 4}m long x ${body.widthM || 3.5}m wide x ${body.ceilingHeightM || 2.8}m ceiling).`,
            body.selectedProductLine ? `Customer requested category: "${body.selectedProductLine}".` : '',
            body.customerNotes ? `Customer notes: "${body.customerNotes}".` : '',
            `Store aesthetic direction: ${styleDescription}`,
            customNote ? `Store Decorator Special Instruction (follow this carefully): "${customNote}"` : '',
            'Subsequent images (Item #0..N) are products/furniture/materials uploaded from the Store Gallery.',
            '',
            'Perform a complete architectural spatial, lighting, and item segmentation analysis:',
            '1. ROOM GEOMETRY & LIGHTING (`roomAtmosphere`):',
            '   - Detect `isEmptyOrSparseRoom` (true if bare floor/walls with minimal or no furniture).',
            '   - Estimate `floorHorizonY` (0.35..0.75 where floor meets back wall) and vanishing point (`vanishingPointX`, `vanishingPointY`).',
            '   - Estimate dominant light source direction `lightDirectionDeg` (-180..180; e.g. -55 if window is upper-left, 55 if upper-right, 0 if directly overhead/front) and `lightElevation` (0.25..0.85).',
            '   - Estimate `ambientTintHex` (7-char hex like "#fff2df" for warm daylight, "#e6efff" for cool daylight, "#ffdcb8" for warm indoor evening), `ambientBrightness` (0.78..1.20), `contrastLevel` (0.88..1.16), and `floorGlossiness` (0.0 for matte carpet/rough concrete, 0.12..0.28 for polished tile/marble/gloss wood).',
            '   - If `isEmptyOrSparseRoom` is true, suggest cohesive interior styling: `suggestedRugToneHex` (neutral/warm tone harmonizing with walls/floor + furniture), `addWallArtAccent` (true if a large blank wall sits above sofa/bed/dining zone), `addWarmLampGlow` (boolean), and `addCornerPlantAccent` (boolean if an empty floor corner near horizon exists).',
            '',
            '2. PER-ITEM SEGMENTATION & ARCHITECTURAL PLACEMENT (`placements`):',
            '   - CRITICAL COORDINATE CONVENTION: `targetX` (0.08..0.92) and `targetY` (0.28..0.95) mark the **BOTTOM-CENTER GROUND CONTACT POINT** where the furniture feet/base/rug touch the floor or countertop!',
            '   - Calibrate `scaleWidthFraction` (0.10..0.68) strictly against real room scale (`lengthM` x `widthM`, visible door ~2.05m tall, wall height, floor tiles ~0.6m). E.g. a full 3-seater sofa in a 4m room should be ~0.42..0.58 width fraction, an armchair ~0.22..0.30, coffee table ~0.24..0.34, rug ~0.50..0.66, countertop cookware/flask ~0.12..0.22.',
            '   - Set `layerOrder`: 0 = area rug/floor mat, 1 = back wall large furniture (sofa, bed, dining table, cabinet, console), 2 = mid-room chairs/side tables, 3 = foreground coffee tables, 4 = tabletop accessories/cookware/lamps.',
            '   - Set `perspectiveSkewY` (-0.22..0.22) and `perspectiveTaper` (-0.14..0.14) so furniture placed along an angled left or right receding wall aligns naturally with the floor/wall perspective lines toward the vanishing point (0 if facing straight ahead on back wall).',
            '   - Set `flipHorizontal` (true/false) so angled sofas, chaises, or armchairs face into the room center naturally.',
            '   - Inspect the Gallery image itself: set tight `subjectBox` (`xMin, yMin, xMax, yMax` each 0..1) around ONLY the target product itself (trimming away showroom clutter or large blank studio margins), `backgroundType` (`solid_light`, `solid_dark`, `studio_gradient`, or `lifestyle_scene`), and `isFloorStanding` (true for floor furniture/rugs/appliances, false for wall art or tabletop pots/flasks).',
            '   - Never overlap two major pieces awkwardly; compose a balanced interior vignette where items complement one another (e.g. coffee table centered slightly in front of sofa with ~0.04..0.08 lower ground contact `targetY`).',
            '',
            '3. Provide clear `designSummary` (1-2 warm sentences for the homeowner) and `fitAnalysis` (1 concise architectural note referencing the room meters & clearances).',
          ]
            .filter(Boolean)
            .join('\n'),
        },
        { text: 'Customer Room Photo (Image #0):' },
        {
          inlineData: {
            mimeType: roomPhoto.mimeType,
            data: roomPhoto.data,
          },
        },
      ];

      parsedItems.forEach((item) => {
        parts.push({ text: `Gallery Item #${item.index} (${item.label}):` });
        parts.push({
          inlineData: {
            mimeType: item.parsed.mimeType,
            data: item.parsed.data,
          },
        });
      });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: [{ role: 'user', parts }],
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              roomAtmosphere: {
                type: Type.OBJECT,
                properties: {
                  isEmptyOrSparseRoom: { type: Type.BOOLEAN },
                  floorHorizonY: { type: Type.NUMBER },
                  vanishingPointX: { type: Type.NUMBER },
                  vanishingPointY: { type: Type.NUMBER },
                  lightDirectionDeg: { type: Type.NUMBER },
                  lightElevation: { type: Type.NUMBER },
                  ambientTintHex: { type: Type.STRING },
                  ambientBrightness: { type: Type.NUMBER },
                  contrastLevel: { type: Type.NUMBER },
                  floorGlossiness: { type: Type.NUMBER },
                  suggestedRugToneHex: { type: Type.STRING },
                  addWallArtAccent: { type: Type.BOOLEAN },
                  addWarmLampGlow: { type: Type.BOOLEAN },
                  addCornerPlantAccent: { type: Type.BOOLEAN },
                },
                required: [
                  'isEmptyOrSparseRoom',
                  'floorHorizonY',
                  'vanishingPointX',
                  'vanishingPointY',
                  'lightDirectionDeg',
                  'lightElevation',
                  'ambientTintHex',
                  'ambientBrightness',
                  'contrastLevel',
                  'floorGlossiness',
                ],
              },
              placements: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    materialIndex: { type: Type.INTEGER },
                    itemLabel: { type: Type.STRING },
                    surfaceName: { type: Type.STRING },
                    placementRationale: { type: Type.STRING },
                    layerOrder: { type: Type.INTEGER },
                    isFloorStanding: { type: Type.BOOLEAN },
                    targetX: { type: Type.NUMBER },
                    targetY: { type: Type.NUMBER },
                    scaleWidthFraction: { type: Type.NUMBER },
                    rotationDeg: { type: Type.NUMBER },
                    perspectiveSkewY: { type: Type.NUMBER },
                    perspectiveTaper: { type: Type.NUMBER },
                    flipHorizontal: { type: Type.BOOLEAN },
                    shadowIntensity: { type: Type.NUMBER },
                    warmthShift: { type: Type.NUMBER },
                    backgroundType: {
                      type: Type.STRING,
                      enum: ['solid_light', 'solid_dark', 'studio_gradient', 'lifestyle_scene'],
                    },
                    subjectBox: {
                      type: Type.OBJECT,
                      properties: {
                        xMin: { type: Type.NUMBER },
                        yMin: { type: Type.NUMBER },
                        xMax: { type: Type.NUMBER },
                        yMax: { type: Type.NUMBER },
                      },
                      required: ['xMin', 'yMin', 'xMax', 'yMax'],
                    },
                  },
                  required: [
                    'materialIndex',
                    'itemLabel',
                    'surfaceName',
                    'layerOrder',
                    'isFloorStanding',
                    'targetX',
                    'targetY',
                    'scaleWidthFraction',
                    'rotationDeg',
                    'perspectiveSkewY',
                    'perspectiveTaper',
                    'flipHorizontal',
                    'shadowIntensity',
                    'warmthShift',
                    'backgroundType',
                    'subjectBox',
                  ],
                },
              },
              designSummary: { type: Type.STRING },
              fitAnalysis: { type: Type.STRING },
            },
            required: ['roomAtmosphere', 'placements', 'designSummary', 'fitAnalysis'],
          },
        },
      });

      const raw = response.text;
      if (!raw) {
        res.status(502).json({ error: 'Empty AI placement response.' });
        return;
      }

      const parsed = JSON.parse(raw);
      res.json({
        roomAtmosphere: parsed.roomAtmosphere || undefined,
        placements: Array.isArray(parsed.placements) ? parsed.placements : [],
        designSummary: String(
          parsed.designSummary || 'Gallery items staged naturally inside the Customer space.'
        ),
        fitAnalysis: parsed.fitAnalysis ? String(parsed.fitAnalysis) : undefined,
        modelUsed: 'gemini-4-hydrogen',
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unable to generate spatial placement.';
      console.error('[NUUR /api/business/visualize-place] Error:', msg);
      res.status(502).json({
        error: 'Unable to run AI placement right now. Falling back to interactive placement.',
        detail: msg,
      });
    }
  });

  app.get('/api/notifications/status', async (req, res) => {
    const deepCheck = req.query.check === '1';
    let firestoreOk: boolean | null = null;
    let firestoreError: string | null = null;
    let fcmIamOk: boolean | null = null;
    let fcmError: string | null = null;

    if (deepCheck && adminFirestore && adminMessaging) {
      try {
        await adminFirestore.collection('businesses').limit(1).get();
        firestoreOk = true;
      } catch (err) {
        firestoreOk = false;
        firestoreError = err instanceof Error ? err.message : String(err);
      }

      try {
        await adminMessaging.send(
          {
            token: 'test_token_diagnostic_only',
            notification: { title: 'Diagnostic', body: 'Dry run check' },
          },
          true
        );
        fcmIamOk = true;
      } catch (err) {
        const code = (err as { code?: string })?.code || '';
        const msg = err instanceof Error ? err.message : String(err);
        // Expected token format rejection confirms FCM v1 API + IAM permission work for this project
        if (
          code === 'messaging/invalid-argument' ||
          code === 'messaging/registration-token-not-registered' ||
          msg.includes('not a valid FCM registration token')
        ) {
          fcmIamOk = true;
        } else {
          fcmIamOk = false;
          fcmError = `${code ? code + ': ' : ''}${msg}`;
        }
      }
    }

    res.json({
      ok: true,
      fcmAdminConfigured: Boolean(adminMessaging),
      projectId: firebaseConfig.projectId,
      databaseId: firebaseConfig.firestoreDatabaseId || '(default)',
      ...(deepCheck
        ? {
            firestoreOk,
            firestoreError,
            fcmIamOk,
            fcmError,
          }
        : {}),
    });
  });

  function buildServerFcmTokenId(token: string): string {
    let hash1 = 2166136261;
    let hash2 = 5381;
    for (let i = 0; i < token.length; i++) {
      const ch = token.charCodeAt(i);
      hash1 = Math.imul(hash1 ^ ch, 16777619);
      hash2 = ((hash2 << 5) + hash2 + ch) | 0;
    }
    return `tok_${(hash1 >>> 0).toString(36)}_${(hash2 >>> 0).toString(36)}`.slice(0, 64);
  }

  app.post('/api/notifications/register-token', async (req, res) => {
    const uid = await verifyFirebaseCallerUid(req);
    if (!uid) {
      res.status(401).json({ error: 'Authentication required to register notification token.' });
      return;
    }

    const body = (req.body || {}) as {
      token?: string;
      role?: string;
      platform?: string;
      userAgent?: string;
    };
    const token = typeof body.token === 'string' ? body.token.trim() : '';
    const role = body.role === 'business' ? 'business' : 'client';
    if (token.length < 10 || token.length > 512) {
      res.status(400).json({ error: 'Invalid FCM registration token.' });
      return;
    }

    let userMap = memoryFcmTokens.get(uid);
    if (!userMap) {
      userMap = new Map();
      memoryFcmTokens.set(uid, userMap);
    }
    const now = new Date().toISOString();
    userMap.set(token, { role, updatedAt: now });

    if (adminFirestore) {
      try {
        const tokenId = buildServerFcmTokenId(token);
        const tokenRef = adminFirestore
          .collection('users')
          .doc(uid)
          .collection('fcm_tokens')
          .doc(tokenId);
        const existing = await tokenRef.get();
        await tokenRef.set(
          {
            tokenId,
            uid,
            token: token.slice(0, 512),
            role,
            platform: typeof body.platform === 'string' ? body.platform.slice(0, 64) : 'web',
            userAgent: typeof body.userAgent === 'string' ? body.userAgent.slice(0, 300) : '',
            createdAt: existing.exists ? existing.get('createdAt') || now : now,
            updatedAt: now,
          },
          { merge: true }
        );
      } catch (err) {
        console.warn('[NUUR FCM] Server token Firestore persist warning:', err instanceof Error ? err.message : err);
      }
    }

    res.json({
      ok: true,
      fcmAdminConfigured: Boolean(adminMessaging),
      registeredTokens: userMap.size,
    });
  });

  app.post('/api/notifications/unregister-token', async (req, res) => {
    const uid = await verifyFirebaseCallerUid(req);
    if (!uid) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const body = (req.body || {}) as { token?: string };
    const token = typeof body.token === 'string' ? body.token.trim() : '';
    if (token) {
      memoryFcmTokens.get(uid)?.delete(token);
      if (adminFirestore) {
        try {
          const tokenId = buildServerFcmTokenId(token);
          await adminFirestore
            .collection('users')
            .doc(uid)
            .collection('fcm_tokens')
            .doc(tokenId)
            .delete();
        } catch {
          // ignore
        }
      }
    }
    res.json({ ok: true });
  });

  const memoryFcmPreferences = new Map<
    string,
    { orderQuotes: boolean; orderStatus: boolean; promoOffers: boolean; promoRestocks: boolean }
  >();

  app.post('/api/notifications/preferences', async (req, res) => {
    const uid = await verifyFirebaseCallerUid(req);
    if (!uid) {
      res.status(401).json({ error: 'Authentication required to update notification preferences.' });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const prefs = {
      orderQuotes: typeof body.orderQuotes === 'boolean' ? body.orderQuotes : true,
      orderStatus: typeof body.orderStatus === 'boolean' ? body.orderStatus : true,
      promoOffers: typeof body.promoOffers === 'boolean' ? body.promoOffers : true,
      promoRestocks: typeof body.promoRestocks === 'boolean' ? body.promoRestocks : false,
    };
    memoryFcmPreferences.set(uid, prefs);
    res.json({ ok: true, preferences: prefs });
  });

  async function collectRecipientTokens(targetUid: string): Promise<{
    tokens: string[];
    tokenDocRefs: Map<string, FirebaseFirestore.DocumentReference>;
  }> {
    const tokenSet = new Set<string>();
    const tokenDocRefs = new Map<string, FirebaseFirestore.DocumentReference>();

    if (adminFirestore) {
      const tokensSnap = await adminFirestore
        .collection('users')
        .doc(targetUid)
        .collection('fcm_tokens')
        .get();

      tokensSnap.forEach((docSnap) => {
        const tok = docSnap.get('token');
        if (typeof tok === 'string' && tok.length >= 10) {
          tokenSet.add(tok);
          tokenDocRefs.set(tok, docSnap.ref);
        }
      });
    }

    const memMap = memoryFcmTokens.get(targetUid);
    if (memMap) {
      memMap.forEach((_meta, tok) => {
        tokenSet.add(tok);
      });
    }

    return { tokens: Array.from(tokenSet), tokenDocRefs };
  }

  async function dispatchMulticastFcm(params: {
    targetUid: string;
    title: string;
    body: string;
    data: Record<string, string>;
  }): Promise<{
    sent: number;
    failed: number;
    tokenCount: number;
    errors: Array<{ code?: string; message?: string }>;
  }> {
    if (!adminMessaging) {
      return { sent: 0, failed: 0, tokenCount: 0, errors: [] };
    }

    const { tokens, tokenDocRefs } = await collectRecipientTokens(params.targetUid);
    if (tokens.length === 0) {
      return { sent: 0, failed: 0, tokenCount: 0, errors: [] };
    }

    const batchResp = await adminMessaging.sendEachForMulticast({
      tokens,
      notification: {
        title: params.title,
        body: params.body,
      },
      data: params.data,
      webpush: {
        headers: {
          Urgency: 'high',
        },
        notification: {
          title: params.title,
          body: params.body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
        },
        fcmOptions: {
          link: '/',
        },
      },
    });

    const cleanupPromises: Array<Promise<unknown>> = [];
    const errors: Array<{ code?: string; message?: string }> = [];
    batchResp.responses.forEach((r, idx) => {
      if (!r.success) {
        const code = r.error?.code || '';
        const message = r.error?.message || 'Unknown FCM delivery error';
        errors.push({ code, message });
        console.error(`[NUUR FCM] Delivery error for uid=${params.targetUid}:`, code, message);
        if (
          code === 'messaging/registration-token-not-registered' ||
          code === 'messaging/invalid-registration-token'
        ) {
          const badToken = tokens[idx];
          memoryFcmTokens.get(params.targetUid)?.delete(badToken);
          const ref = tokenDocRefs.get(badToken);
          if (ref) {
            cleanupPromises.push(ref.delete().catch(() => {}));
          }
        }
      }
    });
    if (cleanupPromises.length > 0) {
      await Promise.all(cleanupPromises);
    }

    return {
      sent: batchResp.successCount,
      failed: batchResp.failureCount,
      tokenCount: tokens.length,
      errors,
    };
  }

  app.post('/api/notifications/test', async (req, res) => {
    const uid = await verifyFirebaseCallerUid(req);
    if (!uid) {
      res.status(401).json({ error: 'Authentication required to send test push.' });
      return;
    }

    if (!adminMessaging || !adminFirestore) {
      res.status(503).json({
        error: 'Server FCM Service Account is not configured.',
      });
      return;
    }

    const body = (req.body || {}) as { role?: string };
    const role = body.role === 'business' ? 'business' : 'client';
    const title =
      role === 'business'
        ? 'noor-smart Business Alerts Ready'
        : 'noor-smart Customer Alerts Ready';
    const notifBody =
      role === 'business'
        ? 'You will receive instant push notifications when customers submit room scans.'
        : 'You will receive instant push notifications when stores send AI room designs & ₦ quotes.';

    try {
      const result = await dispatchMulticastFcm({
        targetUid: uid,
        title,
        body: notifBody,
        data: {
          notificationType: role === 'business' ? 'new_store_request' : 'quote_ready',
          requestId: '',
          targetRole: role,
          title,
          body: notifBody,
          url: '/',
        },
      });

      if (result.tokenCount === 0) {
        res.json({
          ok: true,
          sent: 0,
          failed: 0,
          reason: 'No registered push token found for this account yet.',
        });
        return;
      }

      res.json({
        ok: true,
        sent: result.sent,
        failed: result.failed,
        errors: result.errors,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to send test FCM notification.';
      console.error('[NUUR /api/notifications/test] Error:', msg);
      res.status(502).json({ error: msg });
    }
  });

  app.post('/api/notifications/send', async (req, res) => {
    const callerUid = await verifyFirebaseCallerUid(req);
    if (!callerUid) {
      res.status(401).json({ error: 'Authentication required to send push notifications.' });
      return;
    }

    const body = (req.body || {}) as {
      targetUid?: string;
      targetRole?: 'client' | 'business';
      notificationType?: 'new_store_request' | 'quote_ready' | 'order_status' | 'promo_offer' | 'promo_restock';
      requestId?: string;
      title?: string;
      body?: string;
    };

    const targetUid = typeof body.targetUid === 'string' ? body.targetUid.trim() : '';
    const requestId = typeof body.requestId === 'string' ? body.requestId.trim() : '';
    const allowedTypes = ['new_store_request', 'quote_ready', 'order_status', 'promo_offer', 'promo_restock'] as const;
    const notificationType = allowedTypes.includes(body.notificationType as (typeof allowedTypes)[number])
      ? (body.notificationType as (typeof allowedTypes)[number])
      : 'new_store_request';
    const targetRole = body.targetRole === 'business' ? 'business' : 'client';
    const title = (typeof body.title === 'string' ? body.title.trim() : 'noor-smart Notification').slice(0, 120);
    const notifBody = (typeof body.body === 'string' ? body.body.trim() : 'You have a new update.').slice(0, 300);

    if (!targetUid || !requestId) {
      res.status(400).json({ error: 'targetUid and requestId are required.' });
      return;
    }

    if (!adminMessaging || !adminFirestore) {
      res.json({
        ok: true,
        sent: 0,
        fcmAdminConfigured: false,
        message: 'Server FCM Service Account is not configured yet; in-app Firestore notification delivered.',
      });
      return;
    }

    try {
      const reqSnap = await adminFirestore.collection('store_requests').doc(requestId).get();
      if (!reqSnap.exists) {
        res.status(404).json({ error: 'Referenced store request does not exist.' });
        return;
      }

      const reqData = reqSnap.data() || {};
      const isAuthorized =
        (notificationType === 'new_store_request' &&
          reqData.clientUid === callerUid &&
          reqData.businessId === targetUid) ||
        ((notificationType === 'quote_ready' ||
          notificationType === 'order_status' ||
          notificationType === 'promo_offer' ||
          notificationType === 'promo_restock') &&
          reqData.businessId === callerUid &&
          reqData.clientUid === targetUid);

      if (!isAuthorized) {
        res.status(403).json({ error: 'Not authorized to trigger notification for this request.' });
        return;
      }

      if (targetRole === 'client') {
        const userSnap = await adminFirestore.collection('users').doc(targetUid).get();
        const storedPrefs = (userSnap.get('notificationPreferences') ||
          memoryFcmPreferences.get(targetUid)) as
          | { orderQuotes?: boolean; orderStatus?: boolean; promoOffers?: boolean; promoRestocks?: boolean }
          | undefined;
        if (storedPrefs) {
          const isAllowed =
            (notificationType === 'quote_ready' && storedPrefs.orderQuotes !== false) ||
            (notificationType === 'order_status' && storedPrefs.orderStatus !== false) ||
            (notificationType === 'promo_offer' && storedPrefs.promoOffers !== false) ||
            (notificationType === 'promo_restock' && storedPrefs.promoRestocks === true);
          if (!isAllowed) {
            res.json({ ok: true, sent: 0, skippedByPreference: true });
            return;
          }
        }
      }

      const result = await dispatchMulticastFcm({
        targetUid,
        title,
        body: notifBody,
        data: {
          notificationType,
          requestId,
          targetRole,
          title,
          body: notifBody,
          url: '/',
        },
      });

      if (result.tokenCount === 0) {
        res.json({
          ok: true,
          sent: 0,
          failed: 0,
          fcmAdminConfigured: true,
          reason: 'Recipient has not enabled push notifications on any device yet.',
        });
        return;
      }

      res.json({
        ok: true,
        fcmAdminConfigured: true,
        sent: result.sent,
        failed: result.failed,
        errors: result.errors,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to send FCM push notification.';
      console.error('[NUUR /api/notifications/send] Error:', msg);
      res.status(502).json({ error: msg });
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: hmrDisabled ? false : { server: httpServer },
        hmr: hmrDisabled ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    if (hmrDisabled) {
      app.get('/@vite-plugin-pwa/pwa-entry-point-loaded', (_req, res) => {
        res
          .status(200)
          .set('Content-Type', 'application/javascript; charset=utf-8')
          .set('Cache-Control', 'no-store')
          .send('export default function registerDevSW() {}\n');
      });

      app.get('/@vite/client', async (_req, res, next) => {
        try {
          const transformed = await vite.transformRequest('/@vite/client');
          if (!transformed) {
            next();
            return;
          }
          const patchedCode = transformed.code
            .replace(
              'transport.connect(createHMRHandler(handleMessage));',
              '/* HMR WebSocket connection disabled via DISABLE_HMR=true */'
            )
            .replace(
              'setupForwardConsoleHandler(transport, forwardConsole);',
              '/* forwardConsole disabled via DISABLE_HMR=true */'
            )
            .replace(
              'throw new SendBeforeConnectError("send was called before connect");',
              'return; /* HMR send disabled via DISABLE_HMR=true */'
            );
          res
            .status(200)
            .set('Content-Type', 'application/javascript; charset=utf-8')
            .set('Cache-Control', 'no-cache')
            .send(patchedCode);
        } catch (err) {
          next(err);
        }
      });
    }
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`NUUR server listening on http://0.0.0.0:${PORT}`);
  });
}

createApp().catch((err) => {
  console.error('Failed to start NUUR server:', err);
  process.exit(1);
});
