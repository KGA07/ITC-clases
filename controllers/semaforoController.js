'use strict';
/*
 * semaforoController.js — M2: semaforo de estado y alertas tempranas.
 *
 * Cada alumno del alcance del docente sale con un color y los MOTIVOS:
 *   Rojo      — mas de 10 dias sin ningun ingreso al aula, o practica CLAVE
 *               vencida sin entregar.
 *   Amarillo  — 5-10 dias sin entrar, practica (no clave) vencida sin
 *               entregar, o ausente en la ultima clase habilitada.
 *   Verde     — sin disparadores.
 *
 * Las reglas son ajustables a mano: los UMBRALES estan arriba de todo.
 */

const db = require('../data/db');
const catalog = require('../data/catalog');

const DIAS_ROJO = 10;   // mas de 10 dias sin ingreso -> rojo
const DIAS_AMARILLO = 5; // 5 a 10 dias -> amarillo
const DIA_MS = 24 * 3600 * 1000;

function cursosDe(x) {
  const arr = Array.isArray(x.cursos) ? x.cursos.map(String).filter(Boolean) : [];
  if (!arr.length && x.curso) return [String(x.curso)];
  return arr;
}

// alcance del docente: null = todos (admin), array = sus cursos
function alcance(data, user) {
  if (!user || user.tipo === 'admin') return null;
  const u = (data.users || []).find((x) => String(x.id) === String(user.id) && x.tipo === 'profesor');
  if (!u) return [];
  return cursosDe(u);
}

// fecha de hoy YYYY-MM-DD en Argentina (misma zona que los recordatorios)
function hoyBsAs() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

async function listar(req, res) {
  const data = await db.loadData();
  const perm = alcance(data, req.user);
  let alumnos = data.alumnos || [];
  if (Array.isArray(perm)) alumnos = alumnos.filter((a) => cursosDe(a).some((c) => perm.includes(c)));

  const hoy = hoyBsAs();
  const entregas = await db.listEntregas();
  const practicas = await db.listPracticas();
  const hab = data.habilitaciones || {};
  const asis = data.asistencia || {};

  // clases habilitadas por curso -> [{ claseId, fecha }] (para "ultima clase")
  const clasesHabilitadas = {};
  for (const [clave, h] of Object.entries(hab)) {
    if (!h || !h.fecha) continue;
    const i = String(clave).indexOf('::');
    if (i < 0) continue;
    const cursoId = String(clave).slice(0, i);
    const claseId = String(clave).slice(i + 2);
    (clasesHabilitadas[cursoId] = clasesHabilitadas[cursoId] || []).push({ claseId, fecha: h.fecha });
  }
  const ultimaClaseDe = (cursoId) => (clasesHabilitadas[cursoId] || [])
    .sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)))[0] || null;

  // practicas vencidas por clase (fechaLimite < hoy)
  const vencidasPorClase = new Map();
  for (const p of practicas) {
    if (!p.fechaLimite || String(p.fechaLimite) >= hoy) continue;
    const arr = vencidasPorClase.get(String(p.claseId)) || [];
    arr.push(p);
    vencidasPorClase.set(String(p.claseId), arr);
  }

  const salida = [];
  for (const a of alumnos) {
    const motivos = [];
    const nombre = a.nombre_completo || a.usuario || a.id;

    // 1) dias sin ingreso al aula
    const last = await db.getLastIngreso(a.id);
    if (!last) {
      motivos.push({ nivel: 'amarillo', texto: 'Sin ingresos registrados al aula.' });
    } else {
      const dias = Math.floor((Date.now() - new Date(last).getTime()) / DIA_MS);
      if (dias > DIAS_ROJO) motivos.push({ nivel: 'rojo', texto: `${dias} días sin ingresar al aula (último ingreso ${last.slice(0, 10)}).` });
      else if (dias >= DIAS_AMARILLO) motivos.push({ nivel: 'amarillo', texto: `${dias} días sin ingresar al aula.` });
    }

    // 2) practicas vencidas sin entregar (clave -> rojo, resto -> amarillo)
    const entregasDeAl = new Set(entregas.filter((e) => String(e.alumnoId) === String(a.id)).map((e) => String(e.practicaId)));
    const cursosAl = cursosDe(a);
    for (const [claseId, ps] of vencidasPorClase) {
      const clase = catalog.getClase(claseId);
      if (!clase || !cursosAl.includes(String(clase.cursoId))) continue;
      for (const p of ps) {
        if (entregasDeAl.has(String(p.id))) continue;
        if (p.clave) motivos.push({ nivel: 'rojo', texto: `Práctica CLAVE vencida sin entregar: ${p.nombre || p.id} (${String(p.fechaLimite)}).` });
        else motivos.push({ nivel: 'amarillo', texto: `Práctica vencida sin entregar: ${p.nombre || p.id} (${String(p.fechaLimite)}).` });
      }
    }

    // 3) ausente en la ultima clase habilitada de su curso
    for (const c of cursosAl) {
      const ult = ultimaClaseDe(c);
      if (!ult) continue;
      const marca = asis[ult.claseId] && asis[ult.claseId][a.id];
      if (marca && marca.estado === 'ausente') {
        motivos.push({ nivel: 'amarillo', texto: 'Ausente en la última clase habilitada del curso.' });
        break; // el motivo alcanza, no lo repetimos por curso
      }
    }

    const color = motivos.some((m) => m.nivel === 'rojo') ? 'rojo' : (motivos.length ? 'amarillo' : 'verde');
    salida.push({
      alumnoId: a.id,
      nombre,
      usuario: a.usuario || '',
      email: a.email || '',
      telefono: a.telefono || '',
      cursos: cursosAl,
      color,
      motivos: motivos.map((m) => m.texto),
      ultimoIngreso: last || null
    });
  }
  // rojos primero
  const orden = { rojo: 0, amarillo: 1, verde: 2 };
  salida.sort((x, y) => orden[x.color] - orden[y.color] || String(x.nombre).localeCompare(String(y.nombre)));
  return res.json({ semaforo: salida, generadoEl: new Date().toISOString() });
}

module.exports = { listar };
