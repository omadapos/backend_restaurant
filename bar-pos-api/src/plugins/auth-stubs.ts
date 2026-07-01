import type { FastifyReply, FastifyRequest } from 'fastify'

/**
 * La verificación JWT se realiza en el hook global onRequest de app.ts.
 * Este hook se mantiene como punto de extensión por módulo (roles, auditoría, etc.).
 */
export async function authStubPreHandler(
  _request: FastifyRequest,
  _reply: FastifyReply,
): Promise<void> {}
