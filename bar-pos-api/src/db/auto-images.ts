import 'dotenv/config'
import Anthropic from '@anthropic-ai/sdk'
import { eq, isNull } from 'drizzle-orm'
import { db } from './index.js'
import { products } from './schema.js'

const client = new Anthropic()

async function fetchJson(url: string): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': 'bar-pos-image-bot/1.0' } })
    if (!res.ok) return null
    return res.json() as Promise<Record<string, unknown>>
  } catch {
    return null
  }
}

async function getWikipediaImage(lang: string, article: string): Promise<string | null> {
  const data = await fetchJson(
    `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(article)}`,
  )
  const thumbnail = data?.thumbnail as Record<string, unknown> | undefined
  return (thumbnail?.source as string) ?? null
}

interface ArticleSuggestion {
  en: string
  es: string
  brand: string   // marca sin variante, ej: "Don Julio" para "Don Julio 70"
  category: string // categoría genérica, ej: "Tequila", "Cognac", "Vodka"
}

async function suggestArticles(name: string): Promise<ArticleSuggestion> {
  const msg = await client.messages.create({
    model: 'claude-haiku-4-5-20251001',
    max_tokens: 180,
    messages: [
      {
        role: 'user',
        content: `Producto de bar/restaurante: "${name}"
Devuelve JSON con artículos de Wikipedia para encontrar una foto. Si es un licor de marca, "brand" es solo el nombre de la marca sin la variante, "category" es el tipo de licor genérico.
{"en":"English article","es":"Artículo en español","brand":"Marca sin variante","category":"Categoría genérica en inglés"}
Solo JSON, sin explicación.`,
      },
    ],
  })

  const text = (msg.content[0] as { text: string }).text.trim()
  try {
    return JSON.parse(text) as ArticleSuggestion
  } catch {
    return { en: name, es: name, brand: name, category: name }
  }
}

async function findImage(name: string): Promise<string | null> {
  const { en, es, brand, category } = await suggestArticles(name)

  // 1. artículo específico en inglés
  // 2. artículo específico en español
  // 3. marca sola (ej: "Don Julio")
  // 4. categoría genérica (ej: "Tequila")
  return (
    (await getWikipediaImage('en', en)) ??
    (await getWikipediaImage('es', es)) ??
    (brand !== en ? await getWikipediaImage('en', brand) : null) ??
    (category !== en && category !== brand ? await getWikipediaImage('en', category) : null)
  )
}

async function main() {
  const overwrite = process.argv.includes('--all')

  const rows = await db
    .select({ id: products.id, name: products.name, restaurantId: products.restaurantId })
    .from(products)
    .where(overwrite ? undefined : isNull(products.imageUrl))

  if (rows.length === 0) {
    console.log('No hay productos sin imagen. Usa --all para sobreescribir existentes.')
    return
  }

  console.log(`\n${rows.length} productos a procesar\n`)

  let ok = 0
  let skip = 0

  for (const p of rows) {
    process.stdout.write(`  ${p.name} ... `)
    try {
      const url = await findImage(p.name)
      if (url) {
        await db.update(products).set({ imageUrl: url }).where(eq(products.id, p.id))
        console.log(`✓  ${url.slice(0, 70)}`)
        ok++
      } else {
        console.log('—  (no encontrada)')
        skip++
      }
    } catch (e) {
      console.log(`✗  ${String(e)}`)
      skip++
    }
    // pausa breve para no saturar la Wikipedia API
    await new Promise((r) => setTimeout(r, 400))
  }

  console.log(`\nListo: ${ok} actualizados, ${skip} sin imagen`)
}

main().catch((e) => { console.error(e); process.exit(1) })
