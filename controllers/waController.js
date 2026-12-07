'use strict';
/*
 * waController.js — Aviso por WhatsApp etapa 1 (plan 6.4.3) + correo del
 * docente confirmado.
 *
 * CORREO CONFIRMABLE: el docente carga su correo, recibe un codigo de 6
 * digitos (por SMTP; si todavia no hay SMTP configurado el correo queda
 * encolado y el codigo se muestra en el panel para que pueda confirmar ya)
 * y lo confirma. Queda emailOk en su fila u: — es el dato que los envios
 * reales van a necesitar.
 *
 * GRUPOS POR CURSO: cada curso del docente tiene su propio link de grupo
 * de difusion (mapa waGrupos en la fila u:; el viejo waGrupo de un solo
 * curso se migra solo). El aviso del dia se arma por curso con los MISMOS
 * datos que el cron de M3 (ventana de 7 dias). Nada se manda solo: el
 * docente copia el texto y lo pega en su grupo.
 */

const crypto = require('crypto');
const db = require('../data/db');
const catalog = require('../data/catalog');
const mailer = require('../lib/mailer');
const wa = require('../lib/whatsapp');
const { hoyBsAs, diaSemanaBsAs } = require('../lib/recordatorios');

const DIAS = 7;
const CODIGO_MINUTOS = 30;

function norm(txt) {
  return String(txt || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
}

function sumaDias(yyyyMmDd, n) {
  const t = new Date(yyyyMmDd + 'T12:00:00Z').getTime() + n * 24 * 3600 * 1000;
  return new Date(t).toISOString().slice(0, 10);
}

function docenteDe(data, req) {
  return (data.users || []).find((u) => String(u.id) === String(req.user.id) && u.tipo === 'profesor') || null;
}

function cursosDe(docente) {
  return (Array.isArray(docente.cursos) && docente.cursos.length ? docente.cursos : [docente.curso])
    .filter(Boolean).map(String);
}

// mapa de grupos por curso, con migracion del viejo waGrupo de un solo curso
function gruposDe(docente, cursos) {
  if (!docente.waGrupos && docente.waGrupo) {
    docente.waGrupos = { [String(cursos[0] || '')]: docente.waGrupo };
    docente.waGrupo = undefined; // migrado: queda solo el mapa
  }
  return docente.waGrupos || {};
}

// texto del aviso de la semana para UN curso (mismos datos que M3)
function textoDeCurso(cat, cursoId, opts) {
  const hoy = hoyBsAs();
  const hasta = sumaDias(hoy, DIAS);
  const diaNombre = diaSemanaBsAs();
  const nombreCurso = (id) => { const c = cat.cursoIndex.get(String(id)); return c ? c.nombre : String(id); };

  const clasesDeCurso = new Set();
  for (const cl of (cat.claseIndex || new Map()).values()) {
    if (cl && String(cl.cursoId) === String(cursoId)) clasesDeCurso.add(String(cl.id));
  }

  const feriados = (opts.feriados || []).filter((f) => f && f.fecha >= hoy && f.fecha <= hasta)
    .sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
  const eventos = (opts.eventos || [])
    .filter((e) => e && e.fecha >= hoy && e.fecha <= hasta && String(e.cursoId) === String(cursoId))
    .sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
  const practicas = (opts.practicas || [])
    .filter((p) => p && p.fechaLimite && p.fechaLimite >= hoy && p.fechaLimite <= hasta && clasesDeCurso.has(String(p.claseId)))
    .sort((a, b) => String(a.fechaLimite).localeCompare(String(b.fechaLimite)));
  const cursanHoy = (opts.alumnos || []).filter((a) => a && norm(a.dia) === diaNombre
    && (a.cursos || []).map(String).includes(String(cursoId))).length;

  return wa.textoDelDia({
    hoy,
    diaNombre,
    curso: nombreCurso(cursoId),
    feriados,
    eventos: eventos.map((e) => ({ fecha: e.fecha, tipo: e.tipo, titulo: e.titulo, curso: nombreCurso(e.cursoId) })),
    practicas: practicas.map((p) => {
      const cl = cat.claseIndex.get(String(p.claseId));
      return { fechaLimite: p.fechaLimite, nombre: p.nombre || p.id, clase: cl ? cl.titulo : '' };
    }),
    cursanHoy
  });
}

// GET /api/prof/wa?curso=<id> — cursos, grupo del curso activo, texto y correo
async function ver(req, res) {
  const data = await db.loadData();
  const docente = docenteDe(data, req);
  if (!docente) return res.status(404).json({ error: 'Docente no encontrado.' });

  const cat = catalog.getCatalog();
  const ids = cursosDe(docente);
  if (!ids.length) return res.status(400).json({ error: 'Docente sin curso asignado.' });
  const cursos = ids.map((id) => {
    const c = cat.cursoIndex.get(String(id));
    return { id, nombre: c ? c.nombre : String(id) };
  });

  const grupos = gruposDe(docente, ids);
  // curso activo: por query (?curso=) o el primero asignado
  const pedido = String(req.query.curso || docente.curso || ids[0] || '');
  const activo = ids.includes(pedido) ? pedido : ids[0];

  const texto = textoDeCurso(cat, activo, {
    feriados: await db.listFeriados(),
    eventos: await db.listEventos(),
    practicas: await db.listPracticas(),
    alumnos: data.alumnos || []
  });

  res.json({
    cursos,
    curso: activo,
    grupoUrl: grupos[activo] || '',
    texto,
    hoy: hoyBsAs(),
    dias: DIAS,
    correo: { email: docente.email || '', emailOk: !!docente.emailOk },
    smtp: mailer.smtpConfigurado()
  });
}

// PUT /api/prof/wa { cursoId, grupoUrl } — guarda (o borra con "") el link
async function guardar(req, res) {
  const data = await db.loadData();
  const docente = docenteDe(data, req);
  if (!docente) return res.status(404).json({ error: 'Docente no encontrado.' });

  const ids = cursosDe(docente);
  const body = req.body || {};
  const cursoId = String(body.cursoId || docente.curso || ids[0] || '');
  if (!ids.includes(cursoId)) return res.status(400).json({ error: 'El curso no es tuyo.' });

  const url = String(body.grupoUrl || '').trim();
  if (url && !wa.grupoValido(url)) {
    return res.status(400).json({ error: 'El link del grupo tiene que ser de WhatsApp (https://chat.whatsapp.com/...).' });
  }
  const grupos = gruposDe(docente, ids);
  docente.waGrupos = grupos;
  if (url) grupos[cursoId] = url; else delete grupos[cursoId];
  await db.saveUser(docente); // persiste solo la fila de ESTE docente
  res.json({ ok: true, cursoId, grupoUrl: grupos[cursoId] || '' });
}

// POST /api/prof/email { email } — guarda el correo y manda (o encola) el codigo
async function pedirCodigo(req, res) {
  const data = await db.loadData();
  const docente = docenteDe(data, req);
  if (!docente) return res.status(404).json({ error: 'Docente no encontrado.' });

  const email = String((req.body || {}).email || '').trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return res.status(400).json({ error: 'Ese correo no parece valido.' });
  }

  const codigo = String(crypto.randomInt(100000, 999999));
  docente.email = email;
  docente.emailOk = false;
  docente.emailCodigo = codigo;
  docente.emailCodigoExp = Date.now() + CODIGO_MINUTOS * 60 * 1000;
  await db.saveUser(docente);

  const r = await mailer.enviar({
    para: email,
    asunto: 'Aula ITC — Codigo de confirmacion de correo',
    titulo: 'Confirma tu correo del aula',
    html: `<p>Tu c&oacute;digo de confirmaci&oacute;n es:</p><p style="font-size:26px;letter-spacing:6px"><b>${codigo}</b></p><p>Vence en ${CODIGO_MINUTOS} minutos. Ingresalo en el panel del docente, secci&oacute;n WhatsApp.</p><p style="color:#c0392b"><small>Si vos no pediste este c&oacute;digo, ignor&aacute; este mensaje.</small></p>`
  });

  const respuesta = { ok: true, email, smtp: mailer.smtpConfigurado(), enCola: !!r.enCola };
  // sin SMTP configurado el correo no puede salir todavia: el codigo se
  // muestra en el panel SOLO mientras dure esa situacion (nada viaja asi en
  // produccion cuando carguemos las credenciales).
  if (!mailer.smtpConfigurado()) respuesta.codigo = codigo;
  res.json(respuesta);
}

// POST /api/prof/email/confirmar { codigo } — confirma el correo (emailOk)
async function confirmarCodigo(req, res) {
  const data = await db.loadData();
  const docente = docenteDe(data, req);
  if (!docente) return res.status(404).json({ error: 'Docente no encontrado.' });

  const codigo = String((req.body || {}).codigo || '').trim();
  if (!docente.emailCodigo || !docente.emailCodigoExp) {
    return res.status(400).json({ error: 'Primero pedi un codigo con tu correo.' });
  }
  if (codigo !== String(docente.emailCodigo) || Date.now() > Number(docente.emailCodigoExp)) {
    return res.status(400).json({ error: 'Codigo invalido o vencido: pedi uno nuevo.' });
  }
  docente.emailOk = true;
  docente.emailCodigo = undefined;
  docente.emailCodigoExp = undefined;
  await db.saveUser(docente);
  res.json({ ok: true, email: docente.email, emailOk: true });
}

module.exports = { ver, guardar, pedirCodigo, confirmarCodigo };
