import fs from 'node:fs'
import path from 'node:path'
import { createReadStream } from 'node:fs'
import type { FastifyPluginAsync } from 'fastify'
import { fail, ok } from '../../lib/reply.js'

const UPDATE_DIR = (process.env.BARPOS_UPDATE_DIR ?? '/var/www/updates/barpos').replace(/\/$/, '')

const INSTALLER_RE = /^BarPOS-Setup-(\d+)\.(\d+)\.(\d+)-x64\.exe$/

function findLatest(): { filename: string; version: string; size: number; updatedAt: Date } | null {
  let entries: string[]
  try {
    entries = fs.readdirSync(UPDATE_DIR)
  } catch {
    return null
  }

  const installers = entries.filter((f) => INSTALLER_RE.test(f))
  if (installers.length === 0) return null

  installers.sort((a, b) => {
    const ma = INSTALLER_RE.exec(a)!
    const mb = INSTALLER_RE.exec(b)!
    for (let i = 1; i <= 3; i++) {
      const diff = Number(ma[i]) - Number(mb[i])
      if (diff !== 0) return diff
    }
    return 0
  })

  const filename = installers[installers.length - 1]
  const m = INSTALLER_RE.exec(filename)!
  const version = `${m[1]}.${m[2]}.${m[3]}`
  const stat = fs.statSync(path.join(UPDATE_DIR, filename))
  return { filename, version, size: stat.size, updatedAt: stat.mtime }
}

const downloadsRoutes: FastifyPluginAsync = async (app) => {
  app.get('/barpos/latest-info', async (_req, reply) => {
    const info = findLatest()
    if (!info) return fail(reply, 'No hay instalador disponible', 404, 'NOT_FOUND')
    return ok(reply, {
      filename: info.filename,
      version: info.version,
      size: info.size,
      updatedAt: info.updatedAt.toISOString(),
      downloadUrl: '/api/downloads/barpos/latest',
    })
  })

  app.get('/barpos/latest', async (_req, reply) => {
    const info = findLatest()
    if (!info) return fail(reply, 'No hay instalador disponible', 404, 'NOT_FOUND')

    const filePath = path.join(UPDATE_DIR, info.filename)
    // Path traversal guard — should be unreachable given INSTALLER_RE validation
    if (!filePath.startsWith(UPDATE_DIR + path.sep) && filePath !== UPDATE_DIR) {
      return fail(reply, 'Acceso denegado', 403)
    }

    const stream = createReadStream(filePath)
    return reply
      .header('Content-Disposition', `attachment; filename="${info.filename}"`)
      .header('Content-Type', 'application/octet-stream')
      .header('Content-Length', String(info.size))
      .send(stream)
  })
}

export default downloadsRoutes
