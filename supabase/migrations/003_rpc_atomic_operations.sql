-- ============================================================================
-- ASTRA LEDGER x MY LEDGER PRO - MIGRATION 003: ATOMIC RPC FUNCTIONS
-- ============================================================================

-- 1. Atomic Contact Merge
CREATE OR REPLACE FUNCTION public.merge_people(
    p_workspace_id UUID,
    p_primary_person_id UUID,
    p_secondary_person_ids UUID[]
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
    v_owner_id UUID := auth.uid();
    v_reassigned_tx INTEGER := 0;
    v_reassigned_emi INTEGER := 0;
BEGIN
    IF NOT public.is_workspace_owner(p_workspace_id) THEN
        RAISE EXCEPTION 'Unauthorized workspace access';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.people
        WHERE id = p_primary_person_id AND workspace_id = p_workspace_id AND owner_id = v_owner_id AND deleted = FALSE
    ) THEN
        RAISE EXCEPTION 'Primary contact not found or inactive';
    END IF;

    UPDATE public.transactions
    SET person_id = p_primary_person_id
    WHERE workspace_id = p_workspace_id
      AND owner_id = v_owner_id
      AND person_id = ANY(p_secondary_person_ids);
    GET DIAGNOSTICS v_reassigned_tx = ROW_COUNT;

    UPDATE public.emi_schedules
    SET person_id = p_primary_person_id
    WHERE workspace_id = p_workspace_id
      AND owner_id = v_owner_id
      AND person_id = ANY(p_secondary_person_ids);
    GET DIAGNOSTICS v_reassigned_emi = ROW_COUNT;

    UPDATE public.people
    SET deleted = TRUE,
        deleted_at = NOW(),
        notes = trim(coalesce(notes, '') || ' [Merged into ' || p_primary_person_id::text || ']')
    WHERE workspace_id = p_workspace_id
      AND owner_id = v_owner_id
      AND id = ANY(p_secondary_person_ids)
      AND id <> p_primary_person_id;

    INSERT INTO public.audit_logs (workspace_id, owner_id, entity_id, entity_type, action, details, previous_value, new_value)
    VALUES (
        p_workspace_id,
        v_owner_id,
        p_primary_person_id::text,
        'person',
        'merge',
        format('Merged %s contact(s); reassigned %s transactions and %s EMI schedules', array_length(p_secondary_person_ids, 1), v_reassigned_tx, v_reassigned_emi),
        to_jsonb(p_secondary_person_ids),
        to_jsonb(p_primary_person_id)
    );

    RETURN jsonb_build_object(
        'reassigned_transactions', v_reassigned_tx,
        'reassigned_emi', v_reassigned_emi
    );
END;
$$;

-- 2. Atomic Payment Allocation with Over-Allocation Guard
CREATE OR REPLACE FUNCTION public.allocate_payment(
    p_workspace_id UUID,
    p_payment_tx_id UUID,
    p_loan_tx_id UUID,
    p_amount_minor BIGINT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
    v_owner_id UUID := auth.uid();
    v_payment RECORD;
    v_loan RECORD;
    v_used_payment BIGINT;
    v_used_loan BIGINT;
    v_alloc_id UUID;
BEGIN
    IF NOT public.is_workspace_owner(p_workspace_id) THEN
        RAISE EXCEPTION 'Unauthorized workspace access';
    END IF;

    IF p_amount_minor <= 0 THEN
        RAISE EXCEPTION 'Allocation amount must be positive';
    END IF;

    SELECT * INTO v_payment FROM public.transactions
    WHERE id = p_payment_tx_id AND workspace_id = p_workspace_id AND owner_id = v_owner_id AND deleted = FALSE
    FOR UPDATE;

    SELECT * INTO v_loan FROM public.transactions
    WHERE id = p_loan_tx_id AND workspace_id = p_workspace_id AND owner_id = v_owner_id AND deleted = FALSE
    FOR UPDATE;

    IF v_payment IS NULL OR v_loan IS NULL THEN
        RAISE EXCEPTION 'Payment or loan transaction not found';
    END IF;

    IF v_payment.person_id IS DISTINCT FROM v_loan.person_id THEN
        RAISE EXCEPTION 'Allocation must link transactions for the same person';
    END IF;

    IF v_payment.currency <> v_loan.currency THEN
        RAISE EXCEPTION 'Allocation currency mismatch';
    END IF;

    IF NOT (
        (v_loan.tx_type = 'given' AND v_payment.tx_type = 'received')
        OR (v_loan.tx_type = 'borrowed' AND v_payment.tx_type = 'repaid')
    ) THEN
        RAISE EXCEPTION 'Incompatible lending direction for allocation';
    END IF;

    SELECT COALESCE(SUM(amount_minor), 0) INTO v_used_payment
    FROM public.payment_allocations
    WHERE payment_tx_id = p_payment_tx_id AND workspace_id = p_workspace_id AND deleted = FALSE;

    SELECT COALESCE(SUM(amount_minor), 0) INTO v_used_loan
    FROM public.payment_allocations
    WHERE loan_tx_id = p_loan_tx_id AND workspace_id = p_workspace_id AND deleted = FALSE;

    IF v_used_payment + p_amount_minor > v_payment.amount_minor THEN
        RAISE EXCEPTION 'Allocation exceeds available payment balance';
    END IF;

    IF v_used_loan + p_amount_minor > v_loan.amount_minor THEN
        RAISE EXCEPTION 'Allocation exceeds remaining loan balance';
    END IF;

    INSERT INTO public.payment_allocations (
        workspace_id, owner_id, payment_tx_id, loan_tx_id, amount_minor, currency, is_manual
    )
    VALUES (
        p_workspace_id, v_owner_id, p_payment_tx_id, p_loan_tx_id, p_amount_minor, v_loan.currency, TRUE
    )
    RETURNING id INTO v_alloc_id;

    INSERT INTO public.audit_logs (workspace_id, owner_id, entity_id, entity_type, action, details)
    VALUES (
        p_workspace_id, v_owner_id, v_alloc_id::text, 'payment_allocation', 'allocate',
        format('Allocated %s minor units from payment %s to loan %s', p_amount_minor, p_payment_tx_id, p_loan_tx_id)
    );

    RETURN v_alloc_id;
END;
$$;

-- 3. Atomic Allocation Reversal
CREATE OR REPLACE FUNCTION public.reverse_allocation(
    p_workspace_id UUID,
    p_allocation_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
    v_owner_id UUID := auth.uid();
BEGIN
    IF NOT public.is_workspace_owner(p_workspace_id) THEN
        RAISE EXCEPTION 'Unauthorized workspace access';
    END IF;

    UPDATE public.payment_allocations
    SET deleted = TRUE
    WHERE id = p_allocation_id AND workspace_id = p_workspace_id AND owner_id = v_owner_id AND deleted = FALSE;

    IF NOT FOUND THEN
        RETURN FALSE;
    END IF;

    INSERT INTO public.audit_logs (workspace_id, owner_id, entity_id, entity_type, action, details)
    VALUES (
        p_workspace_id, v_owner_id, p_allocation_id::text, 'payment_allocation', 'allocate',
        'Reversed payment allocation'
    );

    RETURN TRUE;
END;
$$;

-- 4. Atomic Recycle Bin Restore
CREATE OR REPLACE FUNCTION public.restore_recycle_item(
    p_workspace_id UUID,
    p_recycle_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
    v_owner_id UUID := auth.uid();
    v_item RECORD;
BEGIN
    IF NOT public.is_workspace_owner(p_workspace_id) THEN
        RAISE EXCEPTION 'Unauthorized workspace access';
    END IF;

    SELECT * INTO v_item FROM public.recycle_bin
    WHERE id = p_recycle_id AND workspace_id = p_workspace_id AND owner_id = v_owner_id;

    IF v_item IS NULL THEN
        RETURN FALSE;
    END IF;

    IF v_item.entity_type = 'person' THEN
        UPDATE public.people SET deleted = FALSE, deleted_at = NULL
        WHERE id = v_item.original_id AND workspace_id = p_workspace_id AND owner_id = v_owner_id;
    ELSE
        UPDATE public.transactions SET deleted = FALSE, deleted_at = NULL
        WHERE id = v_item.original_id AND workspace_id = p_workspace_id AND owner_id = v_owner_id;
    END IF;

    DELETE FROM public.recycle_bin WHERE id = p_recycle_id;

    INSERT INTO public.audit_logs (workspace_id, owner_id, entity_id, entity_type, action, details)
    VALUES (
        p_workspace_id, v_owner_id, v_item.original_id::text, v_item.entity_type, 'restore',
        format('Restored %s from recycle bin', v_item.entity_type)
    );

    RETURN TRUE;
END;
$$;

-- 5. Permanent Purge with Indelible Tombstone
CREATE OR REPLACE FUNCTION public.purge_record_with_tombstone(
    p_workspace_id UUID,
    p_table_name TEXT,
    p_record_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
    v_owner_id UUID := auth.uid();
BEGIN
    IF NOT public.is_workspace_owner(p_workspace_id) THEN
        RAISE EXCEPTION 'Unauthorized workspace access';
    END IF;

    IF p_table_name = 'people' THEN
        DELETE FROM public.people WHERE id = p_record_id AND workspace_id = p_workspace_id AND owner_id = v_owner_id;
    ELSIF p_table_name = 'transactions' THEN
        DELETE FROM public.transactions WHERE id = p_record_id AND workspace_id = p_workspace_id AND owner_id = v_owner_id;
    ELSE
        RAISE EXCEPTION 'Unsupported table for tombstone purge: %', p_table_name;
    END IF;

    DELETE FROM public.recycle_bin WHERE original_id = p_record_id AND workspace_id = p_workspace_id AND owner_id = v_owner_id;

    INSERT INTO public.deletion_tombstones (workspace_id, owner_id, table_name, record_id)
    VALUES (p_workspace_id, v_owner_id, p_table_name, p_record_id)
    ON CONFLICT (workspace_id, table_name, record_id) DO NOTHING;

    RETURN TRUE;
END;
$$;

-- 6. Sync Conflict Check RPC
CREATE OR REPLACE FUNCTION public.check_sync_conflicts(
    p_workspace_id UUID,
    p_table_name TEXT,
    p_items JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
    v_owner_id UUID := auth.uid();
    v_conflicts JSONB := '[]'::jsonb;
    v_item JSONB;
    v_remote_ver INTEGER;
    v_remote_updated TIMESTAMPTZ;
BEGIN
    IF NOT public.is_workspace_owner(p_workspace_id) THEN
        RAISE EXCEPTION 'Unauthorized workspace access';
    END IF;

    FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
    LOOP
        IF p_table_name = 'people' THEN
            SELECT version, updated_at INTO v_remote_ver, v_remote_updated
            FROM public.people
            WHERE id = (v_item->>'id')::uuid AND workspace_id = p_workspace_id AND owner_id = v_owner_id;
        ELSIF p_table_name = 'transactions' THEN
            SELECT version, updated_at INTO v_remote_ver, v_remote_updated
            FROM public.transactions
            WHERE id = (v_item->>'id')::uuid AND workspace_id = p_workspace_id AND owner_id = v_owner_id;
        END IF;

        IF v_remote_ver IS NOT NULL AND v_remote_ver > COALESCE((v_item->>'baseVersion')::integer, 0) THEN
            v_conflicts := v_conflicts || jsonb_build_array(jsonb_build_object(
                'id', v_item->>'id',
                'remoteVersion', v_remote_ver,
                'remoteUpdatedAt', v_remote_updated
            ));
        END IF;
    END LOOP;

    RETURN v_conflicts;
END;
$$;
