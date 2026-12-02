'use strict';
/*
 * entregasController.js — Entregas de trabajos del alumno.
 *
 * El alumno entrega un trabajo (archivo hasta ~6 MB o un enlace) dentro de
 * una clase habilitada; el docente lo ve desde su panel, lo descarga, pone
 * nota y devolucion; el alumno ve su correccion en la clase.
 *
 * Modelo de datos (filas por entidad, igual que p:/pd:):
 *   et:<claseId|id>  metadata liviana { id, claseId, alumnoId, tipo, ... }
 *   ed:<id>          contenido del archivo en base64 { d }
 *   seq:entregas     contador de ids
 *
 * Reglas de visibilidad (reutilizadas de practicasController): el alumno
 * entrega solo en clases de su curso, habilitadas y sin marca de ausente.
 * Los archivos viajan en base64 dentro del JSON (express.json 12mb, tope de
 * 8 MB de base64 = ~6 MB de archivo real): es el "peso limitado" pedido.
 */

const db = require('../data/db');
const { getCatalog } = require('../data/catalog');

const MAX_B64 = 8 * 1024 * 1024; // ~6 MB de archivo (base64 agrega ~33%)
const MAX_NOMBRE = 180;
const MAX_DEVOLUCION = 4000;

// extensiones que se pueden abrir en el visor (inline); el resto descarga
const INLINE = new Set([
  '.html', '.htm', '.pdf', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.txt'
]);

function extDe(nombre) {
  const m = /\.[a-z0-9]+$/i.exec(String(nombre || '').split('?')[0]);
  return m ? m[0].toLowerCase() : '';
}

function nombreSeguro(nombre) {
  return String(nombre || '').replace(/[\\/:*?"<>|\r\n]/g, '_').trim().slice(0, MAX_NOMBRE);
}

// alcance del docente: admin ve todos (null); profesor ve solo sus cursos
function alcance(data, user) {
  if (user.tipo === 'admin') return null;
  const u = data.users.find((x) => String(x.id) === String(user.id));
  if (!u) return [];
  if (Array.isArray(u.cursos) && u.cursos.length) return u.cursos.slice();
  return u.curso ? [u.curso] : [];
}

function claseDe(id) {
  return getCatalog().claseIndex.get(String(id || '')) || null;
}

// mismas reglas de acceso que practicasController.archivo (lado alumno)
function validarAlumnoEnClase(data0, alumno, clase) {
  const cursosAl = (Array.isArray(alumno.cursos) && alumno.cursos.length)
    ? alumno.cursos
    : (alumno.curso ? [alumno.curso] : []);
  if (!cursosAl.includes(clase.cursoId)) {
    return 'Esta clase no es de tu curso.';
  }
  const hab = data0.habilitaciones || {};
  if (!hab[`${clase.cursoId}::${clase.id}`]) {
    return 'La clase todavia no esta habilitada.';
  }
  const marca = (data0.asistencia[clase.id] || {})[alumno.id];
  if (marca && marca.estado === 'ausente') {
    return 'Presentaste ausencia el dia de esta clase.';
  }
  return '';
}

function fechaLimiteVencida(meta) {
  if (!meta || !meta.fechaLimite) return false;
  const f = new Date(String(meta.fechaLimite) + 'T23:59:59');
  if (isNaN(f.getTime())) return false;
  return Date.now() > f.getTime();
}

// ── POST /api/alumno/entregas ──────────────────────────────────────────────
// body: { claseId, practicaId?, tipo: 'archivo'|'enlace', nombre?, mime?,
//         data? (base64), enlace? }
async function entregar(req, res) {
  const { claseId, practicaId, tipo = 'archivo', nombre, mime = '', data, enlace } = req.body || {};
  const clase = claseDe(claseId);
  if (!clase) return res.status(404).json({ error: 'Clase no encontrada.' });
  const data0 = await db.loadData();
  const alumno = data0.alumnos.find((a) => String(a.id) === String(req.user.id));
  if (!alumno) return res.status(403).json({ error: 'Alumno sin datos.' });
  const denegado = validarAlumnoEnClase(data0, alumno, clase);
  if (denegado) return res.status(403).json({ error: denegado });

  // si responde una practica del docente: debe existir y ser de esta clase
  let practica = null;
  if (practicaId) {
    practica = await db.getPractica(String(practicaId));
    if (!practica || String(practica.claseId) !== String(clase.id)) {
      return res.status(400).json({ error: 'La practica indicada no corresponde a esta clase.' });
    }
    if (fechaLimiteVencida(practica)) {
      return res.status(403).json({
        error: `La entrega vencio el ${practica.fechaLimite}. Conversalo con tu profesor.`
      });
    }
  }

  const base = {
    alumnoId: String(alumno.id),
    alumnoNombre: String(alumno.nombre_completo || ''),
    practicaId: practica ? String(practica.id) : null,
    practicaNombre: practica ? practica.nombre : null,
    fechaLimite: practica ? (practica.fechaLimite || null) : null,
    estado: 'entregada',
    nota: null,
    devolucion: '',
    creado: new Date().toISOString()
  };

  if (String(tipo) === 'enlace') {
    const url = String(enlace || '').trim();
    if (!/^https?:\/\/\S+\.\S+/i.test(url) || url.length > 900) {
      return res.status(400).json({ error: 'El enlace no parece valido (tiene que empezar con http o https).' });
    }
    const id = await db.addEntrega(clase.id, Object.assign(base, {
      tipo: 'enlace',
      enlace: url
    }), null);
    return res.json({ ok: true, entrega: { id, claseId: clase.id, tipo: 'enlace', enlace: url, estado: 'entregada' } });
  }

  // tipo archivo (default)
  const limpio = nombreSeguro(nombre);
  if (!limpio) return res.status(400).json({ error: 'Falta el nombre del archivo.' });
  if (typeof data !== 'string' || data.length < 8) {
    return res.status(400).json({ error: 'Falta el contenido del archivo.' });
  }
  if (data.length > MAX_B64) {
    return res.status(413).json({ error: 'El archivo supera el limite de 6 MB.' });
  }
  const id = await db.addEntrega(clase.id, Object.assign(base, {
    tipo: 'archivo',
    nombre: limpio,
    mime: String(mime || '').slice(0, 120) || null,
    size: Math.floor((data.length * 3) / 4)
  }), data);
  return res.json({ ok: true, entrega: { id, claseId: clase.id, tipo: 'archivo', nombre: limpio, estado: 'entregada' } });
}

// ── GET /api/alumno/entregas (?clase=) — metadata de SUS entregas ──────────
async function mias(req, res) {
  const data0 = await db.loadData();
  const alumno = data0.alumnos.find((a) => String(a.id) === String(req.user.id));
  if (!alumno) return res.status(404).json({ error: 'Alumno sin datos.' });
  let rows = (await db.listEntregas()).filter((e) => String(e.alumnoId) === String(alumno.id));
  const clase = String(req.query.clase || '');
  if (clase) rows = rows.filter((e) => String(e.claseId) === clase);
  return res.json({ entregas: rows });
}

// ── GET /api/prof/entregas (?curso= | ?clase=) — para el panel docente ─────
function entregasEnAlcance(rows, cursos) {
  const catalogo = getCatalog();
  const out = [];
  for (const e of rows) {
    const clase = catalogo.claseIndex.get(String(e.claseId));
    if (!clase) continue; // la clase salio del catalogo: entrega oculta
    if (Array.isArray(cursos) && !cursos.includes(clase.cursoId)) continue;
    out.push(Object.assign({}, e, { claseTitulo: clase.titulo, cursoId: clase.cursoId }));
  }
  return out;
}

async function listarDocente(req, res) {
  const data0 = await db.loadData();
  const cursosDocente = alcance(data0, req.user);
  let rows = entregasEnAlcance(await db.listEntregas(), cursosDocente);
  const curso = String(req.query.curso || '');
  if (curso) rows = rows.filter((e) => e.cursoId === curso);
  const clase = String(req.query.clase || '');
  if (clase) rows = rows.filter((e) => String(e.claseId) === clase);
  rows.sort((a, b) => String(b.creado || '').localeCompare(String(a.creado || '')));
  return res.json({ entregas: rows });
}

// ── GET /api/entregas/:id/file (?dl=1) — dual-auth ────────────────────────
// El alumno solo baja SUS entregas; el docente las de su alcance.
async function archivo(req, res) {
  const id = String(req.params.id || '');
  const entrega = await db.getEntrega(id);
  if (!entrega) return res.status(404).json({ error: 'Entrega no encontrada.' });
  const clase = claseDe(entrega.claseId);
  if (!clase) return res.status(404).json({ error: 'La clase de esta entrega ya no existe.' });
  const data0 = await db.loadData();

  if (req.user.tipo === 'alumno') {
    if (String(entrega.alumnoId) !== String(req.user.id)) {
      return res.status(403).json({ error: 'Esa entrega no es tuya.' });
    }
  } else {
    const cursosDocente = alcance(data0, req.user);
    if (Array.isArray(cursosDocente) && !cursosDocente.includes(clase.cursoId)) {
      return res.status(403).json({ error: 'La clase no pertenece a tus cursos.' });
    }
  }

  const b64 = await db.getEntregaData(id);
  if (!b64) return res.status(410).json({ error: 'Esta entrega no tiene archivo (es un enlace).' });
  const buf = Buffer.from(b64, 'base64');
  const ext = extDe(entrega.nombre);
  const dl = req.query.dl === '1';
  let mime = entrega.mime || 'application/octet-stream';
  if (ext === '.html' || ext === '.htm') {
    mime = (mime.split(';')[0] || 'text/html') + '; charset=utf-8';
  }
  res.set('Content-Type', mime);
  res.set('Cache-Control', 'private, no-store');
  res.set('X-Content-Type-Options', 'nosniff');
  const disp = `filename*=UTF-8''${encodeURIComponent(entrega.nombre || 'entrega')}`;
  res.set('Content-Disposition', dl || !INLINE.has(ext) ? `attachment; ${disp}` : `inline; ${disp}`);
  return res.status(200).send(buf);
}

// ── PUT /api/prof/entregas/:id — nota (0-10) + devolucion ──────────────────
async function corregir(req, res) {
  const id = String(req.params.id || '');
  const entrega = await db.getEntrega(id);
  if (!entrega) return res.status(404).json({ error: 'Entrega no encontrada.' });
  const clase = claseDe(entrega.claseId);
  if (!clase) return res.status(404).json({ error: 'La clase de esta entrega ya no existe.' });
  const data0 = await db.loadData();
  const cursosDocente = alcance(data0, req.user);
  if (Array.isArray(cursosDocente) && !cursosDocente.includes(clase.cursoId)) {
    return res.status(403).json({ error: 'La clase no pertenece a tus cursos.' });
  }
  const { nota, devolucion = '' } = req.body || {};
  const n = Number(nota);
  if (nota !== null && nota !== undefined && nota !== '' && (!Number.isFinite(n) || n < 0 || n > 10)) {
    return res.status(400).json({ error: 'La nota tiene que ser un numero entre 0 y 10.' });
  }
  const texto = String(devolucion || '').slice(0, MAX_DEVOLUCION);
  const meta = Object.assign({}, entrega, {
    estado: 'corregida',
    nota: (nota === null || nota === undefined || nota === '') ? null : Math.round(n * 10) / 10,
    devolucion: texto,
    corregidaPor: String(req.user.nombre_completo || req.user.nombre || ''),
    corregidaEl: new Date().toISOString()
  });
  const ok = await db.saveEntrega(id, meta);
  if (!ok) return res.status(500).json({ error: 'No se pudo guardar la correccion.' });
  return res.json({ ok: true, entrega: {
    id, estado: meta.estado, nota: meta.nota, devolucion: meta.devolucion
  } });
}

// ── DELETE /api/prof/entregas/:id — moderacion ─────────────────────────────
async function borrar(req, res) {
  const id = String(req.params.id || '');
  const entrega = await db.getEntrega(id);
  if (!entrega) return res.status(404).json({ error: 'Entrega no encontrada.' });
  const clase = claseDe(entrega.claseId);
  if (!clase) return res.status(404).json({ error: 'La clase de esta entrega ya no existe.' });
  const data0 = await db.loadData();
  const cursosDocente = alcance(data0, req.user);
  if (Array.isArray(cursosDocente) && !cursosDocente.includes(clase.cursoId)) {
    return res.status(403).json({ error: 'La clase no pertenece a tus cursos.' });
  }
  await db.removeEntrega(id);
  return res.json({ ok: true });
}

module.exports = { entregar, mias, listarDocente, archivo, corregir, borrar };
