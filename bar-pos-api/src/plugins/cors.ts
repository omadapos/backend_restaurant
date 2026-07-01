import type { FastifyPluginAsync } from 'fastify'
import cors from '@fastify/cors'

const corsPlugin: FastifyPluginAsync = async (app) => {
  const isDev = process.env.NODE_ENV !== 'production'
  const allowed = new Set(
    (process.env.CORS_ORIGINS ?? 'https://barpos.omadapos.com')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  )

  await app.register(cors, {
    origin: (origin, cb) => {
      if (!origin) return cb(null, true) // Electron, curl, mobile
      if (allowed.has(origin)) return cb(null, true)
      if (isDev && origin.startsWith('http://localhost')) return cb(null, true)
      cb(new Error('Not allowed by CORS'), false)
    },
  })
}

export default corsPlugin
