import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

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

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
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

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`NUUR server listening on http://0.0.0.0:${PORT}`);
  });
}

createApp().catch((err) => {
  console.error('Failed to start NUUR server:', err);
  process.exit(1);
});
