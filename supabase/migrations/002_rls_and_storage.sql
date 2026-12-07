-- ============================================================================
-- ASTRA LEDGER x MY LEDGER PRO - MIGRATION 002: RLS & PRIVATE STORAGE
-- ============================================================================
-- Strict workspace + owner_id Row-Level Security with WITH CHECK enforcement.
-- Zero public access. Zero client access to plaid_secrets.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_workspace_owner(ws_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.workspaces w
        WHERE w.id = ws_id AND w.owner_id = auth.uid()
    );
$$;

-- Enable RLS across all tables
ALTER TABLE public.workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.people ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_methods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plaid_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plaid_secrets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recurring_definitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.emi_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.emi_installments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.goals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.goal_contributions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quarantine_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saved_simulations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recycle_bin ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.deletion_tombstones ENABLE ROW LEVEL SECURITY;

-- Workspaces policies
DROP POLICY IF EXISTS "workspaces_select" ON public.workspaces;
DROP POLICY IF EXISTS "workspaces_insert" ON public.workspaces;
DROP POLICY IF EXISTS "workspaces_update" ON public.workspaces;
DROP POLICY IF EXISTS "workspaces_delete" ON public.workspaces;
CREATE POLICY "workspaces_select" ON public.workspaces FOR SELECT USING (auth.uid() = owner_id);
CREATE POLICY "workspaces_insert" ON public.workspaces FOR INSERT WITH CHECK (auth.uid() = owner_id);
CREATE POLICY "workspaces_update" ON public.workspaces FOR UPDATE USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);
CREATE POLICY "workspaces_delete" ON public.workspaces FOR DELETE USING (auth.uid() = owner_id);

-- Macro loop for workspace-owned tables with full CRUD
DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'user_preferences', 'people', 'categories', 'payment_methods',
        'plaid_items', 'financial_accounts', 'recurring_definitions',
        'transactions', 'payment_allocations', 'attachments',
        'emi_schedules', 'emi_installments', 'budgets', 'goals',
        'goal_contributions', 'quarantine_items', 'saved_simulations',
        'recycle_bin', 'deletion_tombstones'
    ]
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS "%s_select" ON public.%I', tbl, tbl);
        EXECUTE format('DROP POLICY IF EXISTS "%s_insert" ON public.%I', tbl, tbl);
        EXECUTE format('DROP POLICY IF EXISTS "%s_update" ON public.%I', tbl, tbl);
        EXECUTE format('DROP POLICY IF EXISTS "%s_delete" ON public.%I', tbl, tbl);

        EXECUTE format(
            'CREATE POLICY "%s_select" ON public.%I FOR SELECT USING (auth.uid() = owner_id AND public.is_workspace_owner(workspace_id))',
            tbl, tbl
        );
        EXECUTE format(
            'CREATE POLICY "%s_insert" ON public.%I FOR INSERT WITH CHECK (auth.uid() = owner_id AND public.is_workspace_owner(workspace_id))',
            tbl, tbl
        );
        EXECUTE format(
            'CREATE POLICY "%s_update" ON public.%I FOR UPDATE USING (auth.uid() = owner_id AND public.is_workspace_owner(workspace_id)) WITH CHECK (auth.uid() = owner_id AND public.is_workspace_owner(workspace_id))',
            tbl, tbl
        );
        EXECUTE format(
            'CREATE POLICY "%s_delete" ON public.%I FOR DELETE USING (auth.uid() = owner_id AND public.is_workspace_owner(workspace_id))',
            tbl, tbl
        );
    END LOOP;
END $$;

-- Audit logs: append-only (SELECT + INSERT only)
DROP POLICY IF EXISTS "audit_logs_select" ON public.audit_logs;
DROP POLICY IF EXISTS "audit_logs_insert" ON public.audit_logs;
CREATE POLICY "audit_logs_select" ON public.audit_logs
    FOR SELECT USING (auth.uid() = owner_id AND public.is_workspace_owner(workspace_id));
CREATE POLICY "audit_logs_insert" ON public.audit_logs
    FOR INSERT WITH CHECK (auth.uid() = owner_id AND public.is_workspace_owner(workspace_id));

-- plaid_secrets: RLS enabled with NO client policies (only service_role / server RPC)

-- Private Supabase Storage bucket for payment proofs & receipts
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'attachments',
    'attachments',
    false,
    10485760,
    ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = 10485760,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'astra_attachments_insert') THEN
        CREATE POLICY "astra_attachments_insert" ON storage.objects
        FOR INSERT TO authenticated
        WITH CHECK (
            bucket_id = 'attachments'
            AND (storage.foldername(name))[1] = auth.uid()::text
        );
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'astra_attachments_select') THEN
        CREATE POLICY "astra_attachments_select" ON storage.objects
        FOR SELECT TO authenticated
        USING (
            bucket_id = 'attachments'
            AND (storage.foldername(name))[1] = auth.uid()::text
        );
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'astra_attachments_delete') THEN
        CREATE POLICY "astra_attachments_delete" ON storage.objects
        FOR DELETE TO authenticated
        USING (
            bucket_id = 'attachments'
            AND (storage.foldername(name))[1] = auth.uid()::text
        );
    END IF;
END $$;
