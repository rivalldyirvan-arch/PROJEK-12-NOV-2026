-- ============================================================================
-- AI AGENT TAHAP 2 — TABEL & RPC ATOMIK `ai_agent_drafts` (draft_purchase_request)
--
-- Prinsip keamanan:
-- 1. Hanya 1 aksi tulis: `draft_purchase_request` (status PR hasil = 'Draft', tidak pernah auto-approve).
-- 2. Draf punya masa berlaku (TTL default 15 menit, maks 60 menit).
-- 3. Draf hanya bisa dikonfirmasi/dibatalkan oleh PEMBUATNYA (`created_by = auth.uid()`).
-- 4. Status draf HANYA diubah lewat RPC SECURITY DEFINER (tanpa policy INSERT/UPDATE/DELETE langsung).
-- 5. Klaim draf + validasi ulang permission & periode + INSERT purchase_requests berada dalam 1 transaksi (FOR UPDATE).
-- 6. Audit log wajib tanpa PII.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.ai_agent_drafts (
    id TEXT PRIMARY KEY,
    action_type VARCHAR(60) NOT NULL CHECK (action_type IN ('draft_purchase_request')),
    payload JSONB NOT NULL,
    summary TEXT NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'cancelled', 'expired')),
    created_by UUID NOT NULL,
    created_by_name VARCHAR(150) NOT NULL DEFAULT '',
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    executed_at TIMESTAMP WITH TIME ZONE,
    executed_ref VARCHAR(100),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_agent_drafts_creator_status
    ON public.ai_agent_drafts (created_by, status, expires_at);

ALTER TABLE public.ai_agent_drafts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_ai_drafts_select ON public.ai_agent_drafts;
CREATE POLICY rls_ai_drafts_select ON public.ai_agent_drafts
    FOR SELECT TO authenticated
    USING (created_by = auth.uid());

-- Tidak ada policy INSERT/UPDATE/DELETE langsung untuk authenticated/anon.
REVOKE INSERT, UPDATE, DELETE ON public.ai_agent_drafts FROM anon, authenticated;
GRANT SELECT ON public.ai_agent_drafts TO authenticated;

-- 1. RPC buat draf (HANYA pending, belum menyentuh tabel transaksi)
CREATE OR REPLACE FUNCTION public.create_ai_agent_draft(
    p_action_type TEXT,
    p_payload JSONB,
    p_summary TEXT,
    p_ttl_minutes INT DEFAULT 15
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_actor TEXT;
    v_id TEXT;
    v_ttl INT;
    v_expires_at TIMESTAMP WITH TIME ZONE;
    v_vendor TEXT;
    v_title TEXT;
    v_subtotal NUMERIC(18, 2);
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: token autentikasi tidak valid.';
    END IF;

    IF p_action_type <> 'draft_purchase_request' THEN
        RAISE EXCEPTION 'Aksi draf tidak didukung pada Tahap 2: %', p_action_type;
    END IF;

    IF NOT public.has_permission('create_purchase') THEN
        RAISE EXCEPTION 'Forbidden: role Anda tidak memiliki izin create_purchase untuk membuat Draft PR.';
    END IF;

    v_vendor := COALESCE(NULLIF(TRIM(p_payload->>'vendorName'), ''), NULLIF(TRIM(p_payload->>'vendor_name'), ''));
    v_title := COALESCE(NULLIF(TRIM(p_payload->>'title'), ''), '');
    v_subtotal := COALESCE((p_payload->>'subtotal')::NUMERIC, 0);

    IF v_vendor IS NULL OR v_title = '' OR v_subtotal <= 0 THEN
        RAISE EXCEPTION 'Payload Draft PR tidak lengkap: vendor, judul, dan nominal (> 0) wajib diisi.';
    END IF;

    v_ttl := LEAST(GREATEST(COALESCE(p_ttl_minutes, 15), 1), 60);
    v_expires_at := NOW() + make_interval(mins => v_ttl);
    v_id := 'aid-' || extract(epoch from now())::bigint::text || '-' || floor(random() * 100000)::int;
    v_actor := public.get_actor_display_name();

    INSERT INTO public.ai_agent_drafts (
        id, action_type, payload, summary, status, created_by, created_by_name, expires_at
    ) VALUES (
        v_id,
        p_action_type,
        p_payload,
        LEFT(COALESCE(p_summary, 'Draft Pengajuan Pembelian'), 500),
        'pending',
        v_uid,
        v_actor,
        v_expires_at
    );

    INSERT INTO public.audit_logs (
        id, user_id, user_name, action, entity_type, entity_id, reference_no, before_data, after_data, reason
    ) VALUES (
        'aud-' || extract(epoch from now())::bigint::text || '-' || floor(random() * 100000)::int,
        v_uid::text,
        v_actor,
        'AI_AGENT_DRAFT_CREATED',
        'ai_agent_drafts',
        v_id,
        p_action_type,
        NULL,
        jsonb_build_object(
            'action_type', p_action_type,
            'status', 'pending',
            'expires_at', v_expires_at,
            'subtotal', v_subtotal
        ),
        'Draf aksi AI Agent dibuat (menunggu konfirmasi pembuat)'
    );

    RETURN jsonb_build_object(
        'id', v_id,
        'actionType', p_action_type,
        'summary', LEFT(COALESCE(p_summary, 'Draft Pengajuan Pembelian'), 500),
        'status', 'pending',
        'expiresAt', v_expires_at,
        'payload', p_payload
    );
END;
$$;

-- 2. RPC konfirmasi & eksekusi draf (1 transaksi atomik, creator-only, single-use, cek TTL + ulang izin)
CREATE OR REPLACE FUNCTION public.confirm_ai_agent_draft(
    p_draft_id TEXT
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_actor TEXT;
    v_draft RECORD;
    v_pr_id TEXT;
    v_pr_no TEXT;
    v_req_date DATE;
    v_due_date DATE;
    v_vendor TEXT;
    v_title TEXT;
    v_dept TEXT;
    v_desc TEXT;
    v_subtotal NUMERIC(18, 2);
    v_discount NUMERIC(18, 2);
    v_dpp NUMERIC(18, 2);
    v_ppn_rate NUMERIC(5, 2);
    v_ppn_amount NUMERIC(18, 2);
    v_total NUMERIC(18, 2);
    v_items JSONB;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: token autentikasi tidak valid.';
    END IF;

    SELECT * INTO v_draft
    FROM public.ai_agent_drafts
    WHERE id = p_draft_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Draf tidak ditemukan: %', p_draft_id;
    END IF;

    IF v_draft.created_by <> v_uid THEN
        RAISE EXCEPTION 'Forbidden: hanya pembuat draf yang boleh mengonfirmasi aksi ini.';
    END IF;

    IF v_draft.status <> 'pending' THEN
        RAISE EXCEPTION 'Draf tidak dapat dieksekusi karena berstatus: %', v_draft.status;
    END IF;

    IF v_draft.expires_at <= NOW() THEN
        UPDATE public.ai_agent_drafts
        SET status = 'expired', updated_at = NOW()
        WHERE id = p_draft_id;
        RAISE EXCEPTION 'Draf sudah kedaluwarsa. Silakan minta AI Agent membuat draf baru.';
    END IF;

    -- Cek ulang permission saat eksekusi (bila role user sudah dicabut sejak draf dibuat)
    IF NOT public.has_permission('create_purchase') THEN
        RAISE EXCEPTION 'Forbidden: izin create_purchase Anda sudah tidak aktif.';
    END IF;

    v_req_date := COALESCE(
        NULLIF(v_draft.payload->>'requestDate', '')::DATE,
        (NOW() AT TIME ZONE 'Asia/Jakarta')::DATE
    );
    v_due_date := NULLIF(v_draft.payload->>'dueDate', '')::DATE;
    v_vendor := COALESCE(NULLIF(TRIM(v_draft.payload->>'vendorName'), ''), 'Vendor Umum');
    v_title := COALESCE(NULLIF(TRIM(v_draft.payload->>'title'), ''), 'Pengajuan Pembelian');
    v_dept := COALESCE(NULLIF(TRIM(v_draft.payload->>'department'), ''), 'Operasional');
    v_desc := COALESCE(v_draft.payload->>'description', '');
    v_subtotal := GREATEST(0, COALESCE((v_draft.payload->>'subtotal')::NUMERIC, 0));
    v_discount := GREATEST(0, COALESCE((v_draft.payload->>'discount')::NUMERIC, 0));
    v_dpp := GREATEST(0, v_subtotal - v_discount);
    v_ppn_rate := LEAST(100, GREATEST(0, COALESCE((v_draft.payload->>'ppnRate')::NUMERIC, 0)));
    v_ppn_amount := ROUND(v_dpp * (v_ppn_rate / 100.0), 2);
    v_total := v_dpp + v_ppn_amount;
    v_items := COALESCE(v_draft.payload->'items', '[]'::JSONB);

    -- Cek kunci periode akuntansi saat eksekusi
    PERFORM public.assert_period_open(v_req_date);
    PERFORM set_config('app.rpc_context', 'erp_rpc', true);
    v_actor := public.get_actor_display_name();

    -- Klaim draf secara atomik (single-use)
    v_pr_id := 'pr-ai-' || extract(epoch from now())::bigint::text || '-' || floor(random() * 10000)::int;
    v_pr_no := 'PR-AI-' || to_char(v_req_date, 'YYYYMM') || '-' || lpad((floor(random() * 90000) + 10000)::int::text, 5, '0');

    INSERT INTO public.purchase_requests (
        id, request_number, request_date, due_date, requester_name, department,
        vendor_name, title, description, subtotal, discount, dpp,
        ppn_rate, ppn_amount, total_payable, grand_total, status, items
    ) VALUES (
        v_pr_id, v_pr_no, v_req_date, v_due_date, v_actor, v_dept,
        v_vendor, v_title, v_desc, v_subtotal, v_discount, v_dpp,
        v_ppn_rate, v_ppn_amount, v_total, v_total, 'Draft', v_items
    );

    UPDATE public.ai_agent_drafts
    SET status = 'confirmed',
        executed_at = NOW(),
        executed_ref = v_pr_no,
        updated_at = NOW()
    WHERE id = p_draft_id;

    INSERT INTO public.audit_logs (
        id, user_id, user_name, action, entity_type, entity_id, reference_no, before_data, after_data, reason
    ) VALUES (
        'aud-' || extract(epoch from now())::bigint::text || '-' || floor(random() * 100000)::int,
        v_uid::text,
        v_actor,
        'AI_AGENT_DRAFT_CONFIRMED',
        'ai_agent_drafts',
        p_draft_id,
        v_pr_no,
        jsonb_build_object('status', 'pending'),
        jsonb_build_object('status', 'confirmed', 'pr_id', v_pr_id, 'pr_number', v_pr_no, 'pr_status', 'Draft', 'total', v_total),
        'Konfirmasi draf AI Agent -> Draft PR dibuat (belum disetujui/diposting)'
    );

    RETURN jsonb_build_object(
        'ok', true,
        'draftId', p_draft_id,
        'status', 'confirmed',
        'purchaseRequestId', v_pr_id,
        'requestNumber', v_pr_no,
        'prStatus', 'Draft',
        'totalPayable', v_total
    );
END;
$$;

-- 3. RPC batalkan draf (creator-only)
CREATE OR REPLACE FUNCTION public.cancel_ai_agent_draft(
    p_draft_id TEXT
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_actor TEXT;
    v_draft RECORD;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: token autentikasi tidak valid.';
    END IF;

    SELECT * INTO v_draft
    FROM public.ai_agent_drafts
    WHERE id = p_draft_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Draf tidak ditemukan: %', p_draft_id;
    END IF;

    IF v_draft.created_by <> v_uid THEN
        RAISE EXCEPTION 'Forbidden: hanya pembuat draf yang boleh membatalkan aksi ini.';
    END IF;

    IF v_draft.status <> 'pending' THEN
        RAISE EXCEPTION 'Draf tidak dapat dibatalkan karena berstatus: %', v_draft.status;
    END IF;

    v_actor := public.get_actor_display_name();

    UPDATE public.ai_agent_drafts
    SET status = 'cancelled', updated_at = NOW()
    WHERE id = p_draft_id;

    INSERT INTO public.audit_logs (
        id, user_id, user_name, action, entity_type, entity_id, reference_no, before_data, after_data, reason
    ) VALUES (
        'aud-' || extract(epoch from now())::bigint::text || '-' || floor(random() * 100000)::int,
        v_uid::text,
        v_actor,
        'AI_AGENT_DRAFT_CANCELLED',
        'ai_agent_drafts',
        p_draft_id,
        v_draft.action_type,
        jsonb_build_object('status', 'pending'),
        jsonb_build_object('status', 'cancelled'),
        'Draf aksi AI Agent dibatalkan oleh pembuat'
    );

    RETURN jsonb_build_object('ok', true, 'draftId', p_draft_id, 'status', 'cancelled');
END;
$$;

REVOKE ALL ON FUNCTION public.create_ai_agent_draft(TEXT, JSONB, TEXT, INT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.confirm_ai_agent_draft(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cancel_ai_agent_draft(TEXT) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.create_ai_agent_draft(TEXT, JSONB, TEXT, INT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_ai_agent_draft(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_ai_agent_draft(TEXT) TO authenticated;

