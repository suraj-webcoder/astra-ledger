export type TransactionType =
  | "income"
  | "expense"
  | "given"
  | "borrowed"
  | "received"
  | "repaid"
  | "transfer";

export type LendingTransactionType = "given" | "borrowed" | "received" | "repaid";

export type TransactionStatus =
  | "pending"
  | "partial"
  | "settled"
  | "overdue"
  | "unallocated";

export type TransactionSource =
  | "manual"
  | "plaid"
  | "import"
  | "recurring"
  | "quarantine"
  | "receipt"
  | "quick-add"
  | "sample";

export type PriorityLevel = "normal" | "high" | "urgent";

export type RecurringInterval =
  | "daily"
  | "weekly"
  | "monthly"
  | "quarterly"
  | "yearly";

export type InterestMethod = "interest_free" | "simple" | "reducing";

export interface Workspace {
  id: string;
  ownerId?: string;
  name: string;
  defaultCurrency: string;
  openingCashMinor: number;
  timezone: string;
  defaultCountryCode: string;
  isDemo: boolean;
  cloudLinked: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface Attachment {
  id: string;
  workspaceId?: string;
  userId?: string;
  txId?: string;
  name: string;
  size: number;
  type: string;
  dataUrl: string;
  storagePath?: string;
  storageUrl?: string;
  deleted?: boolean;
  createdAt: string;
  syncedAt?: string;
}

export interface Person {
  id: string;
  workspaceId?: string;
  userId: string;
  name: string;
  phone?: string;
  email?: string;
  company?: string;
  address?: string;
  birthday?: string;
  notes?: string;
  tags: string[];
  favorite: boolean;
  archived: boolean;
  deleted: boolean;
  deletedAt?: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  syncedAt?: string;
}

export interface CanonicalTransaction {
  id: string;
  workspaceId?: string;
  userId: string;
  personId?: string;
  accountId?: string;
  type: TransactionType;
  /** Major currency amount (e.g. 100.50). Always positive; direction is determined by `type`. */
  amount: number;
  /** Integer minor units (e.g. 10050 paise for INR). */
  amountMinor: number;
  currency: string;
  /** YYYY-MM-DD */
  date: string;
  /** YYYY-MM-DD */
  dueDate?: string;
  name: string;
  merchantName?: string;
  category: string;
  detailedCategory?: string;
  paymentMethod: string;
  notes?: string;
  tags: string[];
  refNumber?: string;
  priority: PriorityLevel;
  status: TransactionStatus;
  source: TransactionSource;
  recurring: boolean;
  recurringInterval?: RecurringInterval;
  recurringDefinitionId?: string;
  occurrenceId?: string;
  isInterest?: boolean;
  interestKind?: "interest_income" | "interest_expense";
  plaidTransactionId?: string;
  pending?: boolean;
  attachments?: Attachment[];
  deleted: boolean;
  deletedAt?: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  syncedAt?: string;
}

/** Backwards-compatible alias for lending components */
export type Transaction = CanonicalTransaction;

export interface PaymentAllocation {
  id: string;
  workspaceId?: string;
  userId: string;
  paymentTxId: string;
  loanTxId: string;
  amount: number;
  amountMinor: number;
  currency: string;
  isManual: boolean;
  allocatedAt: string;
  deleted?: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
  syncedAt?: string;
}

export interface EMISchedule {
  id: string;
  workspaceId?: string;
  userId: string;
  personId: string;
  loanTxId: string;
  principalAmount: number;
  principalMinor: number;
  currency: string;
  interestRate: number;
  interestMethod: InterestMethod;
  totalInstallments: number;
  paidInstallments: number;
  startDate: string;
  installmentAmount: number;
  installmentMinor: number;
  status: "active" | "completed" | "defaulted" | "settled_early";
  deleted?: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
  syncedAt?: string;
}

export interface EMIInstallment {
  id: string;
  workspaceId?: string;
  scheduleId: string;
  installmentNo: number;
  dueDate: string;
  principalComponent: number;
  interestComponent: number;
  installmentAmount: number;
  paidAmount: number;
  remainingPrincipal: number;
  status: "pending" | "partial" | "paid" | "overdue";
  paidTxId?: string;
}

export interface RecurringDefinition {
  id: string;
  workspaceId?: string;
  userId: string;
  personId?: string;
  name: string;
  txType: Exclude<TransactionType, "transfer">;
  amount: number;
  amountMinor: number;
  currency: string;
  cadence: RecurringInterval;
  nextDate: string;
  category: string;
  paymentMethod: string;
  essential: boolean;
  paused: boolean;
  autoCreate: boolean;
  notes?: string;
  deleted: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
  syncedAt?: string;
}

export interface BudgetRecord {
  id: string;
  workspaceId?: string;
  category: string;
  monthlyLimit: number;
  monthlyLimitMinor: number;
  currency: string;
  accent: string;
  deleted: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
  syncedAt?: string;
}

export interface GoalRecord {
  id: string;
  workspaceId?: string;
  name: string;
  targetAmount: number;
  targetMinor: number;
  currentAmount: number;
  currentMinor: number;
  currency: string;
  targetDate: string;
  category: string;
  deleted: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
  syncedAt?: string;
}

export interface GoalContribution {
  id: string;
  workspaceId?: string;
  goalId: string;
  amount: number;
  amountMinor: number;
  note?: string;
  contributedAt: string;
}

export interface QuarantineRecord {
  id: string;
  workspaceId?: string;
  name: string;
  amount: number;
  amountMinor: number;
  currency: string;
  category: string;
  trigger: string;
  coolingDays: number;
  expiresAt: string;
  status: "quarantined" | "saved" | "approved";
  convertedTxId?: string;
  deleted: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
  syncedAt?: string;
}

export interface SimulationNodeRecord {
  id: string;
  name: string;
  type: "income" | "expense" | "lump_sum";
  amount: number;
  startMonth: number;
  cadence: "monthly" | "one_time";
  description: string;
}

export interface SavedSimulation {
  id: string;
  workspaceId?: string;
  name: string;
  horizonMonths: 12 | 24 | 36;
  annualReturnPct: number;
  nodes: SimulationNodeRecord[];
  deleted: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface CategoryRecord {
  id: string;
  workspaceId?: string;
  name: string;
  slug: string;
  kind: "income" | "expense" | "lending" | "both";
  icon?: string;
  accent?: string;
  isDefault: boolean;
  deleted: boolean;
}

export interface PaymentMethodRecord {
  id: string;
  workspaceId?: string;
  name: string;
  isDefault: boolean;
  deleted: boolean;
}

export interface AuditLog {
  id: string;
  workspaceId?: string;
  userId: string;
  entityId: string;
  entityType:
    | "person"
    | "transaction"
    | "attachment"
    | "settings"
    | "recycle_bin"
    | "payment_allocation"
    | "backup"
    | "emi"
    | "budget"
    | "goal"
    | "quarantine"
    | "recurring";
  action:
    | "create"
    | "edit"
    | "delete"
    | "restore"
    | "archive"
    | "unarchive"
    | "reminder"
    | "attachment_add"
    | "attachment_remove"
    | "merge"
    | "import"
    | "allocate"
    | "reverse_allocate"
    | "settings_change"
    | "purge";
  details: string;
  previousValue?: string;
  newValue?: string;
  timestamp: string;
  syncedAt?: string;
}

export interface RecycleItem {
  id: string;
  workspaceId?: string;
  userId: string;
  originalId: string;
  type: "person" | "transaction";
  itemData: Person | CanonicalTransaction;
  deletedAt: string;
  expiresAt: string;
  syncedAt?: string;
}

export interface UserPreferences {
  id: string;
  workspaceId?: string;
  userId?: string;
  currency: string;
  indianNumberFormat: boolean;
  dateFormat: string;
  theme: "light" | "dark" | "system";
  reducedMotion: boolean;
  homeTab: string;
  autoSync: boolean;
  whatsappMessageTemplate: string;
  defaultPaymentMethod: string;
  defaultCountryCode: string;
  timezone: string;
  hourlyWage?: number;
  updatedAt?: string;
}

export type UserSettings = UserPreferences;

export interface CustomerCalculation {
  personId: string;
  currency: string;
  given: number;
  received: number;
  borrowed: number;
  repaid: number;
  outstandingReceivable: number;
  outstandingPayable: number;
  advanceReceived: number;
  advancePaid: number;
  netPosition: number;
  adjustedNetPosition: number;
  overdueReceivable: number;
  overduePayable: number;
  overdueCount: number;
}

export interface CalculationSummary {
  currency: string;
  given: number;
  received: number;
  borrowed: number;
  repaid: number;
  totalReceivable: number;
  totalPayable: number;
  advanceReceived: number;
  advancePaid: number;
  pendingGiven: number;
  pendingBorrowed: number;
  net: number;
  adjustedNet: number;
  overdueCount: number;
  overdueAmount: number;
  overdueReceivable: number;
  overduePayable: number;
  activeLoansCount: number;
  settledLoansCount: number;
  totalPeopleCount: number;
}

export interface CashflowSummary {
  currency: string;
  openingCash: number;
  normalIncome: number;
  normalExpense: number;
  lendingGiven: number;
  lendingReceived: number;
  lendingBorrowed: number;
  lendingRepaid: number;
  interestIncome: number;
  interestExpense: number;
  currentCashBalance: number;
}

export interface EMISummaryItem {
  personId: string;
  personName: string;
  txId: string;
  amount: number;
  dueDate: string;
  category: string;
  isOverdue: boolean;
}

export interface PaymentMethodBreakdown {
  method: string;
  count: number;
  totalOutflow: number;
  totalInflow: number;
  totalGiven: number;
  totalReceived: number;
}

export type SyncStatusType =
  | "local_only"
  | "online"
  | "offline"
  | "syncing"
  | "synced"
  | "pending"
  | "failed"
  | "conflict";

export interface SyncQueueItem {
  id: string;
  workspaceId: string;
  userId: string;
  table:
    | "people"
    | "transactions"
    | "paymentAllocations"
    | "attachments"
    | "recycleBin"
    | "emiSchedules"
    | "recurringDefinitions"
    | "budgets"
    | "goals"
    | "quarantineItems"
    | "preferences";
  action: "upsert" | "delete";
  recordId: string;
  payload: unknown;
  baseVersion?: number;
  retryCount: number;
  nextRetryAt?: string;
  lastAttemptAt?: string;
  error?: string;
  status: "pending" | "processing" | "failed" | "completed";
  createdAt: string;
}

export interface SyncConflict {
  id: string;
  table: "people" | "transactions";
  recordId: string;
  localRecord: Record<string, unknown>;
  remoteRecord: Record<string, unknown>;
  localUpdatedAt: string;
  remoteUpdatedAt: string;
  localVersion: number;
  remoteVersion: number;
}

export interface DeletionTombstone {
  id: string;
  workspaceId: string;
  userId: string;
  table: string;
  recordId: string;
  deletedAt: string;
  syncedAt?: string;
}

export interface SyncCursor {
  id: string;
  workspaceId: string;
  lastRevision: number;
  lastSyncedAt: string;
}

export interface SyncState {
  status: SyncStatusType;
  lastSyncedAt: string | null;
  pendingCount: number;
  failedCount: number;
  conflictCount: number;
  error: string | null;
  cloudEnabled: boolean;
  authMode: "local" | "anonymous" | "linked";
  ownerId: string | null;
  ownerEmail: string | null;
}

export interface AstraBackupData {
  formatVersion: "3.0.0";
  appVersion: string;
  exportedAt: string;
  workspace: {
    id: string;
    name: string;
    defaultCurrency: string;
    openingCash: number;
    timezone: string;
    defaultCountryCode: string;
  };
  recordCounts: {
    people: number;
    transactions: number;
    paymentAllocations: number;
    attachments: number;
    emiSchedules: number;
    recurringDefinitions: number;
    budgets: number;
    goals: number;
    quarantineItems: number;
    auditLogs: number;
    recycleBin: number;
  };
  people: Person[];
  transactions: CanonicalTransaction[];
  paymentAllocations: PaymentAllocation[];
  attachments: Attachment[];
  emiSchedules: EMISchedule[];
  recurringDefinitions: RecurringDefinition[];
  budgets: BudgetRecord[];
  goals: GoalRecord[];
  goalContributions: GoalContribution[];
  quarantineItems: QuarantineRecord[];
  savedSimulations: SavedSimulation[];
  categories: CategoryRecord[];
  paymentMethods: PaymentMethodRecord[];
  auditLogs: AuditLog[];
  recycleBin: RecycleItem[];
  tombstones: DeletionTombstone[];
  preferences: UserPreferences | null;
}

export interface LegacyBackupData {
  version?: string;
  exportedAt?: string;
  appVersion?: string;
  userId?: string;
  recordCounts?: Record<string, number>;
  people?: Array<Record<string, unknown>>;
  transactions?: Array<Record<string, unknown>>;
  paymentAllocations?: Array<Record<string, unknown>>;
  attachments?: Array<Record<string, unknown>>;
  auditLogs?: Array<Record<string, unknown>>;
  recycleBin?: Array<Record<string, unknown>>;
  settings?: Record<string, unknown> | null;
}
