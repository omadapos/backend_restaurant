export const SUPPORTED_CURRENCIES = ['COP', 'USD', 'MXN', 'EUR', 'ARS', 'BRL'] as const
export type CurrencyCode = (typeof SUPPORTED_CURRENCIES)[number]

export const CURRENCY_LOCALE_MAP: Record<CurrencyCode, string> = {
  COP: 'es-CO',
  USD: 'en-US',
  MXN: 'es-MX',
  EUR: 'es-ES',
  ARS: 'es-AR',
  BRL: 'pt-BR',
}

export function defaultLocaleForCurrency(code: string): string {
  return CURRENCY_LOCALE_MAP[code as CurrencyCode] ?? 'es-CO'
}

// COP y ARS no usan centavos en la práctica
const ZERO_DECIMAL = new Set<string>(['COP', 'ARS'])

export function currencyDecimals(code: string): 0 | 2 {
  return ZERO_DECIMAL.has(code) ? 0 : 2
}

export function roundForCurrency(n: number, code: string): number {
  if (ZERO_DECIMAL.has(code)) return Math.round(n)
  return Math.round(n * 100) / 100
}

export function formatCurrencyAmount(amount: number, code: string): string {
  const dec = currencyDecimals(code)
  return `${code} ${amount.toFixed(dec)}`
}
