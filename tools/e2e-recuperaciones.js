'use strict';
/* E2E de recuperaciones con cupos (M4) contra el server local (puerto 3010).
   Uso: arrancar el server con PORT=3010 y correr `node tools/e2e-recuperaciones.js`.
   Crea docente y alumno de prueba, marca al alumno AUSENTE en la clase para que
   quede bloqueada, y prueba: pedir (consume cupo), duplicado rechazado,
   aprobar, rechazar sin/devolviendo cupo, agotar cupos, renovar, alcance. */
const BASE = 'http://localhost:3010/api';
let fallos = 0;
const ok = (n, c, extra = '') => {
  console.log((c ? '  OK ' : 'FAIL ') + n + (extra ? ' — ' + extra : ''));
  if (!c) fallos++;
};
const j = (r) => r.json().catch(() => ({}));

(async () => {
  let r;
  // 0) admin + docente de prueba
  r = await fetch(BASE + '/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nombre: 'admin', password: 'admin123' }) });
  const tAdmin = (await j(r)).token;
  r = await fetch(BASE + '/docentes', { headers: { Authorization: 'Bearer ' + tAdmin } });
  for (const u of (await j(r)).docentes || []) {
    if (u.nombre === 'prof.test') await fetch(BASE + '/docentes/' + u.id, { method: 'DELETE', headers: { Authorization: 'Bearer ' + tAdmin } });
  }
  r = await fetch(BASE + '/docentes', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tAdmin }, body: JSON.stringify({ nombre: 'prof.test', nombre_completo: 'Docente Prueba', password: 'test123', cursos: ['asistente-administrativo'] }) });
  ok('admin crea docente de prueba', r.ok, String(r.status));
  r = await fetch(BASE + '/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nombre: 'prof.test', password: 'test123' }) });
  const tDoc = (await j(r)).token;
  ok('login docente', r.ok, String(r.status));

  // clase 1 del curso + fids
  r = await fetch(BASE + '/catalogo', { headers: { Authorization: 'Bearer ' + tDoc } });
  const cur = ((await j(r)).capacitaciones || []).find((c) => c.id === 'asistente-administrativo');
  const clase1 = cur.modulos[0].clases[0];
  r = await fetch(BASE + '/clase/' + encodeURIComponent(clase1.id), { headers: { Authorization: 'Bearer ' + tDoc } });
  const fids = ((await j(r)).clase || {}).archivos.map((f) => f.fid);
  ok('clase y fids', fids.length > 0, fids.length + ' fids');

  // habilita la clase (para que el motivo de bloqueo sea la ausencia, no el candado del docente)
  r = await fetch(BASE + '/prof/habilitacion', { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tDoc }, body: JSON.stringify({ claseId: clase1.id, habilitada: true }) });
  ok('docente habilita la clase', r.ok, String(r.status));

  // alumno de prueba con 2 cupos (default)
  r = await fetch(BASE + '/alumnos', { headers: { Authorization: 'Bearer ' + tDoc } });
  for (const a of (await j(r)).alumnos || []) {
    if (a.usuario === 'prueba.recup') await fetch(BASE + '/alumnos/' + a.id, { method: 'DELETE', headers: { Authorization: 'Bearer ' + tDoc } });
  }
  r = await fetch(BASE + '/alumnos', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tDoc }, body: JSON.stringify({ nombre_completo: 'Prueba Recup', usuario: 'prueba.recup', password: 'recup123', cursos: ['asistente-administrativo'], permisos: fids }) });
  ok('crear alumno', r.ok, String(r.status));
  const alId = ((await j(r)).alumno || {}).id;
  r = await fetch(BASE + '/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nombre: 'prueba.recup', password: 'recup123' }) });
  const tAl = (await j(r)).token;
  ok('login alumno', r.ok, String(r.status));

  // marca AUSENTE en la clase -> queda bloqueada con motivo de ausencia
  r = await fetch(BASE + '/prof/asistencia', { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tDoc }, body: JSON.stringify({ claseId: clase1.id, alumnoId: alId, estado: 'ausente' }) });
  ok('docente marca ausente', r.ok, String(r.status));

  // el catálogo trae cupos y el motivo de ausencia
  r = await fetch(BASE + '/alumno/catalogo', { headers: { Authorization: 'Bearer ' + tAl } });
  let d = await r.json();
  ok('catalogo trae cupos 2/0', d.cupos && d.cupos.total === 2 && d.cupos.usados === 0 && d.cupos.restantes === 2, JSON.stringify(d.cupos));
  const clVista = (d.cursos.find((c) => c.id === 'asistente-administrativo').modulos[0].clases.find((c) => c.id === clase1.id)) || {};
  ok('clase bloqueada por ausencia', clVista.bloqueada && /ausente/i.test(clVista.motivo || ''), (clVista.motivo || '').slice(0, 60));

  // 1) pide recuperacion -> consume 1 cupo
  r = await fetch(BASE + '/alumno/recuperaciones', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tAl }, body: JSON.stringify({ claseId: clase1.id }) });
  d = await j(r);
  ok('pedir recuperacion (quedan 1/2)', r.ok && d.cupos && d.cupos.restantes === 1 && d.cupos.total === 2, JSON.stringify(d.cupos || d.error));

  // 2) duplicado rechazado
  r = await fetch(BASE + '/alumno/recuperaciones', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tAl }, body: JSON.stringify({ claseId: clase1.id }) });
  ok('duplicado rechazado 409', r.status === 409, String(r.status));

  // 3) el docente la ve pendiente
  r = await fetch(BASE + '/prof/recuperaciones', { headers: { Authorization: 'Bearer ' + tDoc } });
  d = await j(r);
  ok('docente ve pendiente', (d.recuperaciones || []).some((x) => x.estado === 'pendiente' && String(x.alumnoId) === String(alId)), (d.recuperaciones || []).length + ' filas');

  // 4) rechaza sin devolver cupo -> sigue 1/2
  r = await fetch(BASE + '/prof/recuperaciones', { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tDoc }, body: JSON.stringify({ alumnoId: alId, claseId: clase1.id, estado: 'rechazada', devolverCupo: false }) });
  d = await j(r);
  ok('rechazar sin devolver (sigue 1/2)', r.ok && d.cupos && d.cupos.restantes === 1, JSON.stringify(d.cupos || d.error));

  // 5) puede pedir de nuevo la clase rechazada (reescribe la fila, consume cupo) -> 0/2
  r = await fetch(BASE + '/alumno/recuperaciones', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tAl }, body: JSON.stringify({ claseId: clase1.id }) });
  d = await j(r);
  ok('re-pedir tras rechazo (quedan 0/2)', r.ok && d.cupos && d.cupos.restantes === 0, JSON.stringify(d.cupos || d.error));

  // 6) sin cupos: otra clase de la misma lista, rechazado con mensaje claro
  r = await fetch(BASE + '/alumno/recuperaciones', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tAl }, body: JSON.stringify({ claseId: cur.modulos[0].clases[1].id }) });
  d = await j(r);
  ok('sin cupos rechazado', r.status === 409 && /Hablalo|renueve/i.test(d.error || ''), d.error || '');

  // 7) docente renueva cupos (+1) -> 1/3
  r = await fetch(BASE + '/prof/alumnos/' + alId + '/cupos', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tDoc }, body: JSON.stringify({ suma: 1 }) });
  d = await j(r);
  ok('renovar cupos (1/3)', r.ok && d.cupos && d.cupos.total === 3 && d.cupos.restantes === 1, JSON.stringify(d.cupos || d.error));

  // 8) rechaza devolviendo el cupo -> vuelve a 2/3
  r = await fetch(BASE + '/prof/recuperaciones', { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tDoc }, body: JSON.stringify({ alumnoId: alId, claseId: clase1.id, estado: 'rechazada', devolverCupo: true }) });
  d = await j(r);
  ok('rechazar + devolver cupo (2/3)', r.ok && d.cupos && d.cupos.restantes === 2 && d.cupos.total === 3, JSON.stringify(d.cupos || d.error));

  // 9) aprobar -> el alumno la ve aprobada
  r = await fetch(BASE + '/alumno/recuperaciones', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tAl }, body: JSON.stringify({ claseId: clase1.id }) });
  ok('re-pedir (1/3)', r.ok, String(r.status));
  r = await fetch(BASE + '/prof/recuperaciones', { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tDoc }, body: JSON.stringify({ alumnoId: alId, claseId: clase1.id, estado: 'aprobada' }) });
  ok('docente aprueba', r.ok, String(r.status));
  r = await fetch(BASE + '/alumno/recuperaciones', { headers: { Authorization: 'Bearer ' + tAl } });
  d = await j(r);
  const mia = (d.recuperaciones || []).find((x) => x.claseId === clase1.id);
  ok('alumno ve aprobada', mia && mia.estado === 'aprobada' && mia.resueltoPor, JSON.stringify(mia || {}).slice(0, 140));

  // 10) duplicado de una aprobada rechazado
  r = await fetch(BASE + '/alumno/recuperaciones', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tAl }, body: JSON.stringify({ claseId: clase1.id }) });
  ok('aprobada no se re-pide (409)', r.status === 409, String(r.status));

  // 11) validaciones: suma invalida y estado invalido
  r = await fetch(BASE + '/prof/alumnos/' + alId + '/cupos', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tDoc }, body: JSON.stringify({ suma: 99 }) });
  ok('suma 99 rechazada', r.status === 400, String(r.status));
  r = await fetch(BASE + '/prof/recuperaciones', { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tDoc }, body: JSON.stringify({ alumnoId: alId, claseId: clase1.id, estado: 'quizas' }) });
  ok('estado invalido rechazado', r.status === 400, String(r.status));

  // cleanup
  for (const x of (await j(await fetch(BASE + '/prof/recuperaciones', { headers: { Authorization: 'Bearer ' + tDoc } }))).recuperaciones || []) {
    if (String(x.alumnoId) === String(alId)) {
      // no hay DELETE de rec: el borrado del alumno alcanza para la prueba local
    }
  }
  if (alId) await fetch(BASE + '/alumnos/' + alId, { method: 'DELETE', headers: { Authorization: 'Bearer ' + tDoc } });
  r = await fetch(BASE + '/docentes', { headers: { Authorization: 'Bearer ' + tAdmin } });
  for (const u of (await j(r)).docentes || []) {
    if (u.usuario === 'prof.test') await fetch(BASE + '/docentes/' + u.id, { method: 'DELETE', headers: { Authorization: 'Bearer ' + tAdmin } });
  }
  console.log(fallos ? '\nHAY ' + fallos + ' FALLOS' : '\nE2E COMPLETO SIN FALLOS');
})().catch((e) => { console.log('ERROR FATAL:', e.message); });
