/**
 * Vercel Serverless Function: /api/ai-agent
 * Menghubungkan Web ERP langsung ke Gemini API (gemini-2.5-flash)
 * untuk mode Chat Analitik Keuangan & OCR Nota/Invoice -> Draft PR.
 */

const GEMINI_MODEL = 'gemini-2.5-flash';

export default async function handler(req, res) {
  // CORS headers untuk kemudahan akses local/preview
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-gemini-api-key');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const serverKey = process.env.GEMINI_API_KEY || '';
  const clientKey = typeof req.headers['x-gemini-api-key'] === 'string' ? req.headers['x-gemini-api-key'].trim() : '';
  const apiKey = serverKey || clientKey;

  if (req.method === 'GET') {
    return res.status(200).json({
      ok: true,
      configured: Boolean(serverKey),
      model: GEMINI_MODEL
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method tidak diizinkan.' });
  }

  if (!apiKey) {
    return res.status(400).json({
      error: 'GEMINI_API_KEY belum diatur di Vercel Environment Variables atau pengaturan AI Agent.',
      code: 'MISSING_API_KEY'
    });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const { mode = 'chat', message = '', history = [], erpSnapshot = {}, imageBase64 = '', mimeType = 'image/jpeg' } = body;

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`;

    if (mode === 'ocr_receipt') {
      if (!imageBase64) {
        return res.status(400).json({ error: 'Gambar nota/invoice tidak ditemukan.' });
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

    // Default mode: 'chat'
    const systemInstruction =
      'Anda adalah **AI Finance, Tax & Travel ERP Agent** yang tertanam langsung di aplikasi Finance & Tax Core (Travel ERP) milik pengguna di Indonesia.\n' +
      'ATURAN KETAT:\n' +
      '1. Jawab dalam Bahasa Indonesia yang ringkas, profesional, terstruktur dengan poin/bullet, dan mudah dipahami tim Finance/Manager.\n' +
      '2. SELALU gunakan angka persis dari DATA ERP REAL-TIME (JSON) yang diberikan. DILARANG mengarang atau menebak angka yang tidak ada di data.\n' +
      '3. Format mata uang dalam Rupiah (contoh: Rp 12.500.000).\n' +
      '4. Jika ada temuan penting (misal piutang overdue, PR menunggu approval, atau neraca tidak seimbang), beri saran tindak lanjut yang konkret.\n\n' +
      `DATA ERP REAL-TIME:\n${JSON.stringify(erpSnapshot)}`;

    const contents = [
      ...(Array.isArray(history) ? history.slice(-6) : []).map(h => ({
        role: h.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: String(h.text || '') }]
      })),
      {
        role: 'user',
        parts: [{ text: String(message || 'Berikan ringkasan keuangan hari ini.') }]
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
      data?.candidates?.[0]?.content?.parts?.map(p => p.text).filter(Boolean).join('\n') ||
      'Maaf, tidak ada respons dari AI.';

    return res.status(200).json({ ok: true, mode: 'chat', text: replyText });
  } catch (err) {
    return res.status(500).json({
      error: err?.message || 'Terjadi kesalahan internal pada AI Agent API.'
    });
  }
}
