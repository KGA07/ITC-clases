'use strict';
/*
 * waController.js — Aviso por WhatsApp, etapa 1 del plan (6.4.3).
 *
 * El docente carga el link de su grupo de difusion una vez (fila u: del
 * docente, campo waGrupo) y el panel le arma el texto del aviso de la
 * semana con los MISMOS datos que los recordatorios de M3: feriados de
 * los proximos 7 dias, eventos del curso, practicas que vencen y alumnos
 * que cursan hoy. Copia el texto y lo pega en su grupo; nada se manda
 * solo (sin costo, sin API de Meta).
 */

const db = require('../data/db');
const catalog = require('../data/catalog');
const wa = require('../lib/whatsapp');
const { hoyBsAs, diaSemanaBsAs } = require('../lib/recordatorios');

const DIAS = 7;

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

// GET /api/prof/wa — link del grupo + texto del aviso de la semana
async function ver(req, res) {
  const data = await db.loadData();
  const docente = docenteDe(data, req);
  if (!docente) return res.status(404).json({ error: 'Docente no encontrado.' });

  const cat = catalog.getCatalog();
  const hoy = hoyBsAs();
  const hasta = sumaDias(hoy, DIAS);
  const diaNombre = diaSemanaBsAs();
  const cursos = (Array.isArray(docente.cursos) ? docente.cursos : [docente.curso]).filter(Boolean).map(String);
  const nombreCurso = (id) => { const c = cat.cursoIndex.get(String(id)); return c ? c.nombre : String(id); };

  // clases del curso del docente (para filtrar practicas por claseId)
  const clasesDeCurso = new Set();
  for (const cl of (cat.claseIndex || new Map()).values()) {
    if (cl && cursos.includes(String(cl.cursoId))) clasesDeCurso.add(String(cl.id));
  }

  const feriados = (await db.listFeriados())
    .filter((f) => f && f.fecha >= hoy && f.fecha <= hasta)
    .sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
  const eventos = (await db.listEventos())
    .filter((e) => e && e.fecha >= hoy && e.fecha <= hasta && cursos.includes(String(e.cursoId)))
    .sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
  const practicas = (await db.listPracticas())
    .filter((p) => p && p.fechaLimite && p.fechaLimite >= hoy && p.fechaLimite <= hasta && clasesDeCurso.has(String(p.claseId)))
    .sort((a, b) => String(a.fechaLimite).localeCompare(String(b.fechaLimite)));
  const cursanHoy = (data.alumnos || []).filter((a) => a && norm(a.dia) === diaNombre
    && (a.cursos || []).map(String).some((c) => cursos.includes(c))).length;

  const texto = wa.textoDelDia({
    hoy,
    diaNombre,
    curso: nombreCurso(cursos[0] || ''),
    feriados,
    eventos: eventos.map((e) => ({ fecha: e.fecha, tipo: e.tipo, titulo: e.titulo, curso: nombreCurso(e.cursoId) })),
    practicas: practicas.map((p) => {
      const cl = cat.claseIndex.get(String(p.claseId));
      return { fechaLimite: p.fechaLimite, nombre: p.nombre || p.id, clase: cl ? cl.titulo : '' };
    }),
    cursanHoy
  });

  res.json({ grupoUrl: docente.waGrupo || '', texto, hoy, dias: DIAS });
}

// PUT /api/prof/wa { grupoUrl } — guarda (o borra con "") el link del grupo
async function guardar(req, res) {
  const data = await db.loadData();
  const docente = docenteDe(data, req);
  if (!docente) return res.status(404).json({ error: 'Docente no encontrado.' });

  const url = String((req.body || {}).grupoUrl || '').trim();
  if (url && !wa.grupoValido(url)) {
    return res.status(400).json({ error: 'El link del grupo tiene que ser de WhatsApp (https://chat.whatsapp.com/...).' });
  }
  docente.waGrupo = url;
  await db.saveUser(docente); // persiste solo la fila de ESTE docente
  res.json({ ok: true, grupoUrl: docente.waGrupo });
}

module.exports = { ver, guardar };
