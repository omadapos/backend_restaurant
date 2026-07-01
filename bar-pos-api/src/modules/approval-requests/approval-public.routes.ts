import type { FastifyPluginAsync } from 'fastify'
import { resolveByToken } from './approval-requests.service.js'

function html(title: string, body: string): string {
  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title} — Bar POS</title>
  <style>
    *{box-sizing:border-box;margin:0;padding:0}
    body{font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;background:#f5f5f5}
    .card{background:#fff;border-radius:12px;padding:2rem 2.5rem;text-align:center;box-shadow:0 2px 12px rgba(0,0,0,.1);max-width:380px;width:90%}
    h2{font-size:1.4rem;margin-bottom:.5rem}
    p{color:#555;font-size:.95rem}
  </style>
</head>
<body>
  <div class="card">
    <h2>${title}</h2>
    <p>${body}</p>
  </div>
</body>
</html>`
}

const approvalPublicRoutes: FastifyPluginAsync = async (app) => {
  // These routes are intentionally unauthenticated.
  // The global onRequest hook skips JWT for paths not starting with /api/.

  app.get<{ Params: { token: string } }>('/a/:token', async (req, reply) => {
    const { token } = req.params

    if (!token || token.length < 32) {
      return reply
        .status(400)
        .type('text/html')
        .send(html('Enlace inválido', 'El enlace de aprobación no es válido.'))
    }

    const result = await resolveByToken(token, 'approved')

    switch (result.outcome) {
      case 'not_found':
        return reply
          .status(404)
          .type('text/html')
          .send(html('No encontrado', 'El enlace no existe o ya expiró.'))

      case 'already_processed':
        return reply
          .status(200)
          .type('text/html')
          .send(html('Ya procesada', 'Esta solicitud ya fue procesada anteriormente.'))

      case 'expired':
        return reply
          .status(200)
          .type('text/html')
          .send(html('Solicitud vencida', 'El tiempo para aprobar esta solicitud ha expirado.'))

      case 'approved':
        return reply
          .status(200)
          .type('text/html')
          .send(html('✅ Aprobado correctamente', result.message))

      default:
        return reply
          .status(500)
          .type('text/html')
          .send(html('Error', 'Ocurrió un error inesperado.'))
    }
  })

  app.get<{ Params: { token: string } }>('/r/:token', async (req, reply) => {
    const { token } = req.params

    if (!token || token.length < 32) {
      return reply
        .status(400)
        .type('text/html')
        .send(html('Enlace inválido', 'El enlace de rechazo no es válido.'))
    }

    const result = await resolveByToken(token, 'rejected')

    switch (result.outcome) {
      case 'not_found':
        return reply
          .status(404)
          .type('text/html')
          .send(html('No encontrado', 'El enlace no existe o ya expiró.'))

      case 'already_processed':
        return reply
          .status(200)
          .type('text/html')
          .send(html('Ya procesada', 'Esta solicitud ya fue procesada anteriormente.'))

      case 'expired':
        return reply
          .status(200)
          .type('text/html')
          .send(html('Solicitud vencida', 'El tiempo para rechazar esta solicitud ha expirado.'))

      case 'rejected':
        return reply
          .status(200)
          .type('text/html')
          .send(html('❌ Rechazado correctamente', 'La solicitud fue rechazada.'))

      default:
        return reply
          .status(500)
          .type('text/html')
          .send(html('Error', 'Ocurrió un error inesperado.'))
    }
  })
}

export default approvalPublicRoutes
