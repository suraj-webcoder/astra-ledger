-- NEW EMPTY DATABASE ONLY. Existing installs must run only unapplied migrations.

-- SOURCE: 001_initial_schema.sql
-- ============================================================================
-- ASTRA LEDGER x MY LEDGER PRO - MIGRATION 001: NORMALIZED SCHEMA
-- ============================================================================
-- Primary keys: UUID
-- Monetary values: BIGINT minor units (e.g. paise/cents) + explicit currency
-- Workspace isolation: workspace_id + owner_id (auth.uid())
-- Ordering cursor: server-generated monotonic revision BIGSERIAL
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Sequence for global monotonic sync revision across workspace tables
CREATE SEQUENCE IF NOT EXISTS public.sync_revision_seq START 1;

-- ----------------------------------------------------------------------------
-- 1. WORKSPACES & OWNERSHIP
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.workspaces (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    name TEXT NOT NULL DEFAULT 'Personal Sketchbook',
    default_currency TEXT NOT NULL DEFAULT 'INR',
    opening_cash_minor BIGINT NOT NULL DEFAULT 0,
    timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    default_country_code TEXT NOT NULL DEFAULT '+91',
    is_demo BOOLEAN NOT NULL DEFAULT FALSE,
    version INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_workspaces_id_owner ON public.workspaces(id, owner_id);
CREATE INDEX IF NOT EXISTS idx_workspaces_owner ON public.workspaces(owner_id);

-- ----------------------------------------------------------------------------
-- 2. USER PREFERENCES
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_preferences (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL UNIQUE,
    owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    currency TEXT NOT NULL DEFAULT 'INR',
    indian_number_format BOOLEAN NOT NULL DEFAULT TRUE,
    date_format TEXT NOT NULL DEFAULT 'DD MMM YYYY',
    theme TEXT NOT NULL DEFAULT 'system' CHECK (theme IN ('light', 'dark', 'system')),
    reduced_motion BOOLEAN NOT NULL DEFAULT FALSE,
    home_tab TEXT NOT NULL DEFAULT 'overview',
    auto_sync BOOLEAN NOT NULL DEFAULT TRUE,
    whatsapp_message_template TEXT NOT NULL DEFAULT 'Hi {name},\n\nHope you are doing well. This is a gentle reminder regarding the outstanding balance of {amount} for ''{notes}'' due on {dueDate}.\n\nKindly send the payment at your earliest convenience. Thank you!',
    default_payment_method TEXT NOT NULL DEFAULT 'Cash',
    default_country_code TEXT NOT NULL DEFAULT '+91',
    timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    version INTEGER NOT NULL DEFAULT 1,
    revision BIGINT NOT NULL DEFAULT nextval('public.sync_revision_seq'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_preferences_workspace_owner
        FOREIGN KEY (workspace_id, owner_id)
        REFERENCES public.workspaces(id, owner_id)
        ON DELETE CASCADE
);

-- ----------------------------------------------------------------------------
-- 3. PEOPLE (COUNTERPARTIES)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.people (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL,
    owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK (char_length(trim(name)) > 0 AND char_length(name) <= 120),
    phone TEXT,
    email TEXT,
    company TEXT,
    address TEXT,
    birthday DATE,
    notes TEXT,
    tags TEXT[] NOT NULL DEFAULT '{}',
    favorite BOOLEAN NOT NULL DEFAULT FALSE,
    archived BOOLEAN NOT NULL DEFAULT FALSE,
    deleted BOOLEAN NOT NULL DEFAULT FALSE,
    deleted_at TIMESTAMPTZ,
    version INTEGER NOT NULL DEFAULT 1,
    revision BIGINT NOT NULL DEFAULT nextval('public.sync_revision_seq'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    synced_at TIMESTAMPTZ DEFAULT NOW(),
    CONSTRAINT fk_people_workspace_owner
        FOREIGN KEY (workspace_id, owner_id)
        REFERENCES public.workspaces(id, owner_id)
        ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_people_id_workspace_owner ON public.people(id, workspace_id, owner_id);
CREATE INDEX IF NOT EXISTS idx_people_ws_deleted ON public.people(workspace_id, deleted);
CREATE INDEX IF NOT EXISTS idx_people_ws_revision ON public.people(workspace_id, revision);
CREATE INDEX IF NOT EXISTS idx_people_name ON public.people(workspace_id, name);

-- ----------------------------------------------------------------------------
-- 4. CATEGORIES & PAYMENT METHODS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL,
    owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    slug TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'both' CHECK (kind IN ('income', 'expense', 'lending', 'both')),
    icon TEXT,
    accent TEXT,
    is_default BOOLEAN NOT NULL DEFAULT FALSE,
    deleted BOOLEAN NOT NULL DEFAULT FALSE,
    version INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_categories_workspace_owner
        FOREIGN KEY (workspace_id, owner_id)
        REFERENCES public.workspaces(id, owner_id)
        ON DELETE CASCADE,
    CONSTRAINT uq_categories_ws_slug UNIQUE (workspace_id, slug)
);

CREATE TABLE IF NOT EXISTS public.payment_methods (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL,
    owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    is_default BOOLEAN NOT NULL DEFAULT FALSE,
    deleted BOOLEAN NOT NULL DEFAULT FALSE,
    version INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_pm_workspace_owner
        FOREIGN KEY (workspace_id, owner_id)
        REFERENCES public.workspaces(id, owner_id)
        ON DELETE CASCADE,
    CONSTRAINT uq_pm_ws_name UNIQUE (workspace_id, name)
);

-- ----------------------------------------------------------------------------
-- 5. FINANCIAL ACCOUNTS & PLAID ITEMS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.plaid_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL,
    owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    item_id TEXT NOT NULL UNIQUE,
    institution_name TEXT,
    cursor TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_plaid_items_workspace_owner
        FOREIGN KEY (workspace_id, owner_id)
        REFERENCES public.workspaces(id, owner_id)
        ON DELETE CASCADE
);

-- Separate server-only secrets table (no client RLS SELECT policy)
CREATE TABLE IF NOT EXISTS public.plaid_secrets (
    plaid_item_id UUID PRIMARY KEY REFERENCES public.plaid_items(id) ON DELETE CASCADE,
    access_token TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.financial_accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL,
    owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    plaid_item_id UUID REFERENCES public.plaid_items(id) ON DELETE SET NULL,
    plaid_account_id TEXT UNIQUE,
    name TEXT NOT NULL,
    official_name TEXT,
    account_type TEXT NOT NULL DEFAULT 'depository',
    subtype TEXT DEFAULT 'cash',
    mask TEXT DEFAULT '0000',
    currency TEXT NOT NULL DEFAULT 'INR',
    balance_current_minor BIGINT NOT NULL DEFAULT 0,
    balance_available_minor BIGINT,
    is_opening_cash BOOLEAN NOT NULL DEFAULT FALSE,
    deleted BOOLEAN NOT NULL DEFAULT FALSE,
    version INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_accounts_workspace_owner
        FOREIGN KEY (workspace_id, owner_id)
        REFERENCES public.workspaces(id, owner_id)
        ON DELETE CASCADE
);

-- ----------------------------------------------------------------------------
-- 6. RECURRING DEFINITIONS (SUBSCRIPTIONS & RECURRING LOANS/EXPENSES)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.recurring_definitions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL,
    owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    person_id UUID,
    name TEXT NOT NULL,
    tx_type TEXT NOT NULL DEFAULT 'expense' CHECK (tx_type IN ('income', 'expense', 'given', 'borrowed', 'received', 'repaid')),
    amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
    currency TEXT NOT NULL DEFAULT 'INR',
    cadence TEXT NOT NULL CHECK (cadence IN ('daily', 'weekly', 'monthly', 'quarterly', 'yearly')),
    next_date DATE NOT NULL,
    category TEXT NOT NULL DEFAULT 'OTHER',
    payment_method TEXT NOT NULL DEFAULT 'Cash',
    essential BOOLEAN NOT NULL DEFAULT TRUE,
    paused BOOLEAN NOT NULL DEFAULT FALSE,
    auto_create BOOLEAN NOT NULL DEFAULT FALSE,
    notes TEXT,
    deleted BOOLEAN NOT NULL DEFAULT FALSE,
    version INTEGER NOT NULL DEFAULT 1,
    revision BIGINT NOT NULL DEFAULT nextval('public.sync_revision_seq'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_rec_workspace_owner
        FOREIGN KEY (workspace_id, owner_id)
        REFERENCES public.workspaces(id, owner_id)
        ON DELETE CASCADE
);

-- ----------------------------------------------------------------------------
-- 7. UNIFIED CANONICAL TRANSACTIONS TABLE
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.transactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL,
    owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    person_id UUID,
    account_id UUID REFERENCES public.financial_accounts(id) ON DELETE SET NULL,
    tx_type TEXT NOT NULL CHECK (tx_type IN ('income', 'expense', 'given', 'borrowed', 'received', 'repaid', 'transfer')),
    amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
    currency TEXT NOT NULL DEFAULT 'INR',
    tx_date DATE NOT NULL,
    due_date DATE,
    name TEXT NOT NULL DEFAULT '',
    merchant_name TEXT,
    category TEXT NOT NULL DEFAULT 'OTHER',
    detailed_category TEXT,
    payment_method TEXT NOT NULL DEFAULT 'Cash',
    notes TEXT,
    tags TEXT[] NOT NULL DEFAULT '{}',
    ref_number TEXT,
    priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal', 'high', 'urgent')),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'partial', 'settled', 'overdue', 'unallocated')),
    source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'plaid', 'import', 'recurring', 'quarantine', 'receipt')),
    recurring BOOLEAN NOT NULL DEFAULT FALSE,
    recurring_interval TEXT CHECK (recurring_interval IN ('daily', 'weekly', 'monthly', 'quarterly', 'yearly')),
    recurring_definition_id UUID REFERENCES public.recurring_definitions(id) ON DELETE SET NULL,
    occurrence_id TEXT,
    is_interest BOOLEAN NOT NULL DEFAULT FALSE,
    interest_kind TEXT CHECK (interest_kind IN ('interest_income', 'interest_expense')),
    plaid_transaction_id TEXT UNIQUE,
    pending BOOLEAN NOT NULL DEFAULT FALSE,
    deleted BOOLEAN NOT NULL DEFAULT FALSE,
    deleted_at TIMESTAMPTZ,
    version INTEGER NOT NULL DEFAULT 1,
    revision BIGINT NOT NULL DEFAULT nextval('public.sync_revision_seq'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    synced_at TIMESTAMPTZ DEFAULT NOW(),
    CONSTRAINT fk_tx_workspace_owner
        FOREIGN KEY (workspace_id, owner_id)
        REFERENCES public.workspaces(id, owner_id)
        ON DELETE CASCADE,
    CONSTRAINT fk_tx_person_workspace_owner
        FOREIGN KEY (person_id, workspace_id, owner_id)
        REFERENCES public.people(id, workspace_id, owner_id)
        ON DELETE CASCADE,
    CONSTRAINT chk_lending_requires_person
        CHECK (
            (tx_type IN ('given', 'borrowed', 'received', 'repaid') AND person_id IS NOT NULL)
            OR tx_type IN ('income', 'expense', 'transfer')
        )
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_tx_id_ws_owner ON public.transactions(id, workspace_id, owner_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_tx_unique_occurrence ON public.transactions(workspace_id, occurrence_id) WHERE occurrence_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_tx_ws_deleted_date ON public.transactions(workspace_id, deleted, tx_date DESC);
CREATE INDEX IF NOT EXISTS idx_tx_ws_person ON public.transactions(workspace_id, person_id, deleted);
CREATE INDEX IF NOT EXISTS idx_tx_ws_type ON public.transactions(workspace_id, tx_type);
CREATE INDEX IF NOT EXISTS idx_tx_ws_revision ON public.transactions(workspace_id, revision);
CREATE INDEX IF NOT EXISTS idx_tx_due_date ON public.transactions(workspace_id, due_date) WHERE due_date IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 8. PAYMENT ALLOCATIONS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payment_allocations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL,
    owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    payment_tx_id UUID NOT NULL,
    loan_tx_id UUID NOT NULL,
    amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
    currency TEXT NOT NULL DEFAULT 'INR',
    is_manual BOOLEAN NOT NULL DEFAULT TRUE,
    allocated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted BOOLEAN NOT NULL DEFAULT FALSE,
    version INTEGER NOT NULL DEFAULT 1,
    revision BIGINT NOT NULL DEFAULT nextval('public.sync_revision_seq'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    synced_at TIMESTAMPTZ DEFAULT NOW(),
    CONSTRAINT fk_alloc_payment_ws
        FOREIGN KEY (payment_tx_id, workspace_id, owner_id)
        REFERENCES public.transactions(id, workspace_id, owner_id)
        ON DELETE CASCADE,
    CONSTRAINT fk_alloc_loan_ws
        FOREIGN KEY (loan_tx_id, workspace_id, owner_id)
        REFERENCES public.transactions(id, workspace_id, owner_id)
        ON DELETE CASCADE,
    CONSTRAINT chk_alloc_distinct_tx CHECK (payment_tx_id <> loan_tx_id)
);

CREATE INDEX IF NOT EXISTS idx_alloc_ws ON public.payment_allocations(workspace_id, deleted);
CREATE INDEX IF NOT EXISTS idx_alloc_payment ON public.payment_allocations(payment_tx_id);
CREATE INDEX IF NOT EXISTS idx_alloc_loan ON public.payment_allocations(loan_tx_id);
CREATE INDEX IF NOT EXISTS idx_alloc_revision ON public.payment_allocations(workspace_id, revision);

-- ----------------------------------------------------------------------------
-- 9. ATTACHMENTS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.attachments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL,
    owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    tx_id UUID NOT NULL,
    name TEXT NOT NULL,
    size_bytes BIGINT NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 10485760),
    mime_type TEXT NOT NULL,
    storage_path TEXT NOT NULL,
    deleted BOOLEAN NOT NULL DEFAULT FALSE,
    version INTEGER NOT NULL DEFAULT 1,
    revision BIGINT NOT NULL DEFAULT nextval('public.sync_revision_seq'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_att_tx_ws
        FOREIGN KEY (tx_id, workspace_id, owner_id)
        REFERENCES public.transactions(id, workspace_id, owner_id)
        ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_attachments_ws_tx ON public.attachments(workspace_id, tx_id);

-- ----------------------------------------------------------------------------
-- 10. LOAN AGREEMENTS, EMI SCHEDULES & INSTALLMENTS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.emi_schedules (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL,
    owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    person_id UUID NOT NULL,
    loan_tx_id UUID NOT NULL,
    principal_minor BIGINT NOT NULL CHECK (principal_minor > 0),
    currency TEXT NOT NULL DEFAULT 'INR',
    interest_rate NUMERIC(6, 3) NOT NULL DEFAULT 0 CHECK (interest_rate >= 0),
    interest_method TEXT NOT NULL DEFAULT 'interest_free' CHECK (interest_method IN ('interest_free', 'simple', 'reducing')),
    total_installments INTEGER NOT NULL CHECK (total_installments > 0),
    paid_installments INTEGER NOT NULL DEFAULT 0 CHECK (paid_installments >= 0),
    start_date DATE NOT NULL,
    installment_minor BIGINT NOT NULL CHECK (installment_minor > 0),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'defaulted', 'settled_early')),
    deleted BOOLEAN NOT NULL DEFAULT FALSE,
    version INTEGER NOT NULL DEFAULT 1,
    revision BIGINT NOT NULL DEFAULT nextval('public.sync_revision_seq'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    synced_at TIMESTAMPTZ DEFAULT NOW(),
    CONSTRAINT fk_emi_person_ws
        FOREIGN KEY (person_id, workspace_id, owner_id)
        REFERENCES public.people(id, workspace_id, owner_id)
        ON DELETE CASCADE,
    CONSTRAINT fk_emi_loan_ws
        FOREIGN KEY (loan_tx_id, workspace_id, owner_id)
        REFERENCES public.transactions(id, workspace_id, owner_id)
        ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.emi_installments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL,
    owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    schedule_id UUID NOT NULL REFERENCES public.emi_schedules(id) ON DELETE CASCADE,
    installment_no INTEGER NOT NULL CHECK (installment_no > 0),
    due_date DATE NOT NULL,
    principal_minor BIGINT NOT NULL CHECK (principal_minor >= 0),
    interest_minor BIGINT NOT NULL DEFAULT 0 CHECK (interest_minor >= 0),
    installment_minor BIGINT NOT NULL CHECK (installment_minor > 0),
    paid_minor BIGINT NOT NULL DEFAULT 0 CHECK (paid_minor >= 0),
    remaining_principal_minor BIGINT NOT NULL CHECK (remaining_principal_minor >= 0),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'partial', 'paid', 'overdue')),
    paid_tx_id UUID REFERENCES public.transactions(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_emi_inst_no UNIQUE (schedule_id, installment_no)
);

-- ----------------------------------------------------------------------------
-- 11. BUDGETS, GOALS, GOAL CONTRIBUTIONS, QUARANTINE, SIMULATIONS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.budgets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL,
    owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    category TEXT NOT NULL,
    monthly_limit_minor BIGINT NOT NULL CHECK (monthly_limit_minor > 0),
    currency TEXT NOT NULL DEFAULT 'INR',
    accent TEXT NOT NULL DEFAULT 'mint',
    deleted BOOLEAN NOT NULL DEFAULT FALSE,
    version INTEGER NOT NULL DEFAULT 1,
    revision BIGINT NOT NULL DEFAULT nextval('public.sync_revision_seq'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_budgets_ws
        FOREIGN KEY (workspace_id, owner_id)
        REFERENCES public.workspaces(id, owner_id)
        ON DELETE CASCADE,
    CONSTRAINT uq_budgets_ws_category UNIQUE (workspace_id, category)
);

CREATE TABLE IF NOT EXISTS public.goals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL,
    owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    target_minor BIGINT NOT NULL CHECK (target_minor > 0),
    current_minor BIGINT NOT NULL DEFAULT 0 CHECK (current_minor >= 0),
    currency TEXT NOT NULL DEFAULT 'INR',
    target_date DATE NOT NULL,
    category TEXT NOT NULL DEFAULT 'SAVINGS',
    deleted BOOLEAN NOT NULL DEFAULT FALSE,
    version INTEGER NOT NULL DEFAULT 1,
    revision BIGINT NOT NULL DEFAULT nextval('public.sync_revision_seq'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_goals_ws
        FOREIGN KEY (workspace_id, owner_id)
        REFERENCES public.workspaces(id, owner_id)
        ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.goal_contributions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL,
    owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    goal_id UUID NOT NULL REFERENCES public.goals(id) ON DELETE CASCADE,
    amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
    note TEXT,
    contributed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.quarantine_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL,
    owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
    currency TEXT NOT NULL DEFAULT 'INR',
    category TEXT NOT NULL DEFAULT 'SHOPPING',
    trigger_reason TEXT,
    cooling_days INTEGER NOT NULL DEFAULT 3 CHECK (cooling_days > 0),
    expires_at TIMESTAMPTZ NOT NULL,
    status TEXT NOT NULL DEFAULT 'quarantined' CHECK (status IN ('quarantined', 'saved', 'approved')),
    converted_tx_id UUID REFERENCES public.transactions(id) ON DELETE SET NULL,
    deleted BOOLEAN NOT NULL DEFAULT FALSE,
    version INTEGER NOT NULL DEFAULT 1,
    revision BIGINT NOT NULL DEFAULT nextval('public.sync_revision_seq'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_quarantine_ws
        FOREIGN KEY (workspace_id, owner_id)
        REFERENCES public.workspaces(id, owner_id)
        ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.saved_simulations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL,
    owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    horizon_months INTEGER NOT NULL CHECK (horizon_months IN (12, 24, 36)),
    annual_return_pct NUMERIC(5, 2) NOT NULL DEFAULT 8.0,
    nodes JSONB NOT NULL DEFAULT '[]'::jsonb,
    deleted BOOLEAN NOT NULL DEFAULT FALSE,
    version INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_sim_ws
        FOREIGN KEY (workspace_id, owner_id)
        REFERENCES public.workspaces(id, owner_id)
        ON DELETE CASCADE
);

-- ----------------------------------------------------------------------------
-- 12. AUDIT LOGS (APPEND-ONLY), RECYCLE BIN & DELETION TOMBSTONES
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL,
    owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    entity_id TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    action TEXT NOT NULL,
    details TEXT NOT NULL,
    previous_value JSONB,
    new_value JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_audit_ws
        FOREIGN KEY (workspace_id, owner_id)
        REFERENCES public.workspaces(id, owner_id)
        ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_audit_ws_created ON public.audit_logs(workspace_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.recycle_bin (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL,
    owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    original_id UUID NOT NULL,
    entity_type TEXT NOT NULL CHECK (entity_type IN ('person', 'transaction')),
    item_data JSONB NOT NULL,
    deleted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '30 days'),
    revision BIGINT NOT NULL DEFAULT nextval('public.sync_revision_seq'),
    CONSTRAINT fk_recycle_ws
        FOREIGN KEY (workspace_id, owner_id)
        REFERENCES public.workspaces(id, owner_id)
        ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_recycle_ws_expires ON public.recycle_bin(workspace_id, expires_at);

CREATE TABLE IF NOT EXISTS public.deletion_tombstones (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL,
    owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    table_name TEXT NOT NULL,
    record_id UUID NOT NULL,
    deleted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    revision BIGINT NOT NULL DEFAULT nextval('public.sync_revision_seq'),
    CONSTRAINT fk_tombstones_ws
        FOREIGN KEY (workspace_id, owner_id)
        REFERENCES public.workspaces(id, owner_id)
        ON DELETE CASCADE,
    CONSTRAINT uq_tombstone_ws_table_record UNIQUE (workspace_id, table_name, record_id)
);

CREATE INDEX IF NOT EXISTS idx_tombstones_ws_revision ON public.deletion_tombstones(workspace_id, revision);

-- ----------------------------------------------------------------------------
-- 13. TRIGGERS: VERSION INCREMENT, REVISION BUMP, AUDIT IMMUTABILITY, PURGE
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.bump_version_and_revision() RETURNS trigger AS $$
BEGIN
    NEW.version = COALESCE(OLD.version, 1) + 1;
    NEW.revision = nextval('public.sync_revision_seq');
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION public.set_initial_revision() RETURNS trigger AS $$
BEGIN
    NEW.revision = nextval('public.sync_revision_seq');
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'people', 'transactions', 'payment_allocations',
        'emi_schedules', 'recurring_definitions', 'budgets',
        'goals', 'quarantine_items', 'user_preferences'
    ]
    LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS trg_init_rev_%I ON public.%I', tbl, tbl);
        EXECUTE format('CREATE TRIGGER trg_init_rev_%I BEFORE INSERT ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_initial_revision()', tbl, tbl);
        EXECUTE format('DROP TRIGGER IF EXISTS trg_bump_ver_%I ON public.%I', tbl, tbl);
        EXECUTE format('CREATE TRIGGER trg_bump_ver_%I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.bump_version_and_revision()', tbl, tbl);
    END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.prevent_audit_log_modification() RETURNS trigger AS $$
BEGIN
    RAISE EXCEPTION 'Audit logs are append-only and cannot be updated or deleted during normal operation.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_prevent_audit_log_modification ON public.audit_logs;
CREATE TRIGGER trigger_prevent_audit_log_modification
    BEFORE UPDATE OR DELETE ON public.audit_logs
    FOR EACH ROW
    EXECUTE FUNCTION public.prevent_audit_log_modification();

CREATE OR REPLACE FUNCTION public.purge_expired_recycle_items() RETURNS trigger AS $$
BEGIN
    WITH expired AS (
        DELETE FROM public.recycle_bin
        WHERE expires_at < NOW()
        RETURNING workspace_id, owner_id, entity_type, original_id
    )
    INSERT INTO public.deletion_tombstones (workspace_id, owner_id, table_name, record_id)
    SELECT
        workspace_id,
        owner_id,
        CASE WHEN entity_type = 'person' THEN 'people' ELSE 'transactions' END,
        original_id
    FROM expired
    ON CONFLICT (workspace_id, table_name, record_id) DO NOTHING;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_purge_expired_recycle_items ON public.recycle_bin;
CREATE TRIGGER trigger_purge_expired_recycle_items
    AFTER INSERT OR UPDATE ON public.recycle_bin
    FOR EACH STATEMENT
    EXECUTE FUNCTION public.purge_expired_recycle_items();


-- SOURCE: 002_rls_and_storage.sql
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


-- SOURCE: 003_rpc_atomic_operations.sql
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


-- SOURCE: 004_attachment_update_policy.sql
-- Optional update for existing Astra Ledger installations. Does not modify financial records.
-- Allows retry-safe upsert only in the signed-in user's private attachment path.
DROP POLICY IF EXISTS "astra_attachments_update" ON storage.objects;
CREATE POLICY "astra_attachments_update" ON storage.objects
FOR UPDATE TO authenticated
USING (bucket_id = 'attachments' AND (storage.foldername(name))[1] = auth.uid()::text)
WITH CHECK (bucket_id = 'attachments' AND (storage.foldername(name))[1] = auth.uid()::text);
