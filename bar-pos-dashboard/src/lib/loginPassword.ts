/** Quita caracteres invisibles típicos al copiar/pegar y saltos de línea al inicio/fin. */
export function normalizePasswordForLogin(raw: string): string {
  return raw
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/^[\r\n]+|[\r\n]+$/g, '')
}
