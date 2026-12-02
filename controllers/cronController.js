'use strict';
/*
 * cronController.js — Endpoint del cron diario de recordatorios (M3).
 *
 * Vercel Cron lo llama con GET y el header `Authorization: Bearer <CRON_SECRET>`
 * (si la variable CRON_SECRET esta definida en el proyecto). Para pruebas
 * locales tambien acepta ?clave=... — el secreto por query SOLO sirve si el
 * env CRON_SECRET no esta definido (dev). En produccion siempre definirlo.
 */

const config = require('../config');
const recordatorios = require('../lib/recordatorios');

function autorizado(req) {
  const esperado = String(config.cronSecret || '');
  const bearer = String((req.headers.authorization || '')).replace(/^Bearer\s+/i, '').trim();
  const query = String(req.query.clave || '').trim();
  if (esperado && bearer === esperado) return true;
  // sin CRON_SECRET definido (dev): la clave por query contra el default
  if (!process.env.CRON_SECRET && query === esperado) return true;
  return false;
}

async function recordatoriosDiarios(req, res) {
  if (!autorizado(req)) return res.status(401).json({ error: 'Clave de cron invalida.' });
  // revalidacion anti-doble-disparo: el antiduplicado rd:<fecha|tipo|destino>
  // de lib/recordatorios se encarga de que nadie reciba dos correos por dia.
  try {
    const resumen = await recordatorios.correr({ forzar: req.query.forzar === '1' });
    return res.json({ ok: true, resumen });
  } catch (err) {
    console.error('[cron/recordatorios] error:', (err && err.message) || err);
    return res.status(500).json({ ok: false, error: String((err && err.message) || err) });
  }
}

module.exports = { recordatoriosDiarios };
