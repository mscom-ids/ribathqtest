import { normalizeDate, normalizeIdempotencyKey, normalizeMonth, moneyToPaise, paiseToMoney } from '../../utils/finance-money';
import { FINANCE_CAPABILITIES, FinanceCapability, FinanceError, FinanceStudentScope } from './finance.types';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function requiredText(input: unknown, field: string, maxLength = 500) {
    const value = String(input ?? '').trim();
    if (!value) throw new FinanceError(400, `${field} is required.`, 'VALIDATION_ERROR');
    if (value.length > maxLength) throw new FinanceError(400, `${field} is too long.`, 'VALIDATION_ERROR');
    return value;
}

export function optionalText(input: unknown, field: string, maxLength = 1000) {
    if (input === undefined || input === null || String(input).trim() === '') return null;
    return requiredText(input, field, maxLength);
}

export function requiredUuid(input: unknown, field: string) {
    const value = requiredText(input, field, 64);
    if (!UUID_PATTERN.test(value)) throw new FinanceError(400, `${field} is invalid.`, 'VALIDATION_ERROR');
    return value;
}

export function optionalUuid(input: unknown, field: string) {
    if (input === undefined || input === null || String(input).trim() === '') return null;
    return requiredUuid(input, field);
}

export function money(input: unknown, field = 'Amount', allowZero = false) {
    try {
        const paise = moneyToPaise(input, { allowZero, field });
        return { paise, value: paiseToMoney(paise) };
    } catch (error) {
        throw new FinanceError(400, error instanceof Error ? error.message : `${field} is invalid.`, 'VALIDATION_ERROR');
    }
}

export function date(input: unknown, field = 'Date') {
    try {
        return normalizeDate(input, field);
    } catch (error) {
        throw new FinanceError(400, error instanceof Error ? error.message : `${field} is invalid.`, 'VALIDATION_ERROR');
    }
}

export function optionalDate(input: unknown, field = 'Date') {
    if (input === undefined || input === null || String(input).trim() === '') return null;
    return date(input, field);
}

export function month(input: unknown) {
    try {
        return normalizeMonth(input);
    } catch (error) {
        throw new FinanceError(400, error instanceof Error ? error.message : 'Month is invalid.', 'VALIDATION_ERROR');
    }
}

export function idempotencyKey(input: unknown) {
    try {
        return normalizeIdempotencyKey(input);
    } catch (error) {
        throw new FinanceError(400, error instanceof Error ? error.message : 'A valid idempotency key is required.', 'VALIDATION_ERROR');
    }
}

export type SingleTenderMethod = 'cash' | 'upi' | 'bank';

export type ResolvedPaymentSplit = {
    method: SingleTenderMethod;
    payment_account_id: string | null;
    amount: string;
    amountPaise: number;
    reference_number: string | null;
};

export type ResolvedPaymentTenders = {
    method: SingleTenderMethod | 'split';
    paymentAccountId: string | null;
    isSplit: boolean;
    splits: ResolvedPaymentSplit[];
};

export function paymentMethod(input: unknown) {
    const value = requiredText(input, 'Payment method', 30).toLowerCase();
    if (!['cash', 'upi', 'bank'].includes(value)) {
        throw new FinanceError(400, 'Payment method must be cash, UPI, or bank.', 'VALIDATION_ERROR');
    }
    return value;
}

export const FEE_RECEIPT_PER_BOOK = 50;

export function calculateFeeReceiptBook(receiptNumber: number) {
    return Math.ceil(receiptNumber / FEE_RECEIPT_PER_BOOK);
}

export type ResolvedWrittenFeeReceipt = {
    feeReceiptNumber: number | null;
    feeReceiptBookNumber: number | null;
    writtenReceiptNumber: string | null;
    provided: boolean;
};

export function resolveWrittenFeeReceipt(body: any): ResolvedWrittenFeeReceipt {
    const provided = body != null && ('fee_receipt_number' in body || 'written_receipt_number' in body);
    const rawPrimary = body?.fee_receipt_number ?? body?.written_receipt_number;
    if (rawPrimary === undefined || rawPrimary === null || String(rawPrimary).trim() === '') {
        return {
            feeReceiptNumber: null,
            feeReceiptBookNumber: null,
            writtenReceiptNumber: null,
            provided,
        };
    }

    const raw = String(rawPrimary).trim();
    const pairMatch = raw.match(/^([0-9]+)\s*\/\s*([0-9]+)$/);
    const digitsSource = pairMatch ? pairMatch[1] : raw;
    if (!/^[0-9]+$/.test(digitsSource)) {
        throw new FinanceError(400, 'Fee receipt number must contain numbers only (e.g. 6801).', 'VALIDATION_ERROR');
    }
    if (digitsSource.length > 12) {
        throw new FinanceError(400, 'Fee receipt number is too long.', 'VALIDATION_ERROR');
    }
    const feeReceiptNumber = Number(digitsSource);
    if (!Number.isSafeInteger(feeReceiptNumber) || feeReceiptNumber < 1) {
        throw new FinanceError(400, 'Fee receipt number must be greater than 0.', 'VALIDATION_ERROR');
    }
    const feeReceiptBookNumber = calculateFeeReceiptBook(feeReceiptNumber);
    return {
        feeReceiptNumber,
        feeReceiptBookNumber,
        writtenReceiptNumber: `${feeReceiptNumber}/${feeReceiptBookNumber}`,
        provided,
    };
}

export function resolvePaymentTenders(body: any, totalPaise: number): ResolvedPaymentTenders {
    const rawSplits = body?.splits;
    if (rawSplits !== undefined && rawSplits !== null) {
        if (!Array.isArray(rawSplits)) {
            throw new FinanceError(400, 'Payment splits must be a list.', 'VALIDATION_ERROR');
        }
        if (rawSplits.length > 0) {
            if (rawSplits.length > 20) {
                throw new FinanceError(400, 'A single collection can include at most 20 split destinations.', 'VALIDATION_ERROR');
            }
            let sumPaise = 0;
            const parsedSplits: ResolvedPaymentSplit[] = rawSplits.map((entry: any, index: number) => {
                const label = `Destination ${index + 1}`;
                const splitMethod = paymentMethod(entry?.method) as SingleTenderMethod;
                const accountId = optionalUuid(entry?.payment_account_id || entry?.account_id, `${label} account`);
                if (splitMethod === 'cash' && accountId) {
                    throw new FinanceError(400, `${label}: By hand (cash) cannot select a bank or UPI account.`, 'PAYMENT_ACCOUNT_NOT_ALLOWED');
                }
                if (splitMethod !== 'cash' && !accountId) {
                    throw new FinanceError(400, `${label}: Choose whose bank or UPI account received this amount.`, 'PAYMENT_ACCOUNT_REQUIRED');
                }
                const parsed = money(entry?.amount, `${label} amount`);
                sumPaise += parsed.paise;
                return {
                    method: splitMethod,
                    payment_account_id: accountId,
                    amount: parsed.value,
                    amountPaise: parsed.paise,
                    reference_number: optionalText(entry?.reference_number, `${label} reference`, 120),
                };
            });
            if (sumPaise !== totalPaise) {
                throw new FinanceError(
                    400,
                    `Split account amounts (₹${paiseToMoney(sumPaise)}) must equal the total amount received (₹${paiseToMoney(totalPaise)}).`,
                    'SPLIT_TOTAL_MISMATCH',
                );
            }
            if (parsedSplits.length === 1) {
                const only = parsedSplits[0];
                return {
                    method: only.method,
                    paymentAccountId: only.payment_account_id,
                    isSplit: false,
                    splits: [],
                };
            }
            return {
                method: 'split',
                paymentAccountId: null,
                isSplit: true,
                splits: parsedSplits,
            };
        }
    }

    const method = paymentMethod(body?.payment_method || body?.method) as SingleTenderMethod;
    const paymentAccountId = optionalUuid(body?.payment_account_id || body?.account_id, 'Payment account');
    if (method !== 'cash' && !paymentAccountId) {
        throw new FinanceError(400, 'A receiving account is required for non-cash payments.', 'PAYMENT_ACCOUNT_REQUIRED');
    }
    if (method === 'cash' && paymentAccountId) {
        throw new FinanceError(400, 'Cash payments cannot be linked to a bank or UPI account.', 'PAYMENT_ACCOUNT_NOT_ALLOWED');
    }
    return {
        method,
        paymentAccountId,
        isSplit: false,
        splits: [],
    };
}

export function capability(input: unknown): FinanceCapability {
    const value = requiredText(input, 'Capability', 80) as FinanceCapability;
    if (!FINANCE_CAPABILITIES.includes(value)) {
        throw new FinanceError(400, 'Unsupported finance capability.', 'VALIDATION_ERROR');
    }
    return value;
}

export function studentScope(input: unknown): FinanceStudentScope {
    const value = String(input || 'assigned').trim().toLowerCase();
    if (value !== 'assigned' && value !== 'all') {
        throw new FinanceError(400, 'Student scope must be assigned or all.', 'VALIDATION_ERROR');
    }
    return value;
}

export function boundedLimit(input: unknown, fallback = 50, max = 100) {
    const parsed = Number(input ?? fallback);
    if (!Number.isInteger(parsed) || parsed < 1) return fallback;
    return Math.min(parsed, max);
}

