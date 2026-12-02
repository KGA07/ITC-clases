'use strict';
/*
 * mailer.js — Envio de correos del aula (nodemailer).
 *
 * Configuracion por variables de entorno (Vercel > Settings > Environment
 * Variables): SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM.
 * Ejemplo con Gmail: host smtp.gmail.com, port 465, user el correo, pass una
 * "contrasena de aplicacion" (la normal de la cuenta NO alcanza).
 *
 * Si no esta configurado NO se pierde nada: el correo queda encolado en la
 * base (fila ntf:<id> con estado 'pendiente-envio') y el mismo envio se
 * reintenta cuando el cron diario encuentre SMTP configurado. Un fallo de
 * red/SMTP tambien encola (estado 'error-envio') en vez de romper el pedido.
 */

const config = require('../config');
const db = require('../data/db');

let transporte = null;

function smtpConfigurado() {
  return !!(config.smtpHost && config.smtpUser && config.smtpPass);
}

function getTransporte() {
  if (!smtpConfigurado()) return null;
  if (!transporte) {
    // carga diferida: si nodemailer no esta instalado en algun entorno, no revienta
    const nodemailer = require('nodemailer');
    transporte = nodemailer.createTransport({
      host: config.smtpHost,
      port: Number(config.smtpPort) || 465,
      secure: (Number(config.smtpPort) || 465) === 465,
      auth: { user: config.smtpUser, pass: config.smtpPass }
    });
  }
  return transporte;
}

function de() {
  return config.smtpFrom || (config.smtpUser ? `Aula ITC <${config.smtpUser}>` : 'Aula ITC <itc@example.com>');
}

function plantillaBase(titulo, cuerpoHtml) {
  return `
  <div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;color:#1c2733">
    <div style="background:#0d6efd;color:#fff;padding:14px 18px;border-radius:8px 8px 0 0">
      <b>Informatic&reg; Training Center — Aula Virtual</b>
    </div>
    <div style="border:1px solid #dbe3ec;border-top:0;padding:16px 18px;border-radius:0 0 8px 8px">
      <h2 style="margin:0 0 10px;font-size:17px">${titulo}</h2>
      ${cuerpoHtml}
      <hr style="border:0;border-top:1px solid #dbe3ec;margin:14px 0">
      <small style="color:#6b7a8c">Este es un aviso autom&aacute;tico del aula virtual. Si no esper&aacute;s mensajes de ITC, avis&aacute; a tu profesor.</small>
    </div>
  </div>`;
}

/*
 * Envia (o encola) un correo. NO lanza excepciones.
 * return: { enviado, enCola, error? }
 */
async function enviar({ para, asunto, titulo, texto, html }) {
  const destino = String(para || '').trim();
  if (!destino || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(destino)) {
    return { enviado: false, error: 'destino-invalido' };
  }
  const cuerpo = html || `<p style="white-space:pre-line">${String(texto || '').replace(/</g, '&lt;')}</p>`;
  try {
    const t = getTransporte();
    if (!t) return await encolar(destino, asunto, titulo, cuerpo, 'pendiente-envio');
    await t.sendMail({ from: de(), to: destino, subject: asunto || titulo || 'Aviso del aula ITC', html: plantillaBase(titulo || 'Aviso del aula', cuerpo) });
    return { enviado: true };
  } catch (err) {
    // SMTP configurado pero fallo (red, cuota, credenciales): queda en cola
    try {
      await encolar(destino, asunto, titulo, cuerpo, 'error-envio', String((err && err.message) || err).slice(0, 300));
    } catch (e) { /* si hasta la cola falla, solo lo logueamos */ }
    console.error('[mailer] fallo de envio:', (err && err.message) || err);
    return { enviado: false, error: String((err && err.message) || err) };
  }
}

// guarda el correo pendiente en la base (fila ntf:<id>)
async function encolar(para, asunto, titulo, html, estado, detalle) {
  const meta = {
    para, asunto: asunto || titulo || 'Aviso del aula ITC',
    titulo: titulo || 'Aviso del aula', html,
    estado: estado || 'pendiente-envio',
    detalle: detalle || null,
    creado: new Date().toISOString()
  };
  await db.addNotificacion(meta);
  return { enviado: false, enCola: true };
}

// reintentos: los pendientes/error-envio se reintentan cuando haya SMTP (lo llama el cron)
async function reintentarEncolados(limite = 20) {
  if (!smtpConfigurado()) return { reintentados: 0, smtp: false };
  const t = getTransporte();
  const filas = (await db.listNotificaciones()).filter((n) => n.estado === 'pendiente-envio' || n.estado === 'error-envio');
  let enviados = 0;
  for (const n of filas.slice(0, limite)) {
    try {
      await t.sendMail({ from: de(), to: n.para, subject: n.asunto, html: plantillaBase(n.titulo, n.html) });
      await db.saveNotificacion(n.id, Object.assign({}, n, { estado: 'enviado', enviadoEl: new Date().toISOString() }));
      enviados++;
    } catch (err) {
      await db.saveNotificacion(n.id, Object.assign({}, n, { estado: 'error-envio', detalle: String((err && err.message) || err).slice(0, 300) }));
    }
  }
  return { reintentados: enviados, smtp: true, pendientes: filas.length - enviados };
}

module.exports = { enviar, smtpConfigurado, reintentarEncolados, de };
