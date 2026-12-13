// ISO 4217 minor-unit exponents that differ from the usual 2. Amounts in the SDK are integer
// minor units, so 1000 JPY is 1000 and 1.000 KWD is 1000.
const EXPONENTS: Record<string, number> = {
    BIF: 0, CLP: 0, DJF: 0, GNF: 0, ISK: 0, JPY: 0, KMF: 0, KRW: 0, PYG: 0,
    RWF: 0, UGX: 0, UYI: 0, VND: 0, VUV: 0, XAF: 0, XOF: 0, XPF: 0,
    BHD: 3, IQD: 3, JOD: 3, KWD: 3, LYD: 3, OMR: 3, TND: 3,
    CLF: 4, UYW: 4,
};

export function currencyExponent(currency: string): number {
    return EXPONENTS[currency.toUpperCase()] ?? 2;
}

/** Formats integer minor units as the decimal string Apple Pay expects, without floating point. */
export function formatMinorUnits(amount: number, currency: string): string {
    if (!Number.isSafeInteger(amount)) throw new RangeError("amount must be a safe integer in minor units");
    const exponent = currencyExponent(currency);
    const digits = String(Math.abs(amount)).padStart(exponent + 1, "0");
    const formatted = exponent === 0 ? digits : `${digits.slice(0, -exponent)}.${digits.slice(-exponent)}`;
    return amount < 0 ? `-${formatted}` : formatted;
}
