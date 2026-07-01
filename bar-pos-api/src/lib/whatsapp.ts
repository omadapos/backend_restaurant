export async function sendApprovalWhatsApp(
  text: string,
): Promise<{ ok: boolean; error?: string }> {
  const url = process.env.EVOLUTION_API_URL?.replace(/\/$/, '')
  const apiKey = process.env.EVOLUTION_API_KEY
  const instance = process.env.EVOLUTION_INSTANCE
  const phone = process.env.APPROVAL_MANAGER_PHONE

  if (!url || !apiKey || !instance || !phone) {
    return {
      ok: false,
      error:
        'WhatsApp no configurado. Variables requeridas: EVOLUTION_API_URL, EVOLUTION_API_KEY, EVOLUTION_INSTANCE, APPROVAL_MANAGER_PHONE',
    }
  }

  try {
    const res = await fetch(`${url}/message/sendText/${instance}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: apiKey,
      },
      body: JSON.stringify({ number: phone, text }),
      signal: AbortSignal.timeout(10_000),
    })

    if (!res.ok) {
      const body = await res.text().catch(() => '')
      return { ok: false, error: `Evolution API ${res.status}: ${body.slice(0, 300)}` }
    }

    return { ok: true }
  } catch (err: unknown) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    }
  }
}
