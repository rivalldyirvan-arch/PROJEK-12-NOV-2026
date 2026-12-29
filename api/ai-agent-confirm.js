/**
 * Vercel Serverless Function: /api/ai-agent-confirm (Tahap 2 — Konfirmasi/Batal Draf)
 *
 * Endpoint TERPISAH dari /api/ai-agent agar AI Agent tidak pernah mengeksekusi
 * aksi tulis sendiri. Hanya pembuat draf (`created_by = auth.uid()`) yang dapat
 * mengonfirmasi atau membatalkan, dan eksekusi terjadi dalam 1 transaksi RPC atomik.
 */

import { createClient } from '@supabase/supabase-js';

function getAllowedOrigins() {
  const raw = String(process.env.ALLOWED_ORIGINS || '').trim();
  const list = raw
    ? raw.split(',').map((s) => s.trim()).filter(Boolean)
    : [];
  for (const host of [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL]) {
    const clean = String(host || '').trim().replace(/^https?:\/\//, '').replace(/\/+$/, '');
    if (clean) list.push(`https://${clean}`);
  }
  if (process.env.NODE_ENV !== 'production') {
    list.push('http://localhost:5173', 'http://127.0.0.1:5173');
  }
  return Array.from(new Set(list));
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
      headers: { apikey: supabaseAnonKey, Authorization: `Bearer ${token}` }
    });
    if (!resp.ok) {
      return { ok: false, status: 401, error: 'Unauthorized: token Supabase tidak valid atau kedaluwarsa.' };
    }
    const user = await resp.json();
    if (!user?.id) {
      return { ok: false, status: 401, error: 'Unauthorized: identitas user tidak ditemukan.' };
    }
    return { ok: true, user, token, supabaseUrl, supabaseAnonKey };
  } catch {
    return { ok: false, status: 503, error: 'Gagal memverifikasi token ke Supabase Auth.' };
  }
}

export default async function handler(req, res) {
  const origin = req.headers?.origin || '';
  const allowedOrigins = getAllowedOrigins();

  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (origin) {
    if (allowedOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
    } else {
      return res.status(403).json({ error: 'CORS: Origin tidak diizinkan.' });
    }
  }

  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method tidak diizinkan.' });

  const auth = await verifySupabaseJwt(req.headers?.authorization || '');
  if (!auth.ok) return res.status(auth.status).json({ error: auth.error });

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const draftId = String(body?.draftId || '').trim();
    const decision = String(body?.decision || '').trim(); // 'confirm' | 'cancel'

    if (!draftId) {
      return res.status(400).json({ error: 'draftId wajib diisi.' });
    }
    if (decision !== 'confirm' && decision !== 'cancel') {
      return res.status(400).json({ error: 'decision harus "confirm" atau "cancel".' });
    }

    const userSupabase = createClient(auth.supabaseUrl, auth.supabaseAnonKey, {
      global: { headers: { Authorization: `Bearer ${auth.token}` } },
      auth: { persistSession: false, autoRefreshToken: false }
    });

    const rpcName = decision === 'confirm' ? 'confirm_ai_agent_draft' : 'cancel_ai_agent_draft';
    const { data, error } = await userSupabase.rpc(rpcName, { p_draft_id: draftId });

    if (error) {
      const msg = String(error.message || 'Gagal memproses draf.');
      const status = /forbidden/i.test(msg) ? 403 : /tidak ditemukan/i.test(msg) ? 404 : /unauthorized/i.test(msg) ? 401 : 400;
      return res.status(status).json({ error: msg });
    }

    return res.status(200).json({ ok: true, decision, result: data });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Terjadi kesalahan internal saat memproses draf.' });
  }
}

