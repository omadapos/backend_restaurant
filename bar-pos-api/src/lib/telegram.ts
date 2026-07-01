function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

export async function sendTelegramSimple(
  token: string,
  chatId: string,
  text: string,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML' }),
      signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) {
      const body = await res.text().catch(() => '')
      return { ok: false, error: `Telegram API ${res.status}: ${body.slice(0, 300)}` }
    }
    return { ok: true }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

export async function sendTelegramApproval(
  text: string,
  approveUrl: string,
  rejectUrl: string,
  creds?: { token: string; chatId: string },
): Promise<{ ok: boolean; error?: string }> {
  const token = creds?.token ?? process.env.TELEGRAM_BOT_TOKEN
  const chatId = creds?.chatId ?? process.env.TELEGRAM_MANAGER_CHAT_ID

  if (!token || !chatId) {
    return {
      ok: false,
      error:
        'Telegram no configurado. Variables requeridas: TELEGRAM_BOT_TOKEN, TELEGRAM_MANAGER_CHAT_ID',
    }
  }

  try {
    const res = await fetch(
      `https://api.telegram.org/bot${token}/sendMessage`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text,
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [
                { text: '✅ Aprobar', url: approveUrl },
                { text: '❌ Rechazar', url: rejectUrl },
              ],
            ],
          },
        }),
        signal: AbortSignal.timeout(10_000),
      },
    )

    if (!res.ok) {
      const body = await res.text().catch(() => '')
      return { ok: false, error: `Telegram API ${res.status}: ${body.slice(0, 300)}` }
    }

    return { ok: true }
  } catch (err: unknown) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    }
  }
}
