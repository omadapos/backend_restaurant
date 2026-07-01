import type { FastifyPluginAsync } from 'fastify'
import helmet from '@fastify/helmet'

const helmetPlugin: FastifyPluginAsync = async (app) => {
  await app.register(helmet)
}

export default helmetPlugin
