'use strict';
/* E2E de las etiquetas NUEVO / ACTUALIZADO (Ola 2) contra el server local (3010).
   Uso: arrancar el server con PORT=3010 (sin db.json) y correr
   `node tools/e2e-avisos.js`.
   1 unit del calculo (lib/avisos.js) con datos de sintesis
   -> 2 docente de prueba habilita la clase 1
   -> 3 alumno de prueba la ve en su catalogo con nuevo=true
   -> 4 marca la clase como vista -> nuevo=false
   -> 5 material sin fecha de modificacion -> actualizado siempre false
   Limpia alumno y docente de prueba al final. */
const path = require('path');
process.chdir(path.join(__dirname, '..'));
const BASE = 'http://localhost:3010/api';
const avisos = require('../lib/avisos');
let fallos = 0;
const ok = (n, c, extra = '') => {
  console.log((c ? '  OK ' : 'FAIL ') + n + (extra ? ' — ' + extra : ''));
  if (!c) fallos++;
};
const j = (r) => r.json().catch(() => ({}));

// ── 1) unit del calculo con datos de sintesis ────────────────────────────────
const AHORA = '2026-12-07T15:00:00Z';
let r1 = avisos.calcular({ fh: '2026-12-05', archivos: [] }, { ahora: AHORA });
ok('unit: clase habilitada hace 2 dias sin ver = NUEVO', r1.nuevo === true && r1.actualizado === false, JSON.stringify(r1));
r1 = avisos.calcular({ fh: '2026-12-05', archivos: [] }, { ahora: AHORA, vista: '2026-12-06T10:00:00Z' });
ok('unit: clase nueva ya vista = sin NUEVO', r1.nuevo === false, JSON.stringify(r1));
r1 = avisos.calcular({ fh: '2026-11-01', archivos: [] }, { ahora: AHORA });
ok('unit: clase habilitada hace mas de 7 dias = sin NUEVO', r1.nuevo === false, JSON.stringify(r1));
r1 = avisos.calcular(
  { fh: '2026-11-01', archivos: [{ modificado: '2026-12-06T18:00:00Z' }] },
  { ahora: AHORA, vista: '2026-12-03T10:00:00Z' }
);
ok('unit: archivo modificado DESPUES de la vista = ACTUALIZADO', r1.actualizado === true, JSON.stringify(r1));
r1 = avisos.calcular(
  { fh: '2026-11-01', archivos: [{ modificado: '2026-12-01T18:00:00Z' }] },
  { ahora: AHORA, vista: '2026-12-03T10:00:00Z' }
);
ok('unit: archivo modificado ANTES de la vista = sin ACTUALIZADO', r1.actualizado === false, JSON.stringify(r1));
r1 = avisos.calcular(
  { fh: '2026-11-01', archivos: [{ sin: 'fecha' }] },
  { ahora: AHORA, vista: '2026-12-03T10:00:00Z' }
);
ok('unit: catalogo sin modificado = sin ACTUALIZADO (sin romper nada)', r1.actualizado === false, JSON.stringify(r1));
r1 = avisos.calcular({ fh: '2026-12-05', archivos: [] }, { ahora: 'basura' });
ok('unit: ahora invalido = false en todo (defensivo)', r1.nuevo === false && r1.actualizado === false, JSON.stringify(r1));

(async () => {
  // ── 2) flujo API real ────────────────────────────────────────────────────────
  let r;
  r = await fetch(BASE + '/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nombre: 'admin', password: 'admin123' }) });
  const tAdmin = (await j(r)).token;
  const H = { Authorization: 'Bearer ' + tAdmin, 'Content-Type': 'application/json' };

  // docente de prueba (habilitar exige docente con curso)
  r = await fetch(BASE + '/docentes', { headers: { Authorization: 'Bearer ' + tAdmin } });
  for (const u of (await j(r)).docentes || []) {
    if (u.usuario === 'prof.test') await fetch(BASE + '/docentes/' + u.id, { method: 'DELETE', headers: { Authorization: 'Bearer ' + tAdmin } });
  }
  r = await fetch(BASE + '/docentes', { method: 'POST', headers: H, body: JSON.stringify({ nombre: 'prof.test', nombre_completo: 'Docente Prueba', password: 'test123', cursos: ['asistente-administrativo'] }) });
  ok('docente de prueba creado', r.ok, String(r.status));
  r = await fetch(BASE + '/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nombre: 'prof.test', password: 'test123' }) });
  const tDoc = (await j(r)).token;
  const HD = { Authorization: 'Bearer ' + tDoc, 'Content-Type': 'application/json' };

  // clase 1 del curso + sus fids
  r = await fetch(BASE + '/catalogo', { headers: { Authorization: 'Bearer ' + tDoc } });
  const cur = ((await j(r)).capacitaciones || []).find((c) => c.id === 'asistente-administrativo') || ((await j(r)).capacitaciones || [])[0];
  let clase1 = null;
  for (const m of cur.modulos || []) for (const cl of m.clases || []) { if (cl && cl.id && !clase1) clase1 = cl; }
  r = await fetch(BASE + '/clase/' + encodeURIComponent(clase1.id), { headers: { Authorization: 'Bearer ' + tDoc } });
  const claseDet = (await j(r)).clase || {};
  const fids = (claseDet.archivos || []).map((f) => f.fid).filter(Boolean);

  // habilitar HOY la clase (fecha fresca = NUEVO)
  r = await fetch(BASE + '/prof/habilitacion', { method: 'PUT', headers: HD, body: JSON.stringify({ claseId: clase1.id, habilitada: true }) });
  ok('clase habilitada hoy', r.ok, String(r.status));

  // alumno de prueba con permisos de esa clase
  r = await fetch(BASE + '/alumnos', { headers: { Authorization: 'Bearer ' + tDoc } });
  for (const a of (await j(r)).alumnos || []) {
    if (a.usuario === 'prueba.avisos') await fetch(BASE + '/alumnos/' + a.id, { method: 'DELETE', headers: { Authorization: 'Bearer ' + tDoc } });
  }
  r = await fetch(BASE + '/alumnos', { method: 'POST', headers: HD, body: JSON.stringify({ nombre_completo: 'Prueba Avisos', usuario: 'prueba.avisos', password: 'prueba123', cursos: ['asistente-administrativo'], permisos: fids }) });
  ok('alumno de prueba creado', r.ok, String(r.status));
  const alId = ((await j(r)).alumno || {}).id;
  r = await fetch(BASE + '/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nombre: 'prueba.avisos', password: 'prueba123' }) });
  const tAl = (await j(r)).token;

  // clase recien habilitada y no vista = NUEVO
  r = await fetch(BASE + '/alumno/catalogo', { headers: { Authorization: 'Bearer ' + tAl } });
  const cat1 = await j(r);
  const buscar = (cat) => {
    for (const c of cat.cursos || cat.capacitaciones || []) {
      for (const m of c.modulos || []) {
        for (const cl of m.clases || []) if (String(cl.id) === String(clase1.id)) return cl;
      }
    }
    return null;
  };
  const cl1 = buscar(cat1);
  ok('clase visible en el catalogo del alumno', !!cl1);
  ok('clase recien habilitada sin ver = nuevo true', cl1 && cl1.nuevo === true, 'nuevo=' + (cl1 && cl1.nuevo));
  ok('catalogo sin modificado = actualizado false', cl1 && cl1.actualizado === false, 'actualizado=' + (cl1 && cl1.actualizado));

  // marca la clase como vista -> NUEVO desaparece
  r = await fetch(BASE + '/alumno/progreso', { method: 'PUT', headers: { Authorization: 'Bearer ' + tAl, 'Content-Type': 'application/json' }, body: JSON.stringify({ claseId: clase1.id, visto: true }) });
  ok('alumno marca la clase como vista', r.ok, String(r.status));
  r = await fetch(BASE + '/alumno/catalogo', { headers: { Authorization: 'Bearer ' + tAl } });
  const cl2 = buscar(await j(r));
  ok('despues de verla: nuevo false', cl2 && cl2.nuevo === false, 'nuevo=' + (cl2 && cl2.nuevo));

  // limpieza
  if (alId) await fetch(BASE + '/alumnos/' + alId, { method: 'DELETE', headers: { Authorization: 'Bearer ' + tAdmin } });
  r = await fetch(BASE + '/docentes', { headers: { Authorization: 'Bearer ' + tAdmin } });
  for (const u of (await j(r)).docentes || []) {
    if (u.usuario === 'prof.test') await fetch(BASE + '/docentes/' + u.id, { method: 'DELETE', headers: { Authorization: 'Bearer ' + tAdmin } });
  }
  await fetch(BASE + '/prof/habilitacion', { method: 'PUT', headers: HD, body: JSON.stringify({ claseId: clase1.id, habilitada: false }) });
  console.log(fallos ? 'FALLOS: ' + fallos : 'TODO OK');
  process.exit(fallos ? 1 : 0);
})().catch((e) => { console.error('ERROR FATAL:', e.message); process.exit(2); });
