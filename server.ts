import 'dotenv/config';
import crypto from 'crypto';
import { execFile } from 'child_process';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { promisify } from 'util';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const execFileAsync = promisify(execFile);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]);

// Max ~12MB base64 payload (~9MB binary image after client-side normalization)
const MAX_BASE64_LENGTH = 12 * 1024 * 1024;
// Max ~20MB binary PDF (~27MB base64)
const MAX_PDF_BINARY_BYTES = 20 * 1024 * 1024;

const PDF_GROCERY_CATEGORIES = [
  'Rice & Grains',
  'Atta & Flour',
  'Pulses & Dals',
  'Edible Oils & Ghee',
  'Spices & Masalas',
  'Biscuits & Bakery',
  'Snacks & Namkeen',
  'Chocolates',
  'Tea, Coffee & Milk Powder',
  'Sauces & Spreads',
  'Breakfast & Cereals',
  'Dry Fruits & Nuts',
  'Personal Care',
  'Household & Cleaning',
  'Pooja & Staples',
  'Baby Care',
  'Bathroom Essentials',
  'Needs Classification',
  'Needs Review',
] as const;

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function runGeminiOcrWithFallback(
  ai: GoogleGenAI,
  normalizedMime: string,
  cleanBase64: string,
  prompt: string
) {
  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      items: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            rawText: {
              type: Type.STRING,
              description: 'Exact text transcribed from the list line.',
            },
            itemName: {
              type: Type.STRING,
              description:
                'Clean normalized grocery product name without weight/quantity.',
            },
            quantityValue: {
              type: Type.NUMBER,
              description:
                'Numeric quantity written on the list (e.g. 2 for 2 kg, 500 for 500 g, 0.5 for 1/2 kg, 1 if omitted).',
            },
            quantityUnit: {
              type: Type.STRING,
              description:
                'Unit written on the list normalized to kg, g, L, ml, pkt, pcs, or empty string if omitted.',
            },
          },
          required: ['rawText', 'itemName', 'quantityValue', 'quantityUnit'],
        },
      },
    },
    required: ['items'],
  };

  const parts = [
    {
      inlineData: {
        mimeType: normalizedMime,
        data: cleanBase64,
      },
    },
    { text: prompt },
  ];

  // Try primary model gemini-4-hydrogen first, then automatically fall back to gemini-3.5-flash-lite
  // on transient 503 UNAVAILABLE / high-demand spikes.
  const attempts: Array<{ model: string; useThinking: boolean }> = [
    { model: 'gemini-4-hydrogen', useThinking: true },
    { model: 'gemini-3.5-flash-lite', useThinking: false },
    { model: 'gemini-3.5-flash-lite', useThinking: false },
  ];

  let lastErr: unknown = null;
  for (let i = 0; i < attempts.length; i++) {
    const attempt = attempts[i];
    try {
      const response = await ai.models.generateContent({
        model: attempt.model,
        contents: { parts },
        config: {
          ...(attempt.useThinking
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
          responseMimeType: 'application/json',
          responseSchema,
        },
      });
      return response;
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      // Do not retry auth/quota errors
      if (
        msg.includes('API_KEY_INVALID') ||
        msg.includes('PERMISSION_DENIED') ||
        msg.includes('RESOURCE_EXHAUSTED')
      ) {
        throw err;
      }
      // Small backoff before fallback attempt
      await new Promise((r) => setTimeout(r, 400 * (i + 1)));
    }
  }
  throw lastErr;
}

interface GeminiPdfProductDetection {
  box_2d?: number[];
  productName?: string;
  brandName?: string;
  productType?: string;
  category?: string;
  subcategory?: string;
  packageSize?: string;
  price?: number | null;
  confidence?: number;
  needsReview?: boolean;
  notes?: string;
}

async function runGeminiPdfPageRecognition(
  ai: GoogleGenAI,
  jpgBase64: string,
  pageNumber: number
): Promise<GeminiPdfProductDetection[]> {
  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      items: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            box_2d: {
              type: Type.ARRAY,
              items: { type: Type.NUMBER },
              description:
                'Tight bounding box [ymin, xmin, ymax, xmax] normalized 0..1000 around ONE individual product package/photo.',
            },
            productName: {
              type: Type.STRING,
              description:
                'Clear customer-facing grocery product name (without inventing unreadable details).',
            },
            brandName: {
              type: Type.STRING,
              description:
                'Exact visible brand name on the package (e.g., Cadbury, Pepsi, Tata, Everest, Maggi). Return empty string "" if brand is not clearly legible — NEVER guess or invent a brand.',
            },
            productType: {
              type: Type.STRING,
              description: 'Short product type (e.g., Biscuit, Cooking Oil, Masala, Noodles, Juice).',
            },
            category: {
              type: Type.STRING,
              description: `Best matching grocery category from: ${PDF_GROCERY_CATEGORIES.join(', ')}.`,
            },
            subcategory: {
              type: Type.STRING,
              description: 'Specific subcategory (e.g., Potato Chips, Mango Juice, Instant Noodles, Whole Wheat Atta).',
            },
            packageSize: {
              type: Type.STRING,
              description:
                'Visible package size or weight/volume if printed (e.g., "500 g", "1 L", "250 ml"), or empty string "" if not clearly visible.',
            },
            price: {
              type: Type.NUMBER,
              nullable: true,
              description:
                'Numeric price/MRP ONLY if explicitly printed on the page for this product; otherwise null. NEVER invent a price.',
            },
            confidence: {
              type: Type.NUMBER,
              description: 'Recognition confidence from 0.0 to 1.0.',
            },
            needsReview: {
              type: Type.BOOLEAN,
              description:
                'True if the product label/brand/variant is partially obscured, blurry, or ambiguous.',
            },
            notes: {
              type: Type.STRING,
              description: 'Brief note if anything needs owner review.',
            },
          },
          required: [
            'box_2d',
            'productName',
            'brandName',
            'productType',
            'category',
            'subcategory',
            'packageSize',
            'confidence',
            'needsReview',
          ],
        },
      },
    },
    required: ['items'],
  };

  const prompt = [
    `You are an AI grocery product catalog vision analyzer inspecting page ${pageNumber} of a Kirana store catalog PDF.`,
    'Identify EVERY individual grocery product photograph or package visible on this page.',
    'If the page shows multiple products (for example 2, 4, or 6 products), return a SEPARATE entry with its own tight [ymin, xmin, ymax, xmax] bounding box (normalized 0..1000) for EACH product.',
    'Keep each bounding box tightly around ONE product so neighboring packages are excluded.',
    'Rules:',
    '1. NEVER invent brand names, package weights, or prices. If a brand is covered or unreadable, set brandName to "" and needsReview to true.',
    '2. Set price to null unless an MRP or selling price is clearly printed for that specific product.',
    `3. Choose category strictly from: ${PDF_GROCERY_CATEGORIES.join(', ')}.`,
    '4. If a product cannot be identified confidently, use "Other Grocery Products" or "Needs Review" and set needsReview to true.',
    '5. Ignore purely decorative background badges/headers that are not grocery products; extract actual product photos.',
  ].join('\n');

  const parts = [
    {
      inlineData: {
        mimeType: 'image/jpeg',
        data: jpgBase64,
      },
    },
    { text: prompt },
  ];

  const attempts: Array<{ model: string; useThinking: boolean }> = [
    { model: 'gemini-4-hydrogen', useThinking: true },
    { model: 'gemini-3.5-flash-lite', useThinking: false },
  ];

  let lastErr: unknown = null;
  for (let i = 0; i < attempts.length; i++) {
    const attempt = attempts[i];
    try {
      const response = await ai.models.generateContent({
        model: attempt.model,
        contents: { parts },
        config: {
          ...(attempt.useThinking
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
          responseMimeType: 'application/json',
          responseSchema,
        },
      });
      const rawJson = (response.text ?? '{"items":[]}')
        .trim()
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/```$/i, '')
        .trim();
      const parsed = JSON.parse(rawJson) as {
        items?: GeminiPdfProductDetection[];
      };
      return Array.isArray(parsed.items) ? parsed.items : [];
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (
        msg.includes('API_KEY_INVALID') ||
        msg.includes('PERMISSION_DENIED') ||
        msg.includes('RESOURCE_EXHAUSTED')
      ) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 350 * (i + 1)));
    }
  }
  throw lastErr;
}

function normalizeGroceryCategory(rawCat: unknown, confidence: number): string {
  const clean = String(rawCat ?? '').trim();
  const matched = PDF_GROCERY_CATEGORIES.find(
    (c) => c.toLowerCase() === clean.toLowerCase()
  );
  if (confidence < 0.45) {
    return 'Needs Review';
  }
  if (matched) return matched;
  if (confidence < 0.6) return 'Other Grocery Products';
  return clean.length >= 2 && clean.length <= 80
    ? clean
    : 'Other Grocery Products';
}

function sanitizeFilenameSlug(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 32) || 'product'
  );
}

async function startServer() {
  const app = express();

  app.use('/api/catalog/process-pdf', express.json({ limit: '32mb' }));
  app.use(express.json({ limit: '14mb' }));

  // Serve public/assets directly so runtime-uploaded payment proofs & catalog assets are immediately available
  app.use('/assets', express.static(path.resolve(__dirname, 'public', 'assets')));

  // Load Firebase config from firebase-applet-config.json for server-side ID token & Firestore ownership verification
  let firebaseWebApiKey = '';
  let firebaseProjectId = '';
  let firebaseDatabaseId = '(default)';
  try {
    const fbCfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (fs.existsSync(fbCfgPath)) {
      const parsedCfg = JSON.parse(fs.readFileSync(fbCfgPath, 'utf8')) as {
        apiKey?: string;
        projectId?: string;
        firestoreDatabaseId?: string;
      };
      firebaseWebApiKey = String(parsedCfg.apiKey ?? '').trim();
      firebaseProjectId = String(parsedCfg.projectId ?? '').trim();
      firebaseDatabaseId =
        String(parsedCfg.firestoreDatabaseId ?? '').trim() || '(default)';
    }
  } catch {
    firebaseWebApiKey = '';
    firebaseProjectId = '';
    firebaseDatabaseId = '(default)';
  }

  const REGISTERED_SHOPS_META = [
    {
      shopId: 'malgudi-angadi',
      nameEn: 'Malgudi Angadi',
      nameKn: 'ಮಾಲ್ಗುಡಿ ಅಂಗಡಿ',
      areaEn: 'Gandhi Bazaar, Shivamogga',
    },
    {
      shopId: 'akki-bele-house',
      nameEn: 'Akki & Bele House',
      nameKn: 'ಅಕ್ಕಿ & ಬೇಳೆ ಹೌಸ್',
      areaEn: 'Durgigudi Main Rd, Shivamogga',
    },
    {
      shopId: 'sakkare-spice',
      nameEn: 'Sakkare & Spice',
      nameKn: 'ಸಕ್ಕರೆ & ಸ್ಪೈಸ್',
      areaEn: 'Vinoba Nagar, Shivamogga',
    },
    {
      shopId: 'chitha-express',
      nameEn: 'Chitha Express Kirana',
      nameKn: 'ಚೀಟಿ ಎಕ್ಸ್‌ಪ್ರೆಸ್ ಕಿರಾಣಿ',
      areaEn: 'Vidyanagar, Shivamogga',
    },
  ] as const;

  const VALID_SHOP_IDS = new Set<string>(
    REGISTERED_SHOPS_META.map((s) => s.shopId)
  );

  interface VerifiedFirebaseUser {
    uid: string;
    idToken: string;
  }

  async function verifyFirebaseBearerToken(
    authHeader: string | undefined
  ): Promise<VerifiedFirebaseUser | null> {
    if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
    const idToken = authHeader.slice(7).trim();
    if (!idToken || idToken.length > 4096 || !firebaseWebApiKey) return null;
    try {
      const resp = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseWebApiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken }),
          signal: AbortSignal.timeout(8000),
        }
      );
      if (!resp.ok) return null;
      const json = (await resp.json()) as {
        users?: Array<{ localId?: string }>;
      };
      const uid = json.users?.[0]?.localId;
      if (typeof uid !== 'string' || uid.length < 6) return null;
      return { uid, idToken };
    } catch {
      return null;
    }
  }

  async function verifyFirebaseIdTokenUid(
    authHeader: string | undefined
  ): Promise<string | null> {
    const verified = await verifyFirebaseBearerToken(authHeader);
    return verified?.uid ?? null;
  }

  interface FirestoreRestValue {
    stringValue?: string;
    booleanValue?: boolean;
    integerValue?: string;
    doubleValue?: number;
  }

  function decodeFirestoreFields(
    fields: Record<string, FirestoreRestValue> | undefined
  ): Record<string, string | number | boolean> {
    const out: Record<string, string | number | boolean> = {};
    if (!fields || typeof fields !== 'object') return out;
    for (const [key, val] of Object.entries(fields)) {
      if (!val || typeof val !== 'object') continue;
      if (typeof val.stringValue === 'string') out[key] = val.stringValue;
      else if (typeof val.booleanValue === 'boolean') out[key] = val.booleanValue;
      else if (typeof val.doubleValue === 'number') out[key] = val.doubleValue;
      else if (typeof val.integerValue === 'string') out[key] = Number(val.integerValue);
    }
    return out;
  }

  async function fetchFirestoreDocRest(
    docPath: string,
    idToken?: string
  ): Promise<{
    exists: boolean;
    forbidden?: boolean;
    data: Record<string, string | number | boolean> | null;
  }> {
    if (!firebaseProjectId) {
      return { exists: false, data: null };
    }
    const cleanPath = docPath
      .split('/')
      .filter(Boolean)
      .map((seg) => encodeURIComponent(seg))
      .join('/');
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseProjectId
    )}/databases/${encodeURIComponent(
      firebaseDatabaseId
    )}/documents/${cleanPath}`;
    const headers: Record<string, string> = {};
    if (idToken) {
      headers.Authorization = `Bearer ${idToken}`;
    }
    try {
      const resp = await fetch(url, {
        headers,
        signal: AbortSignal.timeout(8000),
      });
      if (resp.status === 404) {
        return { exists: false, data: null };
      }
      if (resp.status === 401 || resp.status === 403) {
        return { exists: false, forbidden: true, data: null };
      }
      if (!resp.ok) {
        return { exists: false, data: null };
      }
      const json = (await resp.json()) as {
        fields?: Record<string, FirestoreRestValue>;
      };
      return {
        exists: true,
        data: decodeFirestoreFields(json.fields),
      };
    } catch {
      return { exists: false, data: null };
    }
  }

  async function findOwnedShopIdByUidRest(
    uid: string,
    idToken: string
  ): Promise<string | null> {
    if (!firebaseProjectId) return null;
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseProjectId
    )}/databases/${encodeURIComponent(firebaseDatabaseId)}/documents:runQuery`;
    try {
      const resp = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'shops' }],
            where: {
              fieldFilter: {
                field: { fieldPath: 'ownerUid' },
                op: 'EQUAL',
                value: { stringValue: uid },
              },
            },
            limit: 1,
          },
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!resp.ok) return null;
      const rows = (await resp.json()) as Array<{
        document?: {
          name?: string;
          fields?: Record<string, FirestoreRestValue>;
        };
      }>;
      const firstDoc = rows.find((r) => Boolean(r.document?.name))?.document;
      if (!firstDoc?.name) return null;
      const docId = firstDoc.name.split('/').pop() ?? '';
      return VALID_SHOP_IDS.has(docId) ? docId : null;
    } catch {
      return null;
    }
  }

  type OwnerAuthResult =
    | { ok: true; uid: string; shopId: string; idToken: string }
    | { ok: false; status: 401 | 403; error: string };

  async function authorizeShopOwnerRequest(
    authHeader: string | undefined,
    requestedShopIdRaw?: unknown,
    options?: { requireRequestedShopId?: boolean }
  ): Promise<OwnerAuthResult> {
    const verified = await verifyFirebaseBearerToken(authHeader);
    if (!verified) {
      return {
        ok: false,
        status: 401,
        error: 'Authentication required. Please sign in with your Shop Owner account.',
      };
    }

    const requestedShopId =
      typeof requestedShopIdRaw === 'string' && requestedShopIdRaw.trim()
        ? requestedShopIdRaw.trim().toLowerCase()
        : null;

    if (options?.requireRequestedShopId && !requestedShopId) {
      return {
        ok: false,
        status: 403,
        error: 'Forbidden: A valid registered shop ID is required.',
      };
    }

    if (requestedShopId && !VALID_SHOP_IDS.has(requestedShopId)) {
      return {
        ok: false,
        status: 403,
        error: 'Forbidden: Invalid or unauthorized shop ID.',
      };
    }

    const userRes = await fetchFirestoreDocRest(
      `users/${verified.uid}`,
      verified.idToken
    );
    if (userRes.forbidden || !userRes.exists || !userRes.data) {
      return {
        ok: false,
        status: 403,
        error: 'Forbidden: Shop Owner account authorization failed.',
      };
    }

    if (userRes.data.role !== 'owner') {
      return {
        ok: false,
        status: 403,
        error: 'Forbidden: Only registered Shop Owners can access this resource.',
      };
    }

    const boundShopIdRaw =
      typeof userRes.data.shopId === 'string' && userRes.data.shopId.trim()
        ? userRes.data.shopId.trim().toLowerCase()
        : null;

    if (boundShopIdRaw && !VALID_SHOP_IDS.has(boundShopIdRaw)) {
      return {
        ok: false,
        status: 403,
        error: 'Forbidden: Account shop binding is invalid.',
      };
    }

    if (boundShopIdRaw && requestedShopId && requestedShopId !== boundShopIdRaw) {
      return {
        ok: false,
        status: 403,
        error: 'Forbidden: You are only authorized to access and manage your own registered shop.',
      };
    }

    let targetShopId = boundShopIdRaw;
    if (!targetShopId) {
      targetShopId = await findOwnedShopIdByUidRest(
        verified.uid,
        verified.idToken
      );
    }

    if (!targetShopId) {
      return {
        ok: false,
        status: 403,
        error: 'Forbidden: No registered shop is assigned to this Shop Owner account.',
      };
    }

    if (requestedShopId && requestedShopId !== targetShopId) {
      return {
        ok: false,
        status: 403,
        error: 'Forbidden: You are not authorized to access another shop.',
      };
    }

    const shopRes = await fetchFirestoreDocRest(
      `shops/${targetShopId}`,
      verified.idToken
    );
    if (
      shopRes.forbidden ||
      !shopRes.exists ||
      !shopRes.data ||
      shopRes.data.ownerUid !== verified.uid
    ) {
      return {
        ok: false,
        status: 403,
        error: 'Forbidden: Shop ownership verification failed.',
      };
    }

    return {
      ok: true,
      uid: verified.uid,
      shopId: targetShopId,
      idToken: verified.idToken,
    };
  }

  function detectAllowedProofImageExt(buf: Buffer): 'jpg' | 'png' | 'webp' | null {
    if (buf.length < 12) return null;
    // JPEG magic bytes: FF D8 FF
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
      return 'jpg';
    }
    // PNG magic bytes: 89 50 4E 47 0D 0A 1A 0A
    if (
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    ) {
      return 'png';
    }
    // WEBP magic bytes: RIFF....WEBP
    if (
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    ) {
      return 'webp';
    }
    return null;
  }

  // Authenticated UPI Payment Screenshot Proof Upload (no raw base64 blobs in Firestore)
  const MAX_PROOF_BINARY_BYTES = 4 * 1024 * 1024;
  app.post('/api/payments/upload-proof', async (req, res) => {
    try {
      const uid = await verifyFirebaseIdTokenUid(req.headers.authorization);
      if (!uid) {
        res.status(401).json({ error: 'Authentication required to upload payment proof.' });
        return;
      }

      const { imageBase64, mimeType } = req.body ?? {};
      if (typeof imageBase64 !== 'string' || imageBase64.trim().length < 32) {
        res.status(400).json({ error: 'Valid payment screenshot image is required.' });
        return;
      }

      const allowedProofMimes = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
      if (typeof mimeType === 'string' && !allowedProofMimes.has(mimeType.toLowerCase())) {
        res.status(400).json({ error: 'Only JPG, PNG, or WEBP payment screenshots are accepted.' });
        return;
      }

      const cleanBase64 = imageBase64
        .replace(/^data:image\/(jpeg|jpg|png|webp);base64,/i, '')
        .replace(/\s+/g, '')
        .trim();

      if (cleanBase64.length > 6 * 1024 * 1024 || !/^[A-Za-z0-9+/=]+$/.test(cleanBase64)) {
        res.status(400).json({ error: 'Invalid or oversized payment screenshot payload.' });
        return;
      }

      const imgBuffer = Buffer.from(cleanBase64, 'base64');
      if (imgBuffer.byteLength < 64 || imgBuffer.byteLength > MAX_PROOF_BINARY_BYTES) {
        res.status(413).json({ error: 'Payment screenshot must be under 4 MB.' });
        return;
      }

      const detectedExt = detectAllowedProofImageExt(imgBuffer);
      if (!detectedExt) {
        res.status(400).json({ error: 'Uploaded file is not a valid JPG, PNG, or WEBP image.' });
        return;
      }

      const proofsDir = path.resolve(__dirname, 'public', 'assets', 'payment-proofs');
      await fs.promises.mkdir(proofsDir, { recursive: true });

      const safeFilename = `proof_${Date.now().toString(36)}_${crypto.randomBytes(8).toString('hex')}.${detectedExt}`;
      const destPath = path.resolve(proofsDir, safeFilename);
      if (!destPath.startsWith(proofsDir + path.sep)) {
        res.status(400).json({ error: 'Invalid storage path.' });
        return;
      }

      await fs.promises.writeFile(destPath, imgBuffer);
      res.json({ url: `/assets/payment-proofs/${safeFilename}` });
    } catch (err) {
      console.error('Payment proof upload error:', err instanceof Error ? err.message : err);
      res.status(500).json({ error: 'Could not upload payment screenshot right now.' });
    }
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      ocrConfigured: Boolean(
        process.env.GEMINI_API_KEY &&
          process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
      ),
    });
  });

  // Returns ONLY unclaimed registration slot availability (zero owner UIDs, zero inventory, zero PII)
  app.get('/api/owner/available-shops', async (_req, res) => {
    try {
      const slots = await Promise.all(
        REGISTERED_SHOPS_META.map(async (meta) => {
          const shopDoc = await fetchFirestoreDocRest(`shops/${meta.shopId}`);
          const ownerUid =
            typeof shopDoc.data?.ownerUid === 'string'
              ? shopDoc.data.ownerUid.trim()
              : '';
          return {
            shopId: meta.shopId,
            nameEn: meta.nameEn,
            nameKn: meta.nameKn,
            areaEn: meta.areaEn,
            available: !shopDoc.exists || ownerUid === '',
          };
        })
      );
      res.json({ shops: slots.filter((s) => s.available) });
    } catch {
      res.status(500).json({ error: 'Could not check available shops.' });
    }
  });

  // Verifies the authenticated shop owner's single registered shop ID on the server
  app.get('/api/owner/session', async (req, res) => {
    const authResult = await authorizeShopOwnerRequest(
      req.headers.authorization,
      req.query.shopId
    );
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }
    res.json({
      authorized: true,
      uid: authResult.uid,
      shopId: authResult.shopId,
    });
  });

  // ── Real-Time Shop Open/Closed & Timings SSE Broadcast (Zero PII) ──
  interface LiveShopStatusEvent {
    shopId: string;
    openingTime: string;
    closingTime: string;
    manualStatus: 'auto' | 'open' | 'closed';
    updatedAtMs: number;
  }

  const LIVE_TIME_HHMM_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;
  const liveShopStatusCache = new Map<string, LiveShopStatusEvent>();
  const liveShopStatusClients = new Set<express.Response>();

  app.get('/api/shops/live-status/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const snapshot = Array.from(liveShopStatusCache.values());
    res.write(`event: snapshot\ndata: ${JSON.stringify({ shops: snapshot })}\n\n`);

    liveShopStatusClients.add(res);
    const heartbeat = setInterval(() => {
      if (!res.writableEnded) {
        res.write(': heartbeat\n\n');
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(heartbeat);
      liveShopStatusClients.delete(res);
    });
  });

  app.post('/api/owner/shops/:shopId/live-status', async (req, res) => {
    const authResult = await authorizeShopOwnerRequest(
      req.headers.authorization,
      req.params.shopId,
      { requireRequestedShopId: true }
    );
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }

    const { openingTime, closingTime, manualStatus } = req.body ?? {};
    const openClean = typeof openingTime === 'string' ? openingTime.trim() : '';
    const closeClean = typeof closingTime === 'string' ? closingTime.trim() : '';
    const statusClean =
      manualStatus === 'open' || manualStatus === 'closed' || manualStatus === 'auto'
        ? manualStatus
        : null;

    if (
      !LIVE_TIME_HHMM_REGEX.test(openClean) ||
      !LIVE_TIME_HHMM_REGEX.test(closeClean) ||
      openClean === closeClean ||
      !statusClean
    ) {
      res.status(400).json({ error: 'Valid openingTime, closingTime, and manualStatus are required.' });
      return;
    }

    const eventPayload: LiveShopStatusEvent = {
      shopId: authResult.shopId,
      openingTime: openClean,
      closingTime: closeClean,
      manualStatus: statusClean,
      updatedAtMs: Date.now(),
    };
    liveShopStatusCache.set(authResult.shopId, eventPayload);

    const serialized = `event: shop-status\ndata: ${JSON.stringify(eventPayload)}\n\n`;
    for (const client of liveShopStatusClients) {
      if (!client.writableEnded) {
        client.write(serialized);
      } else {
        liveShopStatusClients.delete(client);
      }
    }

    res.json({ ok: true, event: eventPayload });
  });

  // Validates shop-level route/URL access on the server; returns 403 Forbidden for any other shop
  app.all('/api/owner/shops/:shopId/*', async (req, res) => {
    const authResult = await authorizeShopOwnerRequest(
      req.headers.authorization,
      req.params.shopId,
      { requireRequestedShopId: true }
    );
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }
    if (req.path.endsWith('/access') && req.method === 'GET') {
      res.json({
        authorized: true,
        uid: authResult.uid,
        shopId: authResult.shopId,
      });
      return;
    }
    res.status(404).json({ error: 'Shop owner endpoint not found.' });
  });

  app.get('/api/owner/shops/:shopId', async (req, res) => {
    const authResult = await authorizeShopOwnerRequest(
      req.headers.authorization,
      req.params.shopId,
      { requireRequestedShopId: true }
    );
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }
    res.json({
      authorized: true,
      uid: authResult.uid,
      shopId: authResult.shopId,
    });
  });

  // ── Free OpenStreetMap Nominatim Geocoding Proxy (Compliant User-Agent + Throttle + Cache) ──
  interface CacheEntry {
    expiresAt: number;
    payload: unknown;
  }

  interface NominatimSearchItem {
    place_id?: number;
    lat?: string;
    lon?: string;
    name?: string;
    display_name?: string;
    addresstype?: string;
    type?: string;
    class?: string;
    importance?: number;
    address?: Record<string, string | undefined>;
    matchType?: 'exact' | 'normalized' | 'broader_area';
  }

  const reverseGeoCache = new Map<string, CacheEntry>();
  const searchGeoCache = new Map<string, CacheEntry>();
  const NOMINATIM_HEADERS = {
    'User-Agent':
      'KiranaSetu/1.0 (https://kiranasetu.local; OpenStreetMap Nominatim Geocoder)',
    Accept: 'application/json',
    'Accept-Language': 'en-IN,en;q=0.9',
  };

  // Strict Nominatim usage-policy rate limiter (>= 1050ms spacing between outbound requests)
  const NOMINATIM_MIN_INTERVAL_MS = 1050;
  let nominatimNextAllowedAt = 0;
  let nominatimQueue: Promise<void> = Promise.resolve();

  function enqueueNominatimFetch(url: string): Promise<Response> {
    const task = nominatimQueue.then(async () => {
      const waitMs = nominatimNextAllowedAt - Date.now();
      if (waitMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, waitMs));
      }
      nominatimNextAllowedAt = Date.now() + NOMINATIM_MIN_INTERVAL_MS;
      return fetch(url, {
        headers: NOMINATIM_HEADERS,
        signal: AbortSignal.timeout(9000),
      });
    });

    nominatimQueue = task.then(
      () => undefined,
      () => undefined
    );
    return task;
  }

  function sanitizeSearchQuery(raw: unknown): string {
    return String(raw ?? '')
      .replace(/[\u0000-\u001F\u007F]/g, ' ')
      // Normalize comma spacing ("virupinakoppa,shivamogga ,Karnataka" -> "virupinakoppa, shivamogga, Karnataka")
      .replace(/\s*,\s*/g, ', ')
      .replace(/\s+/g, ' ')
      // Strip leading/trailing punctuation such as trailing periods ("Karnataka.")
      .replace(/^[\s,.;:!?-]+|[\s,.;:!?-]+$/g, '')
      .trim()
      .slice(0, 160);
  }

  function buildIndianNormalizedVariants(query: string): string[] {
    const variants: string[] = [];
    const seen = new Set<string>([query.toLowerCase()]);

    const addVariant = (candidate: string) => {
      const clean = sanitizeSearchQuery(candidate);
      if (clean.length < 2) return;
      const key = clean.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        variants.push(clean);
      }
    };

    const trimToAreaCity = (text: string): string => {
      const parts = text
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean);
      if (parts.length >= 3) {
        const last = parts[parts.length - 1].toLowerCase();
        const withoutCountry = last === 'india' ? parts.slice(0, -1) : parts;
        if (withoutCountry.length >= 2) {
          return `${withoutCountry[0]}, ${withoutCountry[1]}`;
        }
      }
      return text;
    };

    // 1. Common Indian OSM spelling & compound-suffix splitting
    //    (e.g., Bazaar -> Bazar, Gandhipuram -> Gandhi Puram, vinobhanagar -> vinobha nagar)
    const splitCompound = query
      .replace(/\bbazaar\b/gi, 'Bazar')
      .replace(
        /\b([a-z]{3,})(puram|pura|nagara|nagar|pete|halli|koppa|kere|layout|colony|extension)\b/gi,
        '$1 $2'
      );
    addVariant(splitCompound);
    addVariant(trimToAreaCity(splitCompound));

    // 2. Phonetic Indian transliteration normalization on the locality part
    //    (e.g., "vinobha nagar" -> "vinoba nagar", "vinobhanagar" -> "vinoba nagar")
    const parts = splitCompound
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length > 0) {
      const firstPart = parts[0];
      const deAspirated = firstPart
        .replace(/bh/gi, 'b')
        .replace(/dh/gi, 'd')
        .replace(/gh/gi, 'g')
        .replace(/kh/gi, 'k')
        .replace(/th/gi, 't')
        .replace(/ph/gi, 'p')
        .replace(/ee/gi, 'i')
        .replace(/oo/gi, 'u');
      if (deAspirated.toLowerCase() !== firstPart.toLowerCase()) {
        const rejoined = [deAspirated, ...parts.slice(1)].join(', ');
        addVariant(trimToAreaCity(rejoined));
        addVariant(rejoined);
      }

      // 3. Kannada trailing "-a" suffix toggle ("nagar" <-> "nagara", "puram" -> "pura")
      if (/\bnagar\b/i.test(firstPart)) {
        const withNagara = firstPart.replace(/\bnagar\b/gi, 'nagara');
        addVariant(trimToAreaCity([withNagara, ...parts.slice(1)].join(', ')));
      }
    }

    // 4. Trim 3+ part queries like "Area, City, State" -> "Area, City"
    addVariant(trimToAreaCity(query));

    return variants.slice(0, 3);
  }

  function buildBroaderFallbackQuery(query: string): string | null {
    const parts = query
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length < 2) return null;
    const broader = parts.slice(1).join(', ').trim();
    return broader.length >= 2 ? broader : null;
  }

  async function fetchNominatimSearch(
    term: string,
    limit = 8
  ): Promise<NominatimSearchItem[]> {
    const url = new URL('https://nominatim.openstreetmap.org/search');
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('q', term);
    url.searchParams.set('addressdetails', '1');
    url.searchParams.set('dedupe', '1');
    url.searchParams.set('limit', String(limit));
    url.searchParams.set('countrycodes', 'in');

    const upstream = await enqueueNominatimFetch(url.toString());
    if (!upstream.ok) {
      throw new Error(`Nominatim HTTP ${upstream.status}`);
    }
    const text = (await upstream.text()).trim();
    if (!text.startsWith('[')) {
      throw new Error('Non-JSON Nominatim search response');
    }
    const parsed = JSON.parse(text);
    return Array.isArray(parsed) ? (parsed as NominatimSearchItem[]) : [];
  }

  interface PhotonFeatureRaw {
    geometry?: { coordinates?: [number, number] };
    properties?: {
      osm_id?: number;
      osm_value?: string;
      osm_key?: string;
      type?: string;
      name?: string;
      street?: string;
      housenumber?: string;
      district?: string;
      locality?: string;
      city?: string;
      county?: string;
      state?: string;
      postcode?: string;
      country?: string;
      countrycode?: string;
    };
  }

  /**
   * Free OpenStreetMap Photon fuzzy geocoder (photon.komoot.io) used when strict
   * Nominatim matching misses Indian spelling/transliteration variants.
   */
  async function fetchPhotonOsmSearch(
    term: string,
    limit = 6
  ): Promise<NominatimSearchItem[]> {
    const url = new URL('https://photon.komoot.io/api/');
    url.searchParams.set('q', term);
    url.searchParams.set('limit', String(limit));
    url.searchParams.set('lang', 'en');

    const res = await fetch(url.toString(), {
      headers: {
        'User-Agent': 'KiranaSetu/1.0',
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(6500),
    });
    if (!res.ok) return [];
    const text = (await res.text()).trim();
    if (!text.startsWith('{')) return [];
    const json = JSON.parse(text) as { features?: PhotonFeatureRaw[] };
    const features = Array.isArray(json.features) ? json.features : [];

    const mapped: NominatimSearchItem[] = [];
    for (const feat of features) {
      const coords = feat.geometry?.coordinates;
      const p = feat.properties;
      if (!coords || coords.length < 2 || !p) continue;
      // Restrict to India
      if (
        p.countrycode &&
        p.countrycode.toUpperCase() !== 'IN'
      ) {
        continue;
      }
      const lon = Number(coords[0]);
      const lat = Number(coords[1]);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

      const displayParts: string[] = [];
      const pushUnique = (v?: string) => {
        const c = (v ?? '').trim();
        if (!c) return;
        if (!displayParts.some((d) => d.toLowerCase() === c.toLowerCase())) {
          displayParts.push(c);
        }
      };
      pushUnique(p.name);
      pushUnique(p.street);
      pushUnique(p.locality);
      pushUnique(p.district);
      pushUnique(p.city);
      pushUnique(p.county);
      pushUnique(p.state);
      pushUnique(p.postcode);
      pushUnique(p.country || 'India');

      const displayName = displayParts.join(', ');
      if (!displayName) continue;

      mapped.push({
        place_id: p.osm_id,
        lat: lat.toFixed(7),
        lon: lon.toFixed(7),
        display_name: displayName,
        name: p.name,
        addresstype: p.type || p.osm_value,
        type: p.osm_value || p.type,
        class: p.osm_key,
        importance: 0.45,
        address: {
          house_number: p.housenumber,
          road: p.street,
          suburb: p.locality || p.district,
          neighbourhood: p.district,
          city: p.city,
          county: p.county,
          state_district: p.county,
          state: p.state,
          postcode: p.postcode,
        },
        matchType: 'normalized',
      });
    }
    return mapped;
  }

  function rankAndDedupeSearchResults(
    items: NominatimSearchItem[],
    originalQuery: string
  ): NominatimSearchItem[] {
    const seenIds = new Set<string>();
    const seenGeo = new Set<string>();
    const deduped: NominatimSearchItem[] = [];

    for (const item of items) {
      const lat = Number(item.lat);
      const lon = Number(item.lon);
      const displayName = String(item.display_name ?? '').trim();
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || !displayName) {
        continue;
      }
      const idKey = item.place_id ? `id:${item.place_id}` : '';
      const geoKey = `${lat.toFixed(4)},${lon.toFixed(4)}:${displayName.toLowerCase()}`;
      if ((idKey && seenIds.has(idKey)) || seenGeo.has(geoKey)) continue;
      if (idKey) seenIds.add(idKey);
      seenGeo.add(geoKey);
      deduped.push(item);
    }

    const tokens = originalQuery
      .toLowerCase()
      .split(/[\s,]+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 3 && t !== 'india' && t !== 'karnataka');

    const scoreItem = (item: NominatimSearchItem): number => {
      let score = typeof item.importance === 'number' ? item.importance * 10 : 0;
      const hay = `${item.name ?? ''} ${item.display_name ?? ''}`.toLowerCase();
      const addrCity = `${item.address?.city ?? ''} ${item.address?.town ?? ''} ${item.address?.state_district ?? ''} ${item.address?.county ?? ''}`.toLowerCase();

      for (const tok of tokens) {
        const altTok = tok === 'bazaar' ? 'bazar' : tok;
        const deAspTok = tok.replace(/bh/g, 'b').replace(/dh/g, 'd');
        if (
          hay.includes(tok) ||
          hay.includes(altTok) ||
          hay.includes(deAspTok)
        ) {
          score += 6;
        }
        if (addrCity.includes(tok)) {
          score += 5;
        }
      }

      // Prefer real localities, areas, cities, and streets over unrelated monuments/buildings
      const type = (item.addresstype ?? item.type ?? '').toLowerCase();
      if (
        [
          'suburb',
          'neighbourhood',
          'quarter',
          'city',
          'town',
          'village',
          'hamlet',
          'locality',
          'district',
          'road',
          'street',
          'secondary',
          'primary',
          'residential',
          'commercial',
        ].includes(type)
      ) {
        score += 5;
      } else if (['building', 'historic', 'monument', 'plant', 'generator'].includes(type)) {
        score -= 4;
      }

      if (item.matchType === 'broader_area') {
        score -= 6;
      }

      return score;
    };

    return deduped.sort((a, b) => scoreItem(b) - scoreItem(a)).slice(0, 8);
  }

  app.get('/api/geocode/reverse', async (req, res) => {
    try {
      const lat = Number(req.query.lat);
      const lon = Number(req.query.lon ?? req.query.lng);
      if (
        !Number.isFinite(lat) ||
        !Number.isFinite(lon) ||
        lat < -90 ||
        lat > 90 ||
        lon < -180 ||
        lon > 180
      ) {
        res.status(400).json({ error: 'Valid latitude and longitude are required.' });
        return;
      }

      const cacheKey = `${lat.toFixed(5)},${lon.toFixed(5)}`;
      const cached = reverseGeoCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        res.json(cached.payload);
        return;
      }

      const url = new URL('https://nominatim.openstreetmap.org/reverse');
      url.searchParams.set('format', 'jsonv2');
      url.searchParams.set('lat', lat.toFixed(6));
      url.searchParams.set('lon', lon.toFixed(6));
      url.searchParams.set('addressdetails', '1');
      url.searchParams.set('zoom', '18');

      const upstream = await enqueueNominatimFetch(url.toString());

      if (!upstream.ok) {
        res.status(502).json({
          error: 'Address lookup service is temporarily busy. You can enter your address manually.',
        });
        return;
      }

      const text = (await upstream.text()).trim();
      if (!text.startsWith('{')) {
        res.status(502).json({
          error: 'Address lookup service is temporarily busy. You can enter your address manually.',
        });
        return;
      }
      const data = JSON.parse(text);
      if (reverseGeoCache.size > 300) {
        reverseGeoCache.clear();
      }
      reverseGeoCache.set(cacheKey, {
        expiresAt: Date.now() + 10 * 60 * 1000,
        payload: data,
      });
      res.json(data);
    } catch {
      res.status(502).json({
        error: 'Could not look up address right now. You can enter your address manually.',
      });
    }
  });

  app.get('/api/geocode/search', async (req, res) => {
    try {
      const q = sanitizeSearchQuery(req.query.q);
      if (q.length < 2) {
        res.json([]);
        return;
      }

      const cacheKey = q.toLowerCase();
      const cached = searchGeoCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        res.json(cached.payload);
        return;
      }

      const combined: NominatimSearchItem[] = [];

      // 1. Primary OpenStreetMap Nominatim search (unbounded across India)
      try {
        const primaryResults = await fetchNominatimSearch(q, 8);
        for (const item of primaryResults) {
          combined.push({ ...item, matchType: 'exact' });
        }
      } catch {
        // Continue to variant / Photon OSM fallbacks
      }

      // 2. Indian spelling, compound-word & phonetic transliteration variants
      //    when exact lookup returns nothing or uses "Bazaar" (indexed as "Bazar" in OSM India)
      const shouldTryVariants =
        combined.length === 0 || /\bbazaar\b/i.test(q);
      if (shouldTryVariants) {
        const variants = buildIndianNormalizedVariants(q);
        for (const variant of variants) {
          try {
            const variantResults = await fetchNominatimSearch(variant, 8);
            for (const item of variantResults) {
              combined.push({ ...item, matchType: 'normalized' });
            }
            if (variantResults.length > 0) {
              break;
            }
          } catch {
            // Try next variant or Photon fallback
          }
        }
      }

      // 3. Free OpenStreetMap Photon fuzzy search when Nominatim has few/no matches
      //    (catches Indian locality spellings like "vinobhanagar" -> "Vinobhanagara")
      if (combined.length === 0) {
        try {
          const photonResults = await fetchPhotonOsmSearch(q, 6);
          for (const item of photonResults) {
            combined.push(item);
          }
        } catch {
          // Proceed to broader fallback if needed
        }
      }

      // 4. Broader city/region fallback ONLY if exact + normalized + Photon all returned zero matches
      if (combined.length === 0) {
        const broader = buildBroaderFallbackQuery(q);
        if (broader) {
          try {
            const broaderResults = await fetchNominatimSearch(broader, 5);
            for (const item of broaderResults) {
              combined.push({ ...item, matchType: 'broader_area' });
            }
          } catch {
            // Return empty list cleanly
          }
        }
      }

      const ranked = rankAndDedupeSearchResults(combined, q);

      if (searchGeoCache.size > 300) {
        searchGeoCache.clear();
      }
      searchGeoCache.set(cacheKey, {
        expiresAt: Date.now() + 15 * 60 * 1000,
        payload: ranked,
      });

      res.json(ranked);
    } catch {
      res.status(502).json({
        error:
          'Location search is temporarily busy. Please try again in a moment or move the map pin manually.',
      });
    }
  });

  // ── Free OpenStreetMap Overpass API Nearby Kirana Discovery Proxy (Cached + Rate-Limited) ──
  const overpassCache = new Map<string, CacheEntry>();
  const OVERPASS_ALLOWLISTED_ENDPOINTS = [
    'https://overpass.openstreetmap.fr/api/interpreter',
    'https://overpass-api.de/api/interpreter',
    'https://lz4.overpass-api.de/api/interpreter',
    'https://overpass.private.coffee/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
  ] as const;
  const OVERPASS_MIN_INTERVAL_MS = 2000;
  let overpassNextAllowedAt = 0;
  let overpassQueue: Promise<void> = Promise.resolve();

  function enqueueOverpassRequest<T>(fn: () => Promise<T>): Promise<T> {
    const task = overpassQueue.then(async () => {
      const waitMs = overpassNextAllowedAt - Date.now();
      if (waitMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, waitMs));
      }
      overpassNextAllowedAt = Date.now() + OVERPASS_MIN_INTERVAL_MS;
      return fn();
    });
    overpassQueue = task.then(
      () => undefined,
      () => undefined
    );
    return task;
  }

  // Strictly relevant retail grocery OSM tags only (no general, kiosk, bakery, fishmonger, marketplace, etc.)
  const SERVER_ALLOWED_OSM_SHOPS = new Set([
    'convenience',
    'grocery',
    'supermarket',
  ]);

  function buildSafeOverpassShopQuery(
    lat: number,
    lng: number,
    radiusMeters: number
  ): string {
    const latDelta = radiusMeters / 111320;
    const cosLat = Math.max(0.15, Math.cos((lat * Math.PI) / 180));
    const lngDelta = radiusMeters / (111320 * cosLat);
    const south = Math.max(-90, lat - latDelta).toFixed(5);
    const north = Math.min(90, lat + latDelta).toFixed(5);
    const west = Math.max(-180, lng - lngDelta).toFixed(5);
    const east = Math.min(180, lng + lngDelta).toFixed(5);

    // Exact tag matches only: shop=convenience, shop=grocery (Kirana), and shop=supermarket (separate filter)
    return `[out:json][timeout:12][bbox:${south},${west},${north},${east}];(node["shop"="convenience"];way["shop"="convenience"];node["shop"="grocery"];way["shop"="grocery"];node["shop"="supermarket"];way["shop"="supermarket"];);out center tags;`;
  }

  app.get('/api/osm/nearby-shops', async (req, res) => {
    try {
      const lat = Number(req.query.lat);
      const lng = Number(req.query.lng ?? req.query.lon);
      const rawRadius = Number(req.query.radius ?? 3000);

      if (
        !Number.isFinite(lat) ||
        !Number.isFinite(lng) ||
        lat < -90 ||
        lat > 90 ||
        lng < -180 ||
        lng > 180
      ) {
        res.status(400).json({ error: 'Valid latitude and longitude are required.' });
        return;
      }

      const radiusMeters = Number.isFinite(rawRadius)
        ? Math.max(500, Math.min(5000, Math.round(rawRadius)))
        : 3000;

      const radiusBucket = Math.round(radiusMeters / 250) * 250;
      const cacheKey = `v2:${lat.toFixed(3)},${lng.toFixed(3)},${radiusBucket}`;
      const cached = overpassCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        res.json(cached.payload);
        return;
      }

      const ql = buildSafeOverpassShopQuery(lat, lng, radiusMeters);
      const body = `data=${encodeURIComponent(ql)}`;

      const data = await enqueueOverpassRequest(async () => {
        let lastError = 'Overpass API unavailable';
        const deadline = Date.now() + 18000;
        for (const endpoint of OVERPASS_ALLOWLISTED_ENDPOINTS) {
          const remainingMs = deadline - Date.now();
          if (remainingMs < 1500) break;
          try {
            const upstream = await fetch(endpoint, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
                'User-Agent': 'KiranaSetu/1.0',
                Accept: 'application/json',
              },
              body,
              signal: AbortSignal.timeout(Math.min(11500, remainingMs)),
            });
            if (!upstream.ok) {
              lastError = `Overpass HTTP ${upstream.status}`;
              continue;
            }
            const text = await upstream.text();
            if (!text.trim().startsWith('{')) {
              lastError = 'Non-JSON Overpass response';
              continue;
            }
            const parsed = JSON.parse(text) as {
              elements?: Array<{
                type?: string;
                id?: number;
                tags?: Record<string, string | undefined>;
              }>;
            };
            if (Array.isArray(parsed.elements)) {
              const seenIds = new Set<string>();
              const filtered = parsed.elements.filter((el) => {
                const shopTag = (el.tags?.shop ?? '').trim().toLowerCase();
                if (!SERVER_ALLOWED_OSM_SHOPS.has(shopTag)) return false;
                const elKey =
                  typeof el.type === 'string' && typeof el.id === 'number'
                    ? `${el.type}:${el.id}`
                    : '';
                if (elKey && seenIds.has(elKey)) return false;
                if (elKey) seenIds.add(elKey);
                return true;
              });
              return { elements: filtered.slice(0, 120) };
            }
          } catch (err) {
            lastError =
              err instanceof Error ? err.message : 'Overpass request failed';
          }
        }
        throw new Error(lastError);
      });

      if (overpassCache.size > 200) {
        overpassCache.clear();
      }
      overpassCache.set(cacheKey, {
        expiresAt: Date.now() + 15 * 60 * 1000,
        payload: data,
      });

      res.json(data);
    } catch {
      res.status(502).json({
        error:
          'OpenStreetMap nearby shop discovery is temporarily busy. Please try again in a moment.',
      });
    }
  });

  // ── Grocery List Image OCR (Gemini Vision with Retry + Fallback + Weight Extraction) ──

  app.post('/api/ocr-chitha', async (req, res) => {
    try {
      const { imageBase64, mimeType, catalogHints } = req.body ?? {};

      if (typeof imageBase64 !== 'string' || imageBase64.trim().length < 32) {
        res.status(400).json({ error: 'Valid image data is required.' });
        return;
      }

      if (imageBase64.length > MAX_BASE64_LENGTH) {
        res.status(413).json({
          error:
            'Image is too large even after compression. Please try a smaller or closer photo.',
        });
        return;
      }

      const normalizedMime =
        typeof mimeType === 'string' &&
        ALLOWED_MIME_TYPES.has(mimeType.toLowerCase())
          ? mimeType.toLowerCase() === 'image/jpg'
            ? 'image/jpeg'
            : mimeType.toLowerCase()
          : 'image/jpeg';

      const cleanBase64 = imageBase64
        .replace(/^data:[^;]+;base64,/, '')
        .replace(/\s+/g, '')
        .trim();
      if (!/^[A-Za-z0-9+/=]+$/.test(cleanBase64)) {
        res.status(400).json({ error: 'Malformed base64 image payload.' });
        return;
      }

      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error:
            'AI OCR requires GEMINI_API_KEY to be configured on the server (Settings > Secrets).',
        });
        return;
      }

      const safeHints =
        Array.isArray(catalogHints) && catalogHints.length > 0
          ? catalogHints
              .filter((h): h is string => typeof h === 'string')
              .slice(0, 65)
              .join(', ')
          : '';

      const prompt = [
        'You are an expert South Indian Kirana grocery list (Chitha) OCR reader.',
        'Carefully inspect the image — even if rotated, angled, dimly lit, or handwritten — and transcribe EVERY grocery item visible.',
        'The list may be written in English, Kannada (ಕನ್ನಡ), Hindi (हिन्दी), or a mix of these languages.',
        'For each visible line item, extract:',
        '- rawText: exact text as written (e.g. "Toor Dal – 500 g", "ಅಕ್ಕಿ 2 ಕೆಜಿ")',
        '- itemName: clean grocery product name ONLY (strip numbers and units; e.g. "Toor Dal", "Rice", "Sugar", "Mustard Seeds", "Groundnuts")',
        '- quantityValue: numeric quantity (e.g. 2 for "2 kg", 500 for "500 g", 250 for "250 g" or "¼ kg" or "पाव किलो", 500 for "½ kg" or "ಅರ್ಧ ಕೆಜಿ", 1 if no quantity written)',
        '- quantityUnit: normalized unit ("kg", "g", "L", "ml", "pkt", "pcs", or "" if none written)',
        'Do NOT skip any readable item and do NOT invent items that are not written in the image.',
        safeHints
          ? `Reference Kirana catalogue names for spelling disambiguation (only match if genuinely written): ${safeHints}`
          : '',
      ]
        .filter(Boolean)
        .join('\n');

      const response = await runGeminiOcrWithFallback(
        ai,
        normalizedMime,
        cleanBase64,
        prompt
      );

      const rawJson = (response.text ?? '{"items":[]}')
        .trim()
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/```$/i, '')
        .trim();

      let parsed: {
        items?: Array<{
          rawText?: string;
          itemName?: string;
          quantityValue?: number;
          quantityUnit?: string;
          quantity?: number;
        }>;
      };
      try {
        parsed = JSON.parse(rawJson);
      } catch {
        res.status(502).json({
          error:
            'Could not parse the OCR output from this photo. Please retake the photo with clearer lighting.',
        });
        return;
      }

      const items = Array.isArray(parsed.items)
        ? parsed.items
            .map((entry) => {
              const rawVal = Number(entry.quantityValue ?? entry.quantity ?? 1);
              const quantityValue =
                Number.isFinite(rawVal) && rawVal > 0 ? rawVal : 1;
              const quantityUnit = String(entry.quantityUnit ?? '')
                .trim()
                .slice(0, 16);
              return {
                rawText: String(entry.rawText ?? entry.itemName ?? '').trim(),
                itemName: String(entry.itemName ?? entry.rawText ?? '').trim(),
                quantityValue,
                quantityUnit,
              };
            })
            .filter((entry) => entry.itemName.length > 0)
        : [];

      res.json({ items });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Unexpected OCR processing error.';
      console.error('OCR processing error:', message);
      const status =
        message.includes('API_KEY_INVALID') ||
        message.includes('PERMISSION_DENIED')
          ? 403
          : message.includes('RESOURCE_EXHAUSTED')
            ? 429
            : message.includes('503') || message.includes('UNAVAILABLE')
              ? 503
              : 500;
      res.status(status).json({
        error:
          status === 403
            ? 'Gemini API key is invalid or unauthorized. Please check Settings > Secrets.'
            : status === 429
              ? 'AI OCR rate limit reached. Please wait a moment and try again.'
              : status === 503
                ? 'AI OCR service is temporarily busy. Please tap retry in a few seconds.'
                : 'Could not read this grocery list image. Please ensure the writing is clearly visible and try again.',
      });
    }
  });

  // ── Automated PDF Product Image Extraction, JPG Splitting & Gemini Vision Recognition ──
  app.post('/api/catalog/process-pdf', async (req, res) => {
    const tmpDir = path.join(
      '/tmp',
      `ks_pdf_${crypto.randomUUID().replace(/[^a-zA-Z0-9-]/g, '')}`
    );

    try {
      const requestedShopId =
        req.body?.shopId ?? req.body?.storeId ?? req.query?.shopId;
      const authResult = await authorizeShopOwnerRequest(
        req.headers.authorization,
        requestedShopId,
        { requireRequestedShopId: true }
      );
      if (!authResult.ok) {
        res.status(authResult.status).json({ error: authResult.error });
        return;
      }

      const { pdfBase64, fileName } = req.body ?? {};
      if (typeof pdfBase64 !== 'string' || pdfBase64.trim().length < 64) {
        res.status(400).json({ error: 'Valid PDF file payload is required.' });
        return;
      }

      const cleanBase64 = pdfBase64
        .replace(/^data:application\/pdf;base64,/i, '')
        .replace(/^data:[^;]+;base64,/i, '')
        .replace(/\s+/g, '')
        .trim();

      if (!/^[A-Za-z0-9+/=]+$/.test(cleanBase64)) {
        res.status(400).json({ error: 'Malformed base64 PDF payload.' });
        return;
      }

      const pdfBuffer = Buffer.from(cleanBase64, 'base64');
      if (pdfBuffer.byteLength < 64 || pdfBuffer.byteLength > MAX_PDF_BINARY_BYTES) {
        res.status(413).json({
          error: 'PDF exceeds the 20 MB upload limit or is empty.',
        });
        return;
      }

      if (pdfBuffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
        res.status(400).json({ error: 'Uploaded file is not a valid PDF document.' });
        return;
      }

      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error:
            'AI product identification requires GEMINI_API_KEY to be configured on the server (Settings > Secrets).',
        });
        return;
      }

      const pdfHash = crypto.createHash('sha256').update(pdfBuffer).digest('hex');
      const pdfHash10 = pdfHash.slice(0, 10);

      await fs.promises.mkdir(tmpDir, { recursive: true });
      const inputPdfPath = path.join(tmpDir, 'input.pdf');
      await fs.promises.writeFile(inputPdfPath, pdfBuffer);

      // Render PDF pages to high-quality JPG images (up to 40 pages per upload)
      const outputPattern = path.join(tmpDir, 'page_%03d.jpg');
      await execFileAsync(
        '/usr/bin/gs',
        [
          '-dNOSAFER',
          '-dBATCH',
          '-dNOPAUSE',
          '-sDEVICE=jpeg',
          '-r150',
          '-dJPEGQ=90',
          '-dFirstPage=1',
          '-dLastPage=40',
          `-sOutputFile=${outputPattern}`,
          inputPdfPath,
        ],
        { timeout: 90000 }
      );

      const dirFiles = await fs.promises.readdir(tmpDir);
      const pageFiles = dirFiles
        .filter((f) => /^page_\d+\.jpg$/i.test(f))
        .sort();

      if (pageFiles.length === 0) {
        res.status(400).json({
          error: 'Could not extract any renderable pages from the uploaded PDF.',
        });
        return;
      }

      const productsOutDir = path.resolve(__dirname, 'public', 'assets', 'products');
      await fs.promises.mkdir(productsOutDir, { recursive: true });

      interface ExtractedCatalogProduct {
        id: string;
        productName: string;
        brandName: string;
        productType: string;
        category: string;
        subcategory: string;
        packageSize: string;
        price: number | null;
        priceUnavailable: boolean;
        confidence: number;
        needsReview: boolean;
        notes?: string;
        image: string;
        imageFormat: 'jpg';
        sourcePdfHash: string;
        pageNumber: number;
      }

      const extractedProducts: ExtractedCatalogProduct[] = [];

      const processSinglePage = async (pIdx: number): Promise<ExtractedCatalogProduct[]> => {
        const pageNumber = pIdx + 1;
        const pagePath = path.join(tmpDir, pageFiles[pIdx]);

        const { stdout: dimStdout } = await execFileAsync(
          '/usr/bin/identify',
          ['-format', '%w %h', pagePath],
          { timeout: 10000 }
        );
        const [wRaw, hRaw] = dimStdout.trim().split(/\s+/);
        const pageW = Math.max(100, parseInt(wRaw ?? '1000', 10) || 1000);
        const pageH = Math.max(100, parseInt(hRaw ?? '1000', 10) || 1000);

        const pageBuf = await fs.promises.readFile(pagePath);
        const pageBase64 = pageBuf.toString('base64');

        let detections: GeminiPdfProductDetection[] = [];
        try {
          detections = await runGeminiPdfPageRecognition(
            ai,
            pageBase64,
            pageNumber
          );
        } catch (pageErr) {
          console.warn(`PDF page ${pageNumber} Gemini fallback triggered:`, pageErr instanceof Error ? pageErr.message : pageErr);
          detections = [];
        }

        // Fallback entry if page could not be segmented individually
        if (detections.length === 0) {
          detections = [
            {
              box_2d: [40, 40, 960, 960],
              productName: `Catalog Item (Page ${pageNumber})`,
              brandName: '',
              productType: 'Grocery Product',
              category: 'Needs Review',
              subcategory: '',
              packageSize: '',
              price: null,
              confidence: 0.3,
              needsReview: true,
              notes: 'Automatic segmentation fallback; verify product details.',
            },
          ];
        }

        const pageItems: ExtractedCatalogProduct[] = [];
        for (let iIdx = 0; iIdx < detections.length; iIdx++) {
          const det = detections[iIdx];
          const rawName = String(det.productName ?? '').trim();
          if (!rawName) continue;

          const confidence =
            typeof det.confidence === 'number' && Number.isFinite(det.confidence)
              ? Math.max(0, Math.min(1, det.confidence))
              : 0.7;
          const brandName = String(det.brandName ?? '').trim().slice(0, 100);
          const productType = String(det.productType ?? '').trim().slice(0, 80);
          const subcategory = String(det.subcategory ?? '').trim().slice(0, 80);
          const packageSize = String(det.packageSize ?? '').trim().slice(0, 40);
          const category = normalizeGroceryCategory(det.category, confidence);
          const parsedPrice =
            typeof det.price === 'number' &&
            Number.isFinite(det.price) &&
            det.price > 0 &&
            det.price <= 100000
              ? Math.round(det.price * 100) / 100
              : null;
          const needsReview =
            Boolean(det.needsReview) ||
            confidence < 0.55 ||
            category === 'Needs Review';

          // Convert normalized [ymin, xmin, ymax, xmax] -> pixel crop with clean padding
          const box = Array.isArray(det.box_2d) && det.box_2d.length === 4 ? det.box_2d : null;
          let ymin = box ? Number(box[0]) : 40;
          let xmin = box ? Number(box[1]) : 40;
          let ymax = box ? Number(box[2]) : 960;
          let xmax = box ? Number(box[3]) : 960;

          if (
            !Number.isFinite(ymin) ||
            !Number.isFinite(xmin) ||
            !Number.isFinite(ymax) ||
            !Number.isFinite(xmax) ||
            xmax <= xmin + 25 ||
            ymax <= ymin + 25
          ) {
            ymin = 40;
            xmin = 40;
            ymax = 960;
            xmax = 960;
          }

          ymin = Math.max(0, Math.min(970, ymin - 12));
          xmin = Math.max(0, Math.min(970, xmin - 12));
          ymax = Math.max(ymin + 30, Math.min(1000, ymax + 12));
          xmax = Math.max(xmin + 30, Math.min(1000, xmax + 12));

          const cropX = Math.max(0, Math.round((xmin / 1000) * pageW));
          const cropY = Math.max(0, Math.round((ymin / 1000) * pageH));
          const cropW = Math.max(40, Math.min(pageW - cropX, Math.round(((xmax - xmin) / 1000) * pageW)));
          const cropH = Math.max(40, Math.min(pageH - cropY, Math.round(((ymax - ymin) / 1000) * pageH)));

          const slug = sanitizeFilenameSlug(`${brandName}_${rawName}`);
          const fileSlug = `pdf_${pdfHash10}_p${String(pageNumber).padStart(2, '0')}_i${String(iIdx + 1).padStart(2, '0')}_${slug}.jpg`;
          const destPath = path.join(productsOutDir, fileSlug);

          await execFileAsync(
            '/usr/bin/convert',
            [
              pagePath,
              '-crop',
              `${cropW}x${cropH}+${cropX}+${cropY}`,
              '+repage',
              '-resize',
              '440x320>',
              '-background',
              '#FAF7F0',
              '-gravity',
              'center',
              '-extent',
              '480x360',
              '-strip',
              '-quality',
              '90',
              destPath,
            ],
            { timeout: 15000 }
          );

          const cleanSlugId = sanitizeFilenameSlug(rawName)
            .slice(0, 20)
            .replace(/_/g, '-')
            .replace(/^-+|-+$/g, '');
          const productId = `pdf-${pdfHash10}-p${pageNumber}-i${iIdx + 1}${cleanSlugId ? `-${cleanSlugId}` : ''}`
            .slice(0, 78)
            .replace(/-+$/g, '');

          pageItems.push({
            id: productId,
            productName: rawName.slice(0, 120),
            brandName,
            productType,
            category,
            subcategory,
            packageSize,
            price: parsedPrice,
            priceUnavailable: parsedPrice === null,
            confidence,
            needsReview,
            notes: typeof det.notes === 'string' ? det.notes.slice(0, 200) : undefined,
            image: `/assets/products/${fileSlug}`,
            imageFormat: 'jpg',
            sourcePdfHash: pdfHash,
            pageNumber,
          });
        }
        return pageItems;
      };

      const CONCURRENCY = 3;
      for (let start = 0; start < pageFiles.length; start += CONCURRENCY) {
        const batchIndices = Array.from(
          { length: Math.min(CONCURRENCY, pageFiles.length - start) },
          (_, k) => start + k
        );
        const batchResults = await Promise.all(batchIndices.map((idx) => processSinglePage(idx)));
        for (const items of batchResults) {
          extractedProducts.push(...items);
        }
      }

      res.json({
        pdfHash,
        sourceFileName: typeof fileName === 'string' ? fileName.slice(0, 120) : 'catalog.pdf',
        totalPages: pageFiles.length,
        totalExtracted: extractedProducts.length,
        items: extractedProducts,
      });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'PDF catalog extraction failed.';
      console.error('PDF catalog processing error:', message);
      const status =
        message.includes('API_KEY_INVALID') ||
        message.includes('PERMISSION_DENIED')
          ? 403
          : message.includes('RESOURCE_EXHAUSTED')
            ? 429
            : message.includes('503') || message.includes('UNAVAILABLE')
              ? 503
              : 500;
      res.status(status).json({
        error:
          status === 403
            ? 'Gemini API key is invalid or unauthorized. Please check Settings > Secrets.'
            : status === 429
              ? 'AI rate limit reached while scanning the PDF. Please wait a moment and try again.'
              : status === 503
                ? 'AI vision service is temporarily busy. Please try again in a few seconds.'
                : 'Failed to process PDF product images. Please ensure the file is a valid PDF.',
      });
    } finally {
      await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  // Ensure unmatched /api/* requests always return JSON 404 instead of SPA index.html
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  const distDir = path.resolve(__dirname, 'dist');
  const distIndexPath = path.join(distDir, 'index.html');
  const hasDistBuild = fs.existsSync(distIndexPath);
  const isProd =
    process.env.NODE_ENV === 'production' ||
    (process.env.NODE_ENV !== 'development' && hasDistBuild);

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(distIndexPath);
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`KiranaSetu server running on http://localhost:${PORT}`);
  });
}

startServer();
