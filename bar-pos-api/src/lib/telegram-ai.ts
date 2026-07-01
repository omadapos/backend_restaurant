import Anthropic from '@anthropic-ai/sdk'
import * as reports from '../modules/reports/reports.service.js'

const client = new Anthropic()

const tools: Anthropic.Tool[] = [
  {
    name: 'get_summary',
    description: 'Resumen de ventas: total en dinero, número de órdenes, ticket promedio, propinas, ítems vendidos para un rango de fechas.',
    input_schema: {
      type: 'object' as const,
      properties: {
        from: { type: 'string', description: 'Fecha inicio YYYY-MM-DD' },
        to:   { type: 'string', description: 'Fecha fin YYYY-MM-DD' },
      },
      required: ['from', 'to'],
    },
  },
  {
    name: 'get_by_product',
    description: 'Productos vendidos con cantidad y total de ventas para un rango de fechas.',
    input_schema: {
      type: 'object' as const,
      properties: {
        from: { type: 'string', description: 'Fecha inicio YYYY-MM-DD' },
        to:   { type: 'string', description: 'Fecha fin YYYY-MM-DD' },
      },
      required: ['from', 'to'],
    },
  },
  {
    name: 'get_by_category',
    description: 'Ventas agrupadas por categoría con cantidad y porcentaje del total para un rango de fechas.',
    input_schema: {
      type: 'object' as const,
      properties: {
        from: { type: 'string', description: 'Fecha inicio YYYY-MM-DD' },
        to:   { type: 'string', description: 'Fecha fin YYYY-MM-DD' },
      },
      required: ['from', 'to'],
    },
  },
  {
    name: 'get_by_waiter',
    description: 'Ventas por mesero: órdenes atendidas, total vendido y propinas para un rango de fechas.',
    input_schema: {
      type: 'object' as const,
      properties: {
        from: { type: 'string', description: 'Fecha inicio YYYY-MM-DD' },
        to:   { type: 'string', description: 'Fecha fin YYYY-MM-DD' },
      },
      required: ['from', 'to'],
    },
  },
  {
    name: 'get_by_payment_method',
    description: 'Ventas desglosadas por método de pago (efectivo, tarjeta, etc.) para un rango de fechas.',
    input_schema: {
      type: 'object' as const,
      properties: {
        from: { type: 'string', description: 'Fecha inicio YYYY-MM-DD' },
        to:   { type: 'string', description: 'Fecha fin YYYY-MM-DD' },
      },
      required: ['from', 'to'],
    },
  },
  {
    name: 'get_by_hour',
    description: 'Distribución de ventas por hora del día para una fecha específica.',
    input_schema: {
      type: 'object' as const,
      properties: {
        date: { type: 'string', description: 'Fecha YYYY-MM-DD' },
      },
      required: ['date'],
    },
  },
]

function todayStr() {
  return new Date().toISOString().split('T')[0]!
}

function yesterdayStr() {
  const d = new Date()
  d.setDate(d.getDate() - 1)
  return d.toISOString().split('T')[0]!
}

async function runTool(name: string, input: Record<string, string>, restaurantId: number): Promise<unknown> {
  switch (name) {
    case 'get_summary':
      return reports.summary(restaurantId, input.from!, input.to!)
    case 'get_by_product':
      return reports.byProduct(restaurantId, input.from!, input.to!)
    case 'get_by_category':
      return reports.byCategory(restaurantId, input.from!, input.to!)
    case 'get_by_waiter':
      return reports.byWaiter(restaurantId, input.from!, input.to!)
    case 'get_by_payment_method':
      return reports.byPaymentMethod(restaurantId, input.from!, input.to!)
    case 'get_by_hour':
      return reports.byHour(restaurantId, input.date!)
    default:
      return { error: 'unknown_tool' }
  }
}

export async function handleAiQuery(text: string, restaurantId: number): Promise<string> {
  const today = todayStr()
  const yesterday = yesterdayStr()

  const messages: Anthropic.MessageParam[] = [
    { role: 'user', content: text },
  ]

  let response = await client.messages.create({
    model: 'claude-haiku-4-5-20251001',
    max_tokens: 1024,
    system: `Eres el asistente de ventas de un bar/restaurante. Hoy es ${today}, ayer fue ${yesterday}.
Respondes preguntas sobre ventas, productos vendidos y reportes usando las herramientas disponibles.
Responde siempre en español, de forma concisa. Usa $ para dinero y separa los miles con coma.
Si no hay datos para el período consultado, dilo claramente.`,
    tools,
    messages,
  })

  let iterations = 0
  while (response.stop_reason === 'tool_use' && iterations < 5) {
    iterations++
    const toolUseBlocks = response.content.filter(
      (b): b is Anthropic.ToolUseBlock => b.type === 'tool_use',
    )

    messages.push({ role: 'assistant', content: response.content })

    const toolResults: Anthropic.ToolResultBlockParam[] = await Promise.all(
      toolUseBlocks.map(async (block) => {
        const result = await runTool(block.name, block.input as Record<string, string>, restaurantId)
        return {
          type: 'tool_result' as const,
          tool_use_id: block.id,
          content: JSON.stringify(result),
        }
      }),
    )

    messages.push({ role: 'user', content: toolResults })

    response = await client.messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 1024,
      system: `Eres el asistente de ventas de un bar/restaurante. Hoy es ${today}, ayer fue ${yesterday}.
Respondes preguntas sobre ventas, productos vendidos y reportes usando las herramientas disponibles.
Responde siempre en español, de forma concisa. Usa $ para dinero y separa los miles con coma.
Si no hay datos para el período consultado, dilo claramente.`,
      tools,
      messages,
    })
  }

  const textBlock = response.content.find((b): b is Anthropic.TextBlock => b.type === 'text')
  return textBlock?.text ?? 'No pude generar una respuesta.'
}
