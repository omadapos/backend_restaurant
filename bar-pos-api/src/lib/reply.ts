import type { FastifyReply } from 'fastify'

export function ok<T>(reply: FastifyReply, data: T, statusCode = 200) {
  return reply.status(statusCode).send({ success: true, data })
}

export function okPaginated<T>(
  reply: FastifyReply,
  data: T[],
  total: number,
  limit: number,
  offset: number,
) {
  return reply.status(200).send({ success: true, data, total, limit, offset })
}

export function fail(
  reply: FastifyReply,
  error: string,
  statusCode: number,
  code?: string,
  extra?: Record<string, unknown>,
) {
  const body: { success: false; error: string; code?: string } & Record<string, unknown> = {
    success: false,
    error,
  }
  if (code !== undefined) body.code = code
  if (extra !== undefined) Object.assign(body, extra)
  return reply.status(statusCode).send(body)
}
