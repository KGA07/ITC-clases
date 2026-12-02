'use strict';
/*
 * recuperacionesController.js — Recuperaciones con cupos (M4 del plan).
 *
 * Cada alumno tiene `cuposTotal` (default 2) y `cuposUsados` en su fila a:.
 * Pedir una recuperacion de una clase consume 1 cupo y crea/reescribe la fila
 * rec:<alumnoId|claseId> con estado 'pendiente'. El docente la aprueba o
 * rechaza desde su panel; rechazar NO devuelve el cupo solo: hay un boton
 * "Rechazar y devolver cupo" por si el docente decide devolverlo.
 * Renovar cupos suma al total del alumno (decision conversada, queda visible).
 */

const db = require('../data/db');
const { getCatalog } = require('../data/catalog');

function alcance(data, user) {
  if (user.tipo === 'admin') return null;
  const u = data.users.find((x) => String(x.id) === String(user.id));
  if (!u) return [];
  if (Array.isArray(u.cursos) && u.cursos.length) return u.cursos.slice();
  return u.curso ? [u.curso] : [];
}

function cursosDe(alumno) {
  return (Array.isArray(alumno.cursos) && alumno.cursos.length)
    ? alumno.cursos
    : (alumno.curso ? [alumno.curso] : []);
}

function saldoDe(alumno) {
  const total = Math.max(0, Number(alumno.cuposTotal === undefined ? 2 : alumno.cuposTotal) || 0);
  const usados = Math.max(0, Number(alumno.cuposUsados === undefined ? 0 : alumno.cuposUsados) || 0);
  return { total, usados, restantes: Math.max(0, total - usados) };
}

// ── POST /api/alumno/recuperaciones — body: { claseId } ────────────────────
async function pedir(req, res) {
  const { claseId } = req.body || {};
  const clase = getCatalog().claseIndex.get(String(claseId || ''));
  if (!clase) return res.status(404).json({ error: 'Clase no encontrada.' });
  const data0 = await db.loadData();
  const alumno = data0.alumnos.find((a) => String(a.id) === String(req.user.id));
  if (!alumno) return res.status(403).json({ error: 'Alumno sin datos.' });
  if (!cursosDe(alumno).includes(clase.cursoId)) {
    return res.status(403).json({ error: 'Esta clase no es de tu curso.' });
  }

  const previa = await db.getRecuperacion(alumno.id, clase.id);
  if (previa && (previa.estado === 'pendiente' || previa.estado === 'aprobada')) {
    return res.status(409).json({ error: 'Ya pediste la recuperación de esta clase.' });
  }

  const saldo = saldoDe(alumno);
  if (saldo.restantes <= 0) {
    return res.status(409).json({
      error: 'No te quedan recuperaciones. Hablalo con tu profesor para que te renueve los cupos.'
    });
  }

  // consume 1 cupo y guarda la solicitud (un solo alumno afectado)
  alumno.cuposUsados = saldo.usados + 1;
  await db.saveAlumno(alumno);
  await db.setRecuperacion(alumno.id, clase.id, {
    estado: 'pendiente',
    fecha: new Date().toISOString(),
    cursoId: clase.cursoId
  });
  return res.json({
    ok: true,
    cupos: saldoDe(alumno),
    recuperacion: { claseId: clase.id, estado: 'pendiente' }
  });
}

// ── GET /api/alumno/recuperaciones — las de ESTE alumno + saldo ────────────
async function mias(req, res) {
  const data0 = await db.loadData();
  const alumno = data0.alumnos.find((a) => String(a.id) === String(req.user.id));
  if (!alumno) return res.status(404).json({ error: 'Alumno sin datos.' });
  const rows = (await db.listRecuperaciones())
    .filter((r) => String(r.alumnoId) === String(alumno.id))
    .sort((a, b) => String(b.fecha || '').localeCompare(String(a.fecha || '')));
  return res.json({ recuperaciones: rows, cupos: saldoDe(alumno) });
}

// ── GET /api/prof/recuperaciones — del alcance del docente ─────────────────
async function listarDocente(req, res) {
  const data0 = await db.loadData();
  const cursosDocente = alcance(data0, req.user);
  const catalogo = getCatalog();
  const porId = new Map(data0.alumnos.map((a) => [String(a.id), a]));
  const rows = [];
  for (const r of await db.listRecuperaciones()) {
    const alumno = porId.get(String(r.alumnoId));
    if (!alumno) continue;
    if (Array.isArray(cursosDocente) && !cursosDocente.some((c) => cursosDe(alumno).includes(c))) continue;
    const clase = catalogo.claseIndex.get(String(r.claseId));
    rows.push(Object.assign({}, r, {
      alumnoNombre: alumno.nombre_completo || alumno.usuario,
      claseTitulo: clase ? clase.titulo : r.claseId,
      cursoId: clase ? clase.cursoId : r.cursoId || ''
    }));
  }
  // pendientes primero, despues por fecha descendente
  rows.sort((a, b) => (a.estado === 'pendiente' ? -1 : 1) - (b.estado === 'pendiente' ? -1 : 1) ||
    String(b.fecha || '').localeCompare(String(a.fecha || '')));
  return res.json({ recuperaciones: rows });
}

// ── PUT /api/prof/recuperaciones — body: { alumnoId, claseId, estado, devolverCupo } ──
async function resolver(req, res) {
  const { alumnoId, claseId, estado, devolverCupo = false } = req.body || {};
  if (!['aprobada', 'rechazada'].includes(estado)) {
    return res.status(400).json({ error: 'Estado invalido (aprobada o rechazada).' });
  }
  const clase = getCatalog().claseIndex.get(String(claseId || ''));
  if (!clase) return res.status(404).json({ error: 'Clase no encontrada.' });
  const data0 = await db.loadData();
  const cursosDocente = alcance(data0, req.user);
  if (Array.isArray(cursosDocente) && !cursosDocente.includes(clase.cursoId)) {
    return res.status(403).json({ error: 'La clase no pertenece a tus cursos.' });
  }
  const alumno = data0.alumnos.find((a) => String(a.id) === String(alumnoId));
  if (!alumno) return res.status(404).json({ error: 'Alumno no encontrado.' });
  const previa = await db.getRecuperacion(alumno.id, clase.id);
  if (!previa) return res.status(404).json({ error: 'Ese alumno no pidió la recuperación de esa clase.' });

  await db.setRecuperacion(alumno.id, clase.id, Object.assign({}, previa, {
    estado,
    resueltoPor: String(req.user.nombre_completo || req.user.nombre || ''),
    resueltoEl: new Date().toISOString()
  }));

  // devolucion de cupo: la decide el docente al rechazar (no es automatica)
  let cupos = saldoDe(alumno);
  if (devolverCupo && estado === 'rechazada' && cupos.usados > 0) {
    alumno.cuposUsados = cupos.usados - 1;
    await db.saveAlumno(alumno);
    cupos = saldoDe(alumno);
  }
  return res.json({ ok: true, cupos });
}

// ── POST /api/prof/alumnos/:id/cupos — renovar cupos (suma al total) ───────
async function renovar(req, res) {
  const data0 = await db.loadData();
  const cursosDocente = alcance(data0, req.user);
  const alumno = data0.alumnos.find((a) => String(a.id) === String(req.params.id));
  if (!alumno) return res.status(404).json({ error: 'Alumno no encontrado.' });
  if (Array.isArray(cursosDocente) && !cursosDocente.some((c) => cursosDe(alumno).includes(c))) {
    return res.status(403).json({ error: 'El alumno no es de tus cursos.' });
  }
  const suma = Number((req.body || {}).suma === undefined ? 1 : (req.body || {}).suma);
  if (!Number.isInteger(suma) || suma < 1 || suma > 10) {
    return res.status(400).json({ error: 'La renovación tiene que ser entre 1 y 10 cupos.' });
  }
  alumno.cuposTotal = (Number(alumno.cuposTotal === undefined ? 2 : alumno.cuposTotal) || 0) + suma;
  await db.saveAlumno(alumno);
  return res.json({ ok: true, cupos: saldoDe(alumno) });
}

module.exports = { pedir, mias, listarDocente, resolver, renovar };
