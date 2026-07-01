import type { ZodError } from 'zod'

/** Extrae el primer mensaje de error legible de un ZodError. */
export function zodMessage(err: ZodError): string {
  const first = err.errors[0]
  if (!first) return 'Datos inválidos'
  const field = first.path.length > 0 ? `${first.path.join('.')}: ` : ''
  return `${field}${first.message}`
}
