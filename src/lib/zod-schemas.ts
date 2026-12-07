import { z } from "zod";

export const personInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Name is required")
    .max(120, "Name cannot exceed 120 characters"),
  phone: z.string().trim().max(30, "Phone number is too long").optional().or(z.literal("")),
  email: z
    .string()
    .trim()
    .email("Invalid email address format")
    .max(120, "Email is too long")
    .optional()
    .or(z.literal("")),
  company: z.string().trim().max(120, "Company name is too long").optional().or(z.literal("")),
  address: z.string().trim().max(250, "Address is too long").optional().or(z.literal("")),
  birthday: z.string().trim().optional().or(z.literal("")),
  notes: z.string().trim().max(2000, "Notes cannot exceed 2000 characters").optional().or(z.literal("")),
  tags: z.array(z.string().trim().max(40)).default([]),
  favorite: z.boolean().default(false),
  archived: z.boolean().default(false),
});

export type PersonInput = z.infer<typeof personInputSchema>;

const dateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const transactionInputSchema = z
  .object({
    type: z.enum(["income", "expense", "given", "borrowed", "received", "repaid", "transfer"]),
    amount: z.coerce
      .number({ message: "Amount must be a valid number" })
      .positive("Amount must be greater than 0")
      .refine((val) => Number.isFinite(val), "Amount must be a finite number")
      .refine((val) => val <= 9999999999.99, "Amount exceeds maximum limit"),
    currency: z.string().trim().min(3).max(5).default("INR"),
    personId: z.string().trim().optional().or(z.literal("")),
    date: z.string().regex(dateRegex, "Date must be YYYY-MM-DD"),
    dueDate: z.string().regex(dateRegex, "Due date must be YYYY-MM-DD").optional().or(z.literal("")),
    name: z.string().trim().max(200, "Description is too long").optional().or(z.literal("")),
    merchantName: z.string().trim().max(120).optional().or(z.literal("")),
    category: z.string().trim().min(1, "Category is required").max(80),
    paymentMethod: z.string().trim().min(1).max(60).default("Cash"),
    notes: z.string().trim().max(2000, "Notes cannot exceed 2000 characters").optional().or(z.literal("")),
    tags: z.array(z.string().trim().max(40)).default([]),
    refNumber: z.string().trim().max(100, "Reference number is too long").optional().or(z.literal("")),
    priority: z.enum(["normal", "high", "urgent"]).default("normal"),
    recurring: z.boolean().default(false),
    recurringInterval: z
      .enum(["daily", "weekly", "monthly", "quarterly", "yearly"])
      .optional(),
    isInterest: z.boolean().default(false),
    interestKind: z.enum(["interest_income", "interest_expense"]).optional(),
  })
  .superRefine((data, ctx) => {
    const lendingTypes = new Set(["given", "borrowed", "received", "repaid"]);
    if (lendingTypes.has(data.type) && (!data.personId || data.personId.trim() === "")) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["personId"],
        message: "Please select a person for lending/borrowing transactions",
      });
    }
    if (!lendingTypes.has(data.type) && (!data.name || data.name.trim() === "")) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["name"],
        message: "Description is required for income/expense transactions",
      });
    }
    if (data.recurring && !data.recurringInterval) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["recurringInterval"],
        message: "Select a recurrence interval",
      });
    }
  });

export type TransactionInput = z.infer<typeof transactionInputSchema>;

export const paymentAllocationInputSchema = z.object({
  paymentTxId: z.string().min(1, "Payment transaction ID is required"),
  loanTxId: z.string().min(1, "Loan transaction ID is required"),
  amount: z.coerce
    .number({ message: "Allocation amount must be a valid number" })
    .positive("Allocated amount must be greater than 0")
    .refine((val) => Number.isFinite(val), "Amount must be finite"),
});

export const emiScheduleInputSchema = z.object({
  personId: z.string().min(1, "Person is required"),
  loanTxId: z.string().min(1, "Loan transaction is required"),
  principalAmount: z.coerce.number().positive("Principal must be positive"),
  interestRate: z.coerce.number().min(0, "Rate cannot be negative").max(200, "Rate too high"),
  interestMethod: z.enum(["interest_free", "simple", "reducing"]).default("interest_free"),
  totalInstallments: z.coerce.number().int().min(1).max(600),
  startDate: z.string().regex(dateRegex, "Start date must be YYYY-MM-DD"),
});

export const budgetInputSchema = z.object({
  category: z.string().trim().min(1).max(80),
  monthlyLimit: z.coerce.number().positive("Budget limit must be positive"),
  accent: z.string().trim().default("mint"),
});

export const goalInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  targetAmount: z.coerce.number().positive("Target amount must be positive"),
  currentAmount: z.coerce.number().min(0, "Current amount cannot be negative").default(0),
  targetDate: z.string().regex(dateRegex, "Target date must be YYYY-MM-DD"),
  category: z.string().trim().min(1).max(80),
});

export const quarantineInputSchema = z.object({
  name: z.string().trim().min(1).max(160),
  amount: z.coerce.number().positive("Price must be positive"),
  category: z.string().trim().min(1).max(80),
  trigger: z.string().trim().max(300).default("Spur-of-the-moment desire"),
  coolingDays: z.coerce.number().int().min(1).max(90).default(3),
});

export const attachmentValidationSchema = z.object({
  name: z.string().min(1).max(200),
  size: z.number().int().positive().max(10 * 1024 * 1024, "Attachment exceeds 10 MB limit"),
  type: z.enum(["image/jpeg", "image/png", "image/webp", "application/pdf"]),
});
