'use strict';
/*
 * calendarioController.js — ABM del calendario de cursada (M3).
 *
 * Eventos   (ev:<cursoId|id>): entrega | evaluacion | clase-especial | cierre.
 * Feriados  (fest:<fecha>):    { nombre, nota } — la nota aclara si se trabaja igual.
 *
 * El docente gestiona lo suyo (sus cursos); los alumnos ven solo los eventos
 * de sus cursos. La vista se arma en GET /prof/calendario y /alumno/calendario.
 */

const db = require('../data/db');
const catalog = require('../data/catalog');

const TIPOS = ['entrega', 'evaluacion', 'clase-especial', 'cierre'];
const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;

// cursos de un docente o alumno, compatible con registros viejos (curso string)
function cursosDe(x) {
  const arr = Array.isArray(x.cursos) ? x.cursos.map(String).filter(Boolean) : [];
  if (!arr.length && x.curso) return [String(x.curso)];
  return arr;
}

// alcance del docente sobre el catalogo: null = todos (admin), array = suyos
// (misma convencion que practicasController/entregasController)
function alcance(data, user) {
  if (!user || user.tipo === 'admin') return null;
  const u = (data.users || []).find((x) => String(x.id) === String(user.id) && x.tipo === 'profesor');
  if (!u) return [];
  return cursosDe(u);
}

function fechaValida(f) {
  if (!FECHA_RE.test(String(f || ''))) return false;
  return !isNaN(new Date(String(f) + 'T12:00:00').getTime());
}

async function listarDocente(req, res) {
  const data = await db.loadData();
  const perm = alcance(data, req.user);
  let eventos = await db.listEventos();
  if (Array.isArray(perm)) eventos = eventos.filter((e) => perm.includes(String(e.cursoId)));
  const feriados = await db.listFeriados();
  // cursada por dia (para la vista mensual del docente): alumnos con su dia
  const alumnos = (data.alumnos || []).map((a) => ({ id: a.id, nombre: a.nombre_completo || a.usuario || a.id, dia: a.dia || '', horario: a.horario || '', cursos: cursosDe(a) }));
  return res.json({ eventos, feriados, alumnos });
}

async function crearEvento(req, res) {
  const data = await db.loadData();
  const perm = alcance(data, req.user);
  const b = req.body || {};
  const cursoId = String(b.cursoId || '').trim();
  if (!cursoId) return res.status(400).json({ error: 'Falta el curso.' });
  if (Array.isArray(perm) && !perm.includes(cursoId)) return res.status(403).json({ error: 'El curso no es tuyo.' });
  if (!catalog.getCurso(cursoId)) return res.status(404).json({ error: 'Curso no encontrado en el catalogo.' });
  if (!TIPOS.includes(b.tipo)) return res.status(400).json({ error: 'Tipo invalido. Usá: ' + TIPOS.join(', ') + '.' });
  if (!fechaValida(b.fecha)) return res.status(400).json({ error: 'Fecha invalida (formato YYYY-MM-DD).' });
  const titulo = String(b.titulo || '').trim().slice(0, 120);
  if (!titulo) return res.status(400).json({ error: 'Falta el titulo del evento.' });
  const meta = {
    tipo: b.tipo,
    fecha: String(b.fecha).slice(0, 10),
    titulo,
    claseId: b.claseId ? String(b.claseId) : null,
    creadoPor: String(req.user.id),
    creadoEl: new Date().toISOString()
  };
  const id = await db.addEvento(cursoId, meta);
  return res.json({ ok: true, evento: Object.assign({}, meta, { id, cursoId }) });
}

async function borrarEvento(req, res) {
  const data = await db.loadData();
  const perm = alcance(data, req.user);
  const ev = await db.getEvento(String(req.query.cursoId || ''), String(req.params.id || ''));
  if (!ev) return res.status(404).json({ error: 'Evento no encontrado.' });
  if (Array.isArray(perm) && !perm.includes(String(ev.cursoId))) return res.status(403).json({ error: 'El curso no es tuyo.' });
  await db.removeEvento(ev.cursoId, ev.id);
  return res.json({ ok: true });
}

async function guardarFeriado(req, res) {
  const b = req.body || {};
  if (!fechaValida(b.fecha)) return res.status(400).json({ error: 'Fecha invalida (formato YYYY-MM-DD).' });
  const meta = {
    nombre: String(b.nombre || 'Feriado').trim().slice(0, 120),
    nota: String(b.nota || '').trim().slice(0, 300)
  };
  await db.setFeriado(String(b.fecha).slice(0, 10), meta);
  return res.json({ ok: true, feriado: Object.assign({ fecha: String(b.fecha).slice(0, 10) }, meta) });
}

async function borrarFeriado(req, res) {
  const fecha = String(req.params.fecha || '').slice(0, 10);
  if (!fechaValida(fecha)) return res.status(400).json({ error: 'Fecha invalida.' });
  await db.removeFeriado(fecha);
  return res.json({ ok: true });
}

// Vista del alumno: eventos de SUS cursos + feriados + su dia/horario
async function calendarioAlumno(req, res) {
  const data = await db.loadData();
  const alumno = (data.alumnos || []).find((a) => String(a.id) === String(req.user.id));
  if (!alumno) return res.status(404).json({ error: 'Alumno no encontrado.' });
  const cursos = cursosDe(alumno);
  const eventos = (await db.listEventos()).filter((e) => cursos.includes(String(e.cursoId)));
  const feriados = await db.listFeriados();
  return res.json({
    eventos,
    feriados,
    cursada: { dia: alumno.dia || '', horario: alumno.horario || '', cursos }
  });
}

module.exports = { listarDocente, crearEvento, borrarEvento, guardarFeriado, borrarFeriado, calendarioAlumno };
