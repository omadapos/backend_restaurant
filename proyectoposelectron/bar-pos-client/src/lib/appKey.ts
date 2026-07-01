/**
 * UUID del terminal POS — embebido en el build de cada cliente.
 * El backend lo usa para resolver tenant + restaurante sin exponer nada al usuario.
 *
 * Prioridad:
 *   Electron producción → window.electronEnv.appKey (del APP_KEY al lanzar o VITE_APP_KEY en build)
 *   Web / desarrollo    → VITE_APP_KEY del .env
 *   Fallback            → '' (el backend cae en modo legacy tenantSlug)
 */
export function getAppKey(): string {
  if (typeof window !== 'undefined' && window.electronEnv?.isElectron) {
    return window.electronEnv.appKey?.trim() ?? '';
  }
  return import.meta.env.VITE_APP_KEY?.trim() ?? '';
}
