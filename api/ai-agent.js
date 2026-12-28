/**
 * Vercel Serverless Function: /api/ai-agent (HARDENED — SEC-04)
 * - Wajib JWT Supabase Auth valid (Authorization: Bearer <access_token>)
 * - CORS dibatasi ke whitelist ALLOWED_ORIGINS (tanpa '*')
 * - Rate limit per user/IP (sliding window 20 req / menit -> 429)
 * - Batas ukuran gambar OCR (maks 4 MB decoded -> 413) & validasi MIME allowlist
 * - GEMINI_API_KEY murni dari environment variable server
 */

const GEMINI_MODEL = 'gemini-2.5-flash';
const MAX_IMAGE_BYTES = 4 * 1024 * 1024; // 4 MB
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX_REQ = 20;

// Catatan: in-memory map efektif per warm serverless instance.
// Untuk skala multi-instance tinggi, hubungkan ke Upstash Redis / Vercel KV.
const rateBuckets = new Map();

function checkRateLimit(key) {
  const now = Date.now();
  const entry = rateBuckets.get(key) || [];
  const recent = entry.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
  if (recent.length >= RATE_LIMIT_MAX_REQ) {
    return false;
  }
  recent.push(now);
  rateBuckets.set(key, recent);
  return true;
}

export function resetRateLimitBucketsForTest() {
  rateBuckets.clear();
}

function getAllowedOrigins() {
  const raw = String(process.env.ALLOWED_ORIGINS || '').trim();
  const list = raw
    ? raw.split(',').map((s) => s.trim()).filter(Boolean)
    : [];
  if (process.env.NODE_ENV !== 'production') {
    list.push('http://localhost:5173', 'http://127.0.0.1:5173');
  }
  return list;
}

async function verifySupabaseJwt(authHeader) {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { ok: false, status: 401, error: 'Unauthorized: Bearer token wajib disertakan.' };
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    return { ok: false, status: 401, error: 'Unauthorized: token kosong.' };
  }

  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const supabaseAnonKey = (process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '').trim();
  if (!supabaseUrl || !supabaseAnonKey) {
    return { ok: false, status: 500, error: 'Konfigurasi Supabase Auth server belum lengkap.' };
  }

  try {
    const resp = await fetch(`${supabaseUrl}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: supabaseAnonKey,
        Authorization: `Bearer ${token}`
      }
    });
    if (!resp.ok) {
      return { ok: false, status: 401, error: 'Unauthorized: token Supabase tidak valid atau kedaluwarsa.' };
    }
    const user = await resp.json();
    if (!user?.id) {
      return { ok: false, status: 401, error: 'Unauthorized: identitas user tidak ditemukan.' };
    }
    return { ok: true, user };
  } catch {
    return { ok: false, status: 503, error: 'Gagal memverifikasi token ke Supabase Auth.' };
  }
}

export default async function handler(req, res) {
  const origin = req.headers?.origin || '';
  const allowedOrigins = getAllowedOrigins();

  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (origin) {
    if (allowedOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
    } else {
      return res.status(403).json({ error: 'CORS: Origin tidak diizinkan.' });
    }
  }

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ error: 'Method tidak diizinkan.' });
  }

  // Wajib JWT Supabase Auth pada GET maupun POST
  const auth = await verifySupabaseJwt(req.headers?.authorization || '');
  if (!auth.ok) {
    return res.status(auth.status).json({ error: auth.error });
  }

  // Rate limiting per user_id + IP
  const ip = req.headers?.['x-forwarded-for']?.split(',')[0]?.trim() || 'unknown';
  const rlKey = `${auth.user.id}:${ip}`;
  if (!checkRateLimit(rlKey)) {
    return res.status(429).json({ error: 'Terlalu banyak permintaan. Coba lagi dalam 1 menit.' });
  }

  const serverKey = process.env.GEMINI_API_KEY || '';

  if (req.method === 'GET') {
    return res.status(200).json({
      ok: true,
      configured: Boolean(serverKey),
      model: GEMINI_MODEL
    });
  }

  if (!serverKey) {
    return res.status(400).json({
      error: 'GEMINI_API_KEY belum diatur di environment variable server.',
      code: 'MISSING_API_KEY'
    });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const { mode = 'chat', message = '', history = [], erpSnapshot = {}, imageBase64 = '', mimeType = 'image/jpeg' } = body;

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(serverKey)}`;

    if (mode === 'ocr_receipt') {
      if (!imageBase64 || typeof imageBase64 !== 'string') {
        return res.status(400).json({ error: 'Gambar nota/invoice tidak ditemukan.' });
      }
      if (!ALLOWED_MIME_TYPES.has(String(mimeType || '').toLowerCase())) {
        return res.status(400).json({ error: 'Format gambar tidak diizinkan. Gunakan JPEG, PNG, atau WebP.' });
      }
      const approxBytes = Math.ceil((imageBase64.length * 3) / 4);
      if (approxBytes > MAX_IMAGE_BYTES) {
        return res.status(413).json({ error: 'Ukuran gambar melebihi batas maksimal 4 MB.' });
      }

      const ocrPrompt =
        'Anda adalah asisten akuntansi OCR ERP Indonesia. Ekstrak data dari gambar nota/invoice pembelian ini ke dalam format JSON valid SAJA tanpa markdown code fence.\n' +
        'Struktur JSON wajib:\n' +
        '{\n' +
        '  "vendorName": "Nama toko/vendor",\n' +
        '  "invoiceNumber": "Nomor nota/invoice jika ada atau string kosong",\n' +
        '  "invoiceDate": "YYYY-MM-DD jika terbaca atau string kosong",\n' +
        '  "title": "Judul singkat kebutuhan pembelian",\n' +
        '  "totalAmount": 0,\n' +
        '  "items": [{ "description": "Nama barang/jasa", "qty": 1, "unitPrice": 0, "ppnRate": 0 }],\n' +
        '  "notes": "Catatan singkat tambahan"\n' +
        '}\n' +
        'Pastikan semua angka (qty, unitPrice, ppnRate, totalAmount) berupa number Rupiah tanpa titik/koma.';

      const geminiResp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [
                { text: ocrPrompt },
                { inline_data: { mime_type: mimeType, data: imageBase64 } }
              ]
            }
          ],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: 'application/json'
          }
        })
      });

      const data = await geminiResp.json();
      if (!geminiResp.ok) {
        return res.status(geminiResp.status).json({
          error: data?.error?.message || 'Gagal memproses OCR dengan Gemini API.'
        });
      }

      const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
      const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
      const extracted = JSON.parse(cleaned);
      return res.status(200).json({ ok: true, mode: 'ocr_receipt', extracted });
    }

    const systemInstruction =
      'Anda adalah **AI Finance, Tax & Travel ERP Agent** yang tertanam langsung di aplikasi Finance & Tax Core (Travel ERP) milik pengguna di Indonesia.\n' +
      'ATURAN KETAT:\n' +
      '1. Jawab dalam Bahasa Indonesia yang ringkas, profesional, terstruktur dengan poin/bullet, dan mudah dipahami tim Finance/Manager.\n' +
      '2. SELALU gunakan angka persis dari DATA ERP REAL-TIME (JSON) yang diberikan. DILARANG mengarang atau menebak angka yang tidak ada di data.\n' +
      '3. Format mata uang dalam Rupiah (contoh: Rp 12.500.000).\n' +
      '4. Jika ada temuan penting (misal piutang overdue, PR menunggu approval, atau neraca tidak seimbang), beri saran tindak lanjut yang konkret.\n\n' +
      `DATA ERP REAL-TIME:\n${JSON.stringify(erpSnapshot)}`;

    const contents = [
      ...(Array.isArray(history) ? history.slice(-6) : []).map((h) => ({
        role: h.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: String(h.text || '').slice(0, 4000) }]
      })),
      {
        role: 'user',
        parts: [{ text: String(message || 'Berikan ringkasan keuangan hari ini.').slice(0, 4000) }]
      }
    ];

    const geminiResp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemInstruction }] },
        contents,
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 1024
        }
      })
    });

    const data = await geminiResp.json();
    if (!geminiResp.ok) {
      return res.status(geminiResp.status).json({
        error: data?.error?.message || 'Gagal mendapatkan respons dari Gemini API.'
      });
    }

    const replyText =
      data?.candidates?.[0]?.content?.parts?.map((p) => p.text).filter(Boolean).join('\n') ||
      'Maaf, tidak ada respons dari AI.';

    return res.status(200).json({ ok: true, mode: 'chat', text: replyText });
  } catch (err) {
    return res.status(500).json({
      error: err?.message || 'Terjadi kesalahan internal pada AI Agent API.'
    });
  }
}
