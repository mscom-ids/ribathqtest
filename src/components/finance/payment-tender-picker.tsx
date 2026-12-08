"use client"

import { Banknote, BookOpen, CheckCircle2, Landmark, Plus, Split, Trash2 } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { decimalMoney, type FinancePayment, type PaymentAccount, type RecordPaymentSplitInput } from "@/lib/finance-api"
import { calculateFeeReceiptBook, money } from "./finance-utils"

export function FeeReceiptBookFields({
    value,
    onChange,
    qualifies = false,
    periodLabel = "",
    includesAdFee = false,
    idPrefix = "payment",
}: {
    value: string
    onChange: (digitsOnly: string) => void
    qualifies?: boolean
    periodLabel?: string
    includesAdFee?: boolean
    idPrefix?: string
}) {
    const cleanDigits = value.replace(/\D/g, "").slice(0, 12)
    const bookNumber = calculateFeeReceiptBook(cleanDigits)

    return (
        <div
            className={`space-y-2 rounded-2xl border p-3.5 transition ${
                qualifies
                    ? "border-amber-200 bg-amber-50/60 dark:border-amber-900/50 dark:bg-amber-950/20"
                    : "border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950"
            }`}
        >
            <div className="flex flex-wrap items-center justify-between gap-2">
                <Label
                    htmlFor={`${idPrefix}-fee-receipt-no`}
                    className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-200"
                >
                    <BookOpen className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                    Fee Receipt & Book # (Monthly & Ad.Fee)
                </Label>
                {bookNumber !== null && (
                    <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900 dark:bg-amber-900/60 dark:text-amber-200">
                        {cleanDigits}/{bookNumber}
                    </span>
                )}
            </div>
            <div className="grid grid-cols-[1fr_132px] gap-2.5">
                <div>
                    <Label htmlFor={`${idPrefix}-fee-receipt-no`} className="sr-only">
                        Fee receipt number (digits only)
                    </Label>
                    <Input
                        id={`${idPrefix}-fee-receipt-no`}
                        inputMode="numeric"
                        pattern="[0-9]*"
                        value={cleanDigits}
                        onChange={event => onChange(event.target.value.replace(/\D/g, "").slice(0, 12))}
                        placeholder="Receipt # (numbers only, e.g. 6801)"
                    />
                </div>
                <div className="flex h-10 flex-col justify-center rounded-md border border-slate-200 bg-slate-50 px-3 dark:border-slate-800 dark:bg-slate-900">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        Book # (Auto)
                    </span>
                    <span className="text-sm font-black text-slate-900 dark:text-white">
                        {bookNumber !== null ? `#${bookNumber}` : "—"}
                    </span>
                </div>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {bookNumber !== null
                    ? `Saves Fee Receipt #${cleanDigits} in Receipt Book #${bookNumber} (50 receipts/book).`
                    : qualifies
                        ? `Enter numeric receipt number (covers ${periodLabel || "Monthly / Ad.Fee"}${includesAdFee ? " + Ad.Fee" : ""}) — Book # calculates automatically.`
                        : "Enter numbers only (e.g. 6801 auto-calculates Book #137; 6851 -> Book #138). Optional."}
            </p>
        </div>
    )
}

export type CollectionDestinationMode = "cash" | "account" | "split"

export type SplitTenderRow = {
    id: string
    target: string // "cash" or payment_account_id
    amount: string
    reference: string
}

export type PaymentTenderState = {
    mode: CollectionDestinationMode
    accountId: string
    splits: SplitTenderRow[]
}

function newSplitRow(target = "cash", amount = "", reference = ""): SplitTenderRow {
    return {
        id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        target,
        amount,
        reference,
    }
}

export function createDefaultTenderState(): PaymentTenderState {
    return {
        mode: "cash",
        accountId: "",
        splits: [newSplitRow("cash", ""), newSplitRow("", "")],
    }
}

export function tenderStateFromPayment(payment: FinancePayment): PaymentTenderState {
    if (payment.splits && payment.splits.length >= 2) {
        return {
            mode: "split",
            accountId: "",
            splits: payment.splits.map(sp =>
                newSplitRow(
                    sp.method === "cash" ? "cash" : (sp.payment_account_id || ""),
                    String(sp.amount),
                    sp.reference_number || "",
                ),
            ),
        }
    }
    const rawMethod = String(payment.payment_method || payment.method || "cash").toLowerCase()
    if (rawMethod === "cash" || !payment.payment_account_id) {
        return createDefaultTenderState()
    }
    return {
        mode: "account",
        accountId: payment.payment_account_id,
        splits: [newSplitRow(payment.payment_account_id, String(payment.amount)), newSplitRow("cash", "")],
    }
}

export function splitRowsSummary(splits: SplitTenderRow[], totalAmount: number) {
    const sumPaise = splits.reduce((sum, row) => {
        const val = Number(row.amount || 0)
        return sum + (Number.isFinite(val) && val > 0 ? Math.round(val * 100) : 0)
    }, 0)
    const totalPaise = Math.max(0, Math.round((Number(totalAmount) || 0) * 100))
    const diffPaise = totalPaise - sumPaise
    return {
        sum: sumPaise / 100,
        remaining: diffPaise / 100,
        exactMatch: totalPaise > 0 && diffPaise === 0,
        overSplit: diffPaise < 0,
    }
}

export function isPaymentTenderValid(
    state: PaymentTenderState,
    totalAmount: number,
    accounts: PaymentAccount[],
): boolean {
    if (state.mode === "cash") return true
    const byId = new Map(accounts.map(a => [a.id, a]))
    if (state.mode === "account") {
        return Boolean(state.accountId && byId.has(state.accountId))
    }
    const activeRows = state.splits.filter(r => (Number(r.amount) || 0) > 0)
    if (activeRows.length < 2) return false
    const allTargetsValid = activeRows.every(r => r.target === "cash" || byId.has(r.target))
    if (!allTargetsValid) return false
    const { exactMatch } = splitRowsSummary(state.splits, totalAmount)
    return exactMatch
}

export function buildPaymentTenderPayload(
    state: PaymentTenderState,
    accounts: PaymentAccount[],
): { method: string; payment_account_id?: string; splits?: RecordPaymentSplitInput[] } {
    if (state.mode === "cash") {
        return { method: "cash" }
    }
    const byId = new Map(accounts.map(a => [a.id, a]))
    if (state.mode === "account") {
        const account = byId.get(state.accountId)
        return {
            method: String(account?.account_type || "upi").toLowerCase(),
            payment_account_id: state.accountId || undefined,
        }
    }
    const splits: RecordPaymentSplitInput[] = state.splits
        .filter(r => (Number(r.amount) || 0) > 0)
        .map(r => {
            if (r.target === "cash") {
                return {
                    method: "cash",
                    amount: decimalMoney(r.amount),
                    reference_number: r.reference.trim() || undefined,
                }
            }
            const account = byId.get(r.target)
            const acctMethod = String(account?.account_type || "upi").toLowerCase()
            return {
                method: acctMethod === "bank" ? "bank" : "upi",
                payment_account_id: r.target,
                amount: decimalMoney(r.amount),
                reference_number: r.reference.trim() || undefined,
            }
        })
    return { method: "split", splits }
}

export function PaymentTenderPicker({
    value,
    onChange,
    accounts,
    totalAmount,
}: {
    value: PaymentTenderState
    onChange: (next: PaymentTenderState) => void
    accounts: PaymentAccount[]
    totalAmount: number
}) {
    const selectableAccounts = accounts.filter(a => a.is_active !== false || a.id === value.accountId || value.splits.some(s => s.target === a.id))
    const activeAccounts = accounts.filter(a => a.is_active !== false)
    const splitMetrics = splitRowsSummary(value.splits, totalAmount)

    function switchMode(nextMode: CollectionDestinationMode) {
        if (nextMode === value.mode) return
        if (nextMode === "split") {
            const existingFirstTarget = value.mode === "account" && value.accountId ? value.accountId : (activeAccounts[0]?.id || "cash")
            const existingSecondTarget = existingFirstTarget === "cash" ? (activeAccounts[0]?.id || "") : "cash"
            const rows = value.splits.length >= 2
                ? value.splits
                : [
                    newSplitRow(existingFirstTarget, totalAmount > 0 ? String(totalAmount) : ""),
                    newSplitRow(existingSecondTarget, ""),
                ]
            onChange({ ...value, mode: "split", splits: rows })
            return
        }
        if (nextMode === "account") {
            onChange({
                ...value,
                mode: "account",
                accountId: value.accountId || (activeAccounts.length === 1 ? activeAccounts[0].id : ""),
            })
            return
        }
        onChange({ ...value, mode: "cash" })
    }

    function updateRow(id: string, patch: Partial<SplitTenderRow>) {
        onChange({
            ...value,
            splits: value.splits.map(r => (r.id === id ? { ...r, ...patch } : r)),
        })
    }

    function fillRemaining(rowId: string) {
        const row = value.splits.find(r => r.id === rowId)
        const current = Number(row?.amount || 0)
        const othersSum = value.splits.reduce((s, r) => (r.id === rowId ? s : s + Math.max(0, Number(r.amount || 0))), 0)
        const rem = Math.max(0, Math.round((totalAmount - othersSum) * 100) / 100)
        updateRow(rowId, { amount: current > 0 && rem === current ? "" : (rem > 0 ? String(rem) : "") })
    }

    function addSplitRow() {
        const usedIds = new Set(value.splits.map(s => s.target))
        const unusedAccount = activeAccounts.find(a => !usedIds.has(a.id))
        const defaultTarget = unusedAccount ? unusedAccount.id : (!usedIds.has("cash") ? "cash" : "")
        onChange({
            ...value,
            splits: [...value.splits, newSplitRow(defaultTarget, "")],
        })
    }

    function removeSplitRow(rowId: string) {
        if (value.splits.length <= 2) return
        onChange({
            ...value,
            splits: value.splits.filter(r => r.id !== rowId),
        })
    }

    const accountOptionLabel = (account: PaymentAccount) => {
        const holder = account.account_name || account.account_holder || account.account_type
        return `${holder}${account.details ? ` · ${account.details}` : ""}`
    }

    return (
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900/60">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                    Collected In
                </p>
                <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-200/70 p-1 dark:bg-slate-800">
                    <button
                        type="button"
                        onClick={() => switchMode("cash")}
                        className={`flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                            value.mode === "cash"
                                ? "bg-white text-slate-950 shadow-sm dark:bg-slate-950 dark:text-white"
                                : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                        }`}
                    >
                        <Banknote className="h-3.5 w-3.5" /> By hand
                    </button>
                    <button
                        type="button"
                        onClick={() => switchMode("account")}
                        className={`flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                            value.mode === "account"
                                ? "bg-white text-slate-950 shadow-sm dark:bg-slate-950 dark:text-white"
                                : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                        }`}
                    >
                        <Landmark className="h-3.5 w-3.5" /> Account
                    </button>
                    <button
                        type="button"
                        onClick={() => switchMode("split")}
                        className={`flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                            value.mode === "split"
                                ? "bg-white text-slate-950 shadow-sm dark:bg-slate-950 dark:text-white"
                                : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                        }`}
                    >
                        <Split className="h-3.5 w-3.5" /> Split
                    </button>
                </div>
            </div>

            {value.mode === "account" && (
                <div className="space-y-1.5">
                    {!selectableAccounts.length ? (
                        <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                            No active UPI or bank account configured. Switch to By hand or add an account holder in Finance Setup.
                        </div>
                    ) : (
                        <select
                            aria-label="Whose account received payment"
                            required
                            value={value.accountId}
                            onChange={e => onChange({ ...value, accountId: e.target.value })}
                            className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                        >
                            <option value="">Choose whose UPI / bank account</option>
                            {selectableAccounts.map(account => (
                                <option key={account.id} value={account.id}>
                                    {accountOptionLabel(account)}
                                </option>
                            ))}
                        </select>
                    )}
                </div>
            )}

            {value.mode === "split" && (
                <div className="space-y-2.5">
                    <div className="space-y-2">
                        {value.splits.map((row, idx) => (
                            <div key={row.id} className="rounded-xl border border-slate-200 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-950">
                                <div className="flex flex-wrap items-center gap-2">
                                    <select
                                        aria-label={`Split destination ${idx + 1}`}
                                        value={row.target}
                                        onChange={e => updateRow(row.id, { target: e.target.value })}
                                        className="h-9 min-w-[170px] flex-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                                    >
                                        <option value="">Select cash or account...</option>
                                        <option value="cash">By hand (Cash)</option>
                                        {selectableAccounts.map(account => (
                                            <option key={account.id} value={account.id}>
                                                {accountOptionLabel(account)}
                                            </option>
                                        ))}
                                    </select>
                                    <div className="flex items-center gap-1">
                                        <Button
                                            type="button"
                                            size="xs"
                                            variant="ghost"
                                            className="text-blue-600 dark:text-blue-400"
                                            onClick={() => fillRemaining(row.id)}
                                        >
                                            Fill
                                        </Button>
                                        <Input
                                            aria-label={`Split amount ${idx + 1}`}
                                            className="h-9 w-28 text-right text-sm font-semibold"
                                            inputMode="decimal"
                                            type="number"
                                            min="0"
                                            step="0.01"
                                            value={row.amount}
                                            onChange={e => updateRow(row.id, { amount: e.target.value })}
                                            placeholder="0.00"
                                        />
                                        {value.splits.length > 2 && (
                                            <Button
                                                type="button"
                                                size="icon-xs"
                                                variant="ghost"
                                                className="text-slate-400 hover:text-rose-600"
                                                onClick={() => removeSplitRow(row.id)}
                                            >
                                                <Trash2 className="h-3.5 w-3.5" />
                                            </Button>
                                        )}
                                    </div>
                                </div>
                                {row.target !== "cash" && (
                                    <Input
                                        aria-label={`Reference for split ${idx + 1}`}
                                        className="mt-2 h-8 text-xs"
                                        value={row.reference}
                                        onChange={e => updateRow(row.id, { reference: e.target.value })}
                                        placeholder="Optional UTR / bank reference for this transfer"
                                    />
                                )}
                            </div>
                        ))}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <Button type="button" size="xs" variant="outline" className="gap-1.5" onClick={addSplitRow}>
                            <Plus className="h-3.5 w-3.5" /> Add account / cash
                        </Button>
                        <div className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold ${
                            splitMetrics.exactMatch
                                ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300"
                                : splitMetrics.overSplit
                                    ? "bg-rose-50 text-rose-700 dark:bg-rose-950/30 dark:text-rose-300"
                                    : "bg-amber-50 text-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
                        }`}>
                            {splitMetrics.exactMatch && <CheckCircle2 className="h-3.5 w-3.5" />}
                            <span>
                                Split {money(splitMetrics.sum)} of {money(totalAmount)}
                                {!splitMetrics.exactMatch && totalAmount > 0
                                    ? splitMetrics.overSplit
                                        ? ` (${money(Math.abs(splitMetrics.remaining))} over)`
                                        : ` (${money(splitMetrics.remaining)} left)`
                                    : ""}
                            </span>
                        </div>
                    </div>
                </div>
            )}
        </div>
    )
}
