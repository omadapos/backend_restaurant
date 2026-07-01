import type { FastifyPluginAsync } from 'fastify'
import { handleAiQuery } from '../../lib/telegram-ai.js'

async function sendReply(token: string, chatId: string, text: string) {
  await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML' }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => {})
}

const telegramRoutes: FastifyPluginAsync = async (app) => {
  app.post('/webhook', async (req, reply) => {
    const token = process.env.TELEGRAM_BOT_TOKEN
    const allowedChatId = process.env.TELEGRAM_MANAGER_CHAT_ID
    const restaurantId = Number(process.env.TELEGRAM_MANAGER_RESTAURANT_ID)

    if (!token || !allowedChatId || !Number.isInteger(restaurantId) || restaurantId <= 0) {
      return reply.status(200).send({ ok: true })
    }

    const body = req.body as Record<string, unknown>
    const message = body?.message as Record<string, unknown> | undefined
    const chatId = String((message?.chat as Record<string, unknown>)?.id ?? '')
    const text = (message?.text as string | undefined)?.trim()

    // Solo responder al manager autorizado
    if (chatId !== allowedChatId || !text) {
      return reply.status(200).send({ ok: true })
    }

    // Responder 200 a Telegram de inmediato para evitar reintentos
    reply.status(200).send({ ok: true })

    try {
      const answer = await handleAiQuery(text, restaurantId)
      await sendReply(token, chatId, answer)
    } catch (err) {
      app.log.error(err, 'telegram-ai error')
      await sendReply(token, chatId, 'Ocurrió un error al consultar los datos. Intenta de nuevo.')
    }
  })
}

export default telegramRoutes
