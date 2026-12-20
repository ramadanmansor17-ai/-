import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const GEMINI_MODEL = 'gemini-helium';

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_IMAGE_BASE64_LENGTH = 3_500_000; // ~2.6MB raw image bytes
const MAX_MESSAGE_LENGTH = 500;
const MAX_CATALOG_ITEMS = 180;
const MAX_HISTORY_TURNS = 8;

const aiKey = process.env.GEMINI_API_KEY?.trim() || '';
const isGeminiKeyConfigured = Boolean(aiKey && aiKey !== 'MY_GEMINI_API_KEY');

const ai = isGeminiKeyConfigured
  ? new GoogleGenAI({
      apiKey: aiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

// Simple in-memory per-IP rate limiter (sliding 60s window)
const rateBuckets = new Map<string, number[]>();
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 24;

function checkRateLimit(req: Request, res: Response, next: NextFunction) {
  const ip =
    (typeof req.headers['x-forwarded-for'] === 'string'
      ? req.headers['x-forwarded-for'].split(',')[0].trim()
      : req.socket.remoteAddress) || 'unknown';
  const now = Date.now();
  const prev = rateBuckets.get(ip) || [];
  const active = prev.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
  if (active.length >= RATE_LIMIT_MAX_REQUESTS) {
    res.status(429).json({
      error: 'تم تجاوز الحد المسموح من الطلبات خلال الدقيقة. يرجى الانتظار لحظات والمحاولة مجدداً.',
      code: 'RATE_LIMITED',
    });
    return;
  }
  active.push(now);
  rateBuckets.set(ip, active);
  if (rateBuckets.size > 2000) {
    for (const [k, timestamps] of rateBuckets.entries()) {
      const fresh = timestamps.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
      if (fresh.length === 0) rateBuckets.delete(k);
      else rateBuckets.set(k, fresh);
    }
  }
  next();
}

function clampString(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function mapGeminiError(error: unknown): { status: number; message: string; code: string } {
  const rawMessage = error instanceof Error ? error.message : String(error ?? '');
  const upper = rawMessage.toUpperCase();
  if (upper.includes('API_KEY_INVALID') || upper.includes('PERMISSION_DENIED') || upper.includes('403')) {
    return {
      status: 503,
      code: 'AI_KEY_INVALID',
      message:
        'مفتاح خدمة الذكاء الاصطناعي غير صالح أو غير مفعّل حالياً. يرجى مراجعة إعدادات Secrets في لوحة المنصة.',
    };
  }
  if (upper.includes('RESOURCE_EXHAUSTED') || upper.includes('429') || upper.includes('QUOTA')) {
    return {
      status: 429,
      code: 'AI_QUOTA_EXCEEDED',
      message: 'تم الوصول للحد المؤقت لاستخدام الخدمة الذكية. يرجى المحاولة بعد قليل.',
    };
  }
  return {
    status: 502,
    code: 'AI_UPSTREAM_ERROR',
    message: 'تعذّر إتمام التحليل الذكي حالياً. يمكنك استخدام البحث النصي أو الصوتي مباشرة.',
  };
}

interface CatalogSnapshotItem {
  id: string;
  name: string;
  price: number;
  oldPrice?: number;
  unit?: string;
  weight?: string;
  brand?: string;
  category: string;
  isSpecialOffer?: boolean;
  isNew?: boolean;
  availableBranches?: string[];
}

function sanitizeCatalogSnapshot(raw: unknown): CatalogSnapshotItem[] {
  if (!Array.isArray(raw)) return [];
  const items: CatalogSnapshotItem[] = [];
  for (const entry of raw.slice(0, MAX_CATALOG_ITEMS)) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const id = clampString(obj.id, 128);
    const name = clampString(obj.name, 200);
    if (!id || !name) continue;
    const price =
      typeof obj.price === 'number' && Number.isFinite(obj.price) && obj.price >= 0
        ? Number(obj.price.toFixed(2))
        : 0;
    const oldPrice =
      typeof obj.oldPrice === 'number' && Number.isFinite(obj.oldPrice) && obj.oldPrice > 0
        ? Number(obj.oldPrice.toFixed(2))
        : undefined;
    const branches = Array.isArray(obj.availableBranches)
      ? obj.availableBranches
          .filter((b): b is string => typeof b === 'string' && b.trim().length > 0)
          .slice(0, 6)
          .map((b) => b.trim().slice(0, 60))
      : undefined;

    items.push({
      id,
      name,
      price,
      oldPrice,
      unit: clampString(obj.unit, 50) || undefined,
      weight: clampString(obj.weight, 50) || undefined,
      brand: clampString(obj.brand, 60) || undefined,
      category: clampString(obj.category, 80) || 'متنوع',
      isSpecialOffer: Boolean(obj.isSpecialOffer),
      isNew: Boolean(obj.isNew),
      availableBranches: branches && branches.length > 0 ? branches : undefined,
    });
  }
  return items;
}

const app = express();
app.disable('x-powered-by');

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.use(express.json({ limit: '4mb' }));

// ==================== API ROUTES ====================

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    aiConfigured: isGeminiKeyConfigured,
  });
});

/**
 * Transient image recognition for Emran Mall visual product search.
 * Customer images are never saved to disk or database.
 */
app.post('/api/search/image', checkRateLimit, async (req: Request, res: Response) => {
  if (!ai) {
    res.status(503).json({
      error:
        'ميزة تحليل الصور بالذكاء الاصطناعي تتطلب تفعيل مفتاح Gemini API في إعدادات Secrets. يمكنك استخدام البحث النصي أو الصوتي مباشرة.',
      code: 'AI_NOT_CONFIGURED',
    });
    return;
  }

  const body = req.body as Record<string, unknown> | undefined;
  const rawBase64 = typeof body?.imageBase64 === 'string' ? body.imageBase64.trim() : '';
  const mimeType = typeof body?.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';
  const categories = Array.isArray(body?.categories)
    ? body.categories
        .filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
        .slice(0, 30)
        .map((c) => c.trim().slice(0, 80))
    : [];

  if (!rawBase64 || !ALLOWED_IMAGE_MIMES.has(mimeType)) {
    res.status(400).json({
      error: 'يرجى اختيار صورة صالحة بصيغة JPG أو PNG أو WebP.',
      code: 'INVALID_IMAGE',
    });
    return;
  }

  const cleanBase64 = rawBase64.replace(/^data:image\/[a-zA-Z+]+;base64,/, '');
  if (cleanBase64.length < 100 || cleanBase64.length > MAX_IMAGE_BASE64_LENGTH) {
    res.status(400).json({
      error: 'حجم الصورة غير مدعوم. يرجى اختيار صورة أصغر أو أوضح.',
      code: 'IMAGE_SIZE_ERROR',
    });
    return;
  }

  try {
    const categoriesLine =
      categories.length > 0
        ? `الأقسام المتوفرة في عمران مول: ${categories.join('، ')}.`
        : 'الأقسام الشائعة: لحوم ودواجن، خضار وفواكه، ألبان وأجبان، مواد تموينية، معلبات، منظفات، مشروبات وعصائر، حلويات، مكسرات، عناية شخصية، أدوات منزلية.';

    const interaction = await ai.interactions.create({
      model: GEMINI_MODEL,
      store: false,
      system_instruction:
        'أنت محلل صور منتجات لمتجر سوبرماركت عربي في الأردن (عمران مول). ' +
        'حلّل الصورة بدقة وأرجع فقط JSON مطابق للمخطط المطلوب دون أي نص إضافي. ' +
        'استخرج اسم المنتج بالعربية، العلامة التجارية إن كانت واضحة، أقرب قسم من قائمة الأقسام، ' +
        'ومجموعة كلمات مفتاحية عربية وإنجليزية (شاملة المرادفات الشعبية في الأردن مثل بندورة/طماطم، لبن/زبادي، دجاج/فروج، بطاطا/بطاطس). ' +
        'إذا لم تكن الصورة لمنتج واضح، اضبط isProductImage على false ولا تخترع علامة تجارية.',
      input: [
        {
          type: 'image',
          mime_type: mimeType,
          data: cleanBase64,
        },
        {
          type: 'text',
          text: `${categoriesLine}\nتعرّف على المنتج الظاهر في الصورة واقترح كلمات بحث مناسبة بالعربية.`,
        },
      ],
      generation_config: {
        thinking_level: 'low',
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            isProductImage: {
              type: 'boolean',
              description: 'true if the image clearly shows a grocery/household product or food item',
            },
            detectedName: {
              type: 'string',
              description: 'Short Arabic product name identified in the image',
            },
            brand: {
              type: 'string',
              description: 'Brand name if clearly visible, otherwise empty string',
            },
            categoryHint: {
              type: 'string',
              description: 'Closest matching category name from the provided list',
            },
            keywords: {
              type: 'array',
              items: { type: 'string' },
              description: 'Up to 10 Arabic/English search keywords including synonyms',
            },
            descriptionAr: {
              type: 'string',
              description: 'One short Arabic sentence describing what was detected',
            },
            confidence: {
              type: 'number',
              description: 'Detection confidence from 0 to 100',
            },
          },
          required: [
            'isProductImage',
            'detectedName',
            'brand',
            'categoryHint',
            'keywords',
            'descriptionAr',
            'confidence',
          ],
        },
      },
    });

    const jsonStr = interaction.output_text?.trim() || '{}';
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(jsonStr) as Record<string, unknown>;
    } catch {
      res.status(502).json({
        error: 'تعذّر قراءة نتيجة تحليل الصورة. جرّب التقاط صورة أوضح للمنتج.',
        code: 'INVALID_AI_RESPONSE',
      });
      return;
    }

    const keywords = Array.isArray(parsed.keywords)
      ? parsed.keywords
          .filter((k): k is string => typeof k === 'string' && k.trim().length > 0)
          .slice(0, 12)
          .map((k) => k.trim().slice(0, 60))
      : [];

    const rawConfidence = typeof parsed.confidence === 'number' ? parsed.confidence : 0;
    const confidence = Math.max(0, Math.min(100, Math.round(rawConfidence)));

    res.json({
      isProductImage: Boolean(parsed.isProductImage),
      detectedName: clampString(parsed.detectedName, 120),
      brand: clampString(parsed.brand, 80),
      categoryHint: clampString(parsed.categoryHint, 80),
      keywords,
      descriptionAr: clampString(parsed.descriptionAr, 240),
      confidence,
    });
  } catch (error) {
    console.error('[api/search/image] error:', error instanceof Error ? error.message : 'unknown');
    const mapped = mapGeminiError(error);
    res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
  }
});

/**
 * Emran Mall Smart Assistant grounded strictly on the live catalog snapshot.
 * Never invents products, prices, discounts, or availability.
 */
app.post('/api/assistant', checkRateLimit, async (req: Request, res: Response) => {
  if (!ai) {
    res.status(503).json({
      error:
        'مساعد عمران مول الذكي يتطلب تفعيل مفتاح Gemini API في إعدادات Secrets. لا يزال بإمكانك استخدام البحث الذكي والفلاتر والبحث الصوتي مباشرة.',
      code: 'AI_NOT_CONFIGURED',
    });
    return;
  }

  const body = req.body as Record<string, unknown> | undefined;
  const message = clampString(body?.message, MAX_MESSAGE_LENGTH);
  const currency = clampString(body?.currency, 20) || 'JD';
  const catalogSnapshot = sanitizeCatalogSnapshot(body?.catalogSnapshot);

  if (!message) {
    res.status(400).json({
      error: 'يرجى كتابة سؤالك أولاً.',
      code: 'EMPTY_MESSAGE',
    });
    return;
  }

  const validIds = new Set(catalogSnapshot.map((item) => item.id));
  const history = Array.isArray(body?.history)
    ? body.history
        .slice(-MAX_HISTORY_TURNS)
        .map((h) => {
          if (!h || typeof h !== 'object') return null;
          const obj = h as Record<string, unknown>;
          const role = obj.role === 'assistant' ? 'مساعد عمران مول' : 'الزبون';
          const text = clampString(obj.text, 400);
          return text ? `${role}: ${text}` : null;
        })
        .filter((x): x is string => Boolean(x))
    : [];

  try {
    const compactCatalog = catalogSnapshot
      .map((item) => {
        const parts = [`[${item.id}] ${item.name} | القسم: ${item.category}`];
        parts.push(item.price > 0 ? `السعر: ${item.price} ${currency}` : 'السعر: قيد التحديد');
        if (item.oldPrice && item.oldPrice > item.price) parts.push(`قبل: ${item.oldPrice} ${currency}`);
        if (item.unit) parts.push(`الوحدة: ${item.unit}`);
        if (item.weight) parts.push(`الوزن: ${item.weight}`);
        if (item.brand) parts.push(`العلامة: ${item.brand}`);
        if (item.isSpecialOffer) parts.push('عرض خاص');
        if (item.isNew) parts.push('جديد');
        if (item.availableBranches?.length) {
          parts.push(`حصري في: ${item.availableBranches.join('، ')}`);
        }
        return parts.join(' | ');
      })
      .join('\n');

    const prompt =
      (history.length > 0 ? `سياق المحادثة السابقة:\n${history.join('\n')}\n\n` : '') +
      `قائمة منتجات عمران مول الحقيقية المتوفرة حالياً (عددها ${catalogSnapshot.length}):\n` +
      `${compactCatalog}\n\n` +
      `سؤال الزبون الحالي: ${message}`;

    const interaction = await ai.interactions.create({
      model: GEMINI_MODEL,
      store: false,
      system_instruction:
        'أنت «مساعد عمران مول الذكي»، مساعد تسوق ودود ومحترف يتحدث باللغة العربية الواضحة والقريبة من اللهجة الأردنية الراقية. ' +
        'قواعد صارمة لا يجوز مخالفتها أبداً:\n' +
        '1. اعتمد فقط وحصرياً على قائمة منتجات عمران مول الحقيقية المرسلة لك.\n' +
        '2. لا تخترع أي منتج أو سعر أو خصم أو توفر غير موجود في القائمة حرفياً.\n' +
        '3. إذا طلب الزبون منتجاً غير موجود، أخبره بوضوح أنه غير مدرج حالياً في العروض، واقترح بدائل حقيقية من القائمة مع ذكر أنها «بدائل مقترحة» وليست مطابقة.\n' +
        '4. عند مقارنة المنتجات، قارن بدقة حسب السعر والوزن/الوحدة والعلامة التجارية والخصم الموجود في القائمة فقط.\n' +
        '5. عند مساعدة الزبون في إعداد قائمة تسوق، ضع أسماء المنتجات الفعلية في shoppingListSuggestions ومعرّفاتها في matchedProductIds.\n' +
        '6. اجعل الإجابة مختصرة وواضحة ومفيدة ومرتبة (يفضّل 2 إلى 5 جمل أو نقاط موجزة)، وأعد جميع المعرّفات [id] بدقة كما هي في القائمة.',
      input: prompt,
      generation_config: {
        thinking_level: 'low',
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            reply: {
              type: 'string',
              description: 'Helpful Arabic response strictly grounded in the provided Emran Mall catalog',
            },
            matchedProductIds: {
              type: 'array',
              items: { type: 'string' },
              description: 'Exact product IDs from the catalog that directly answer the request (max 8)',
            },
            alternativeProductIds: {
              type: 'array',
              items: { type: 'string' },
              description: 'Exact product IDs from the catalog suggested as alternatives/similar items (max 6)',
            },
            shoppingListSuggestions: {
              type: 'array',
              items: { type: 'string' },
              description: 'Short product names to add to the customer shopping list if requested (max 10)',
            },
          },
          required: ['reply', 'matchedProductIds', 'alternativeProductIds', 'shoppingListSuggestions'],
        },
      },
    });

    const jsonStr = interaction.output_text?.trim() || '{}';
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(jsonStr) as Record<string, unknown>;
    } catch {
      res.status(502).json({
        error: 'تعذّر تنسيق رد المساعد حالياً. يرجى إعادة المحاولة.',
        code: 'INVALID_AI_RESPONSE',
      });
      return;
    }

    const filterValidIds = (arr: unknown, max: number) =>
      Array.isArray(arr)
        ? Array.from(
            new Set(
              arr
                .filter((id): id is string => typeof id === 'string' && validIds.has(id.trim()))
                .map((id) => id.trim())
            )
          ).slice(0, max)
        : [];

    const shoppingListSuggestions = Array.isArray(parsed.shoppingListSuggestions)
      ? parsed.shoppingListSuggestions
          .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
          .slice(0, 10)
          .map((s) => s.trim().slice(0, 120))
      : [];

    res.json({
      reply: clampString(parsed.reply, 2000) || 'إليك أقرب النتائج المتوفرة حالياً في عمران مول.',
      matchedProductIds: filterValidIds(parsed.matchedProductIds, 8),
      alternativeProductIds: filterValidIds(parsed.alternativeProductIds, 6),
      shoppingListSuggestions,
    });
  } catch (error) {
    console.error('[api/assistant] error:', error instanceof Error ? error.message : 'unknown');
    const mapped = mapGeminiError(error);
    res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
  }
});

// ==================== VITE / STATIC SERVING ====================

async function startServer() {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.use((req, res, next) => {
        if (req.path.startsWith('/api/')) {
          res.status(404).json({ error: 'Not found' });
          return;
        }
        if (req.method !== 'GET') {
          next();
          return;
        }
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Emran Mall server listening on http://localhost:${PORT} (AI: ${isGeminiKeyConfigured ? 'ready' : 'not-configured'})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
