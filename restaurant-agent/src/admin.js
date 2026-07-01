'use strict';

const path = require('path');
const express = require('express');
const settings = require('./settings');

function adminAuth(req, res, next) {
  const token = process.env.ADMIN_TOKEN;
  if (!token || token.length < 16) {
    return res.status(503).json({
      error: 'ADMIN_TOKEN no configurado o demasiado corto (mín. 16 caracteres en .env)',
    });
  }
  const hdr = req.headers.authorization;
  const bearer = hdr?.startsWith('Bearer ') ? hdr.slice(7).trim() : '';
  if (bearer !== token) {
    return res.status(401).json({ error: 'No autorizado' });
  }
  next();
}

function registerAdmin(app) {
  const router = express.Router();
  router.use(adminAuth);

  router.get('/settings', (_req, res) => {
    res.json(settings.getPublicSnapshot());
  });

  router.put('/settings', express.json({ limit: '2mb' }), async (req, res) => {
    try {
      if (!settings.isDbReady()) {
        return res.status(503).json({
          error: 'PostgreSQL no disponible. Define DATABASE_URL e instala la base.',
        });
      }
      await settings.saveFromBody(req.body ?? {});
      res.json({ ok: true, ...settings.getPublicSnapshot() });
    } catch (e) {
      console.error('[ADMIN] save error:', e);
      res.status(500).json({ error: e.message });
    }
  });

  app.use('/admin/api', router);

  const staticDir = path.join(__dirname, '..', 'public', 'admin');
  app.use('/admin', express.static(staticDir, { index: 'index.html' }));

  app.get('/admin', (_req, res) => {
    res.redirect(302, '/admin/');
  });
}

module.exports = { registerAdmin };
