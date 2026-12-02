'use strict';
/* E2E del circuito de entregas contra el server local (puerto 3010).
   Uso: arrancar el server con PORT=3010 y correr `node tools/e2e-entregas.js`.
   1 admin crea docente de prueba -> 2 clase del curso + fids -> 3 habilitar
   clase -> 4 crear alumno con permisos -> 5 login alumno -> 6 entrega archivo
   -> 7 entrega enlace -> 8 listar docente -> 9 corregir -> 10 mias del alumno
   -> 11 entrega vencida rechazada -> 12 archivo grande rechazado.
   Al final limpia: entregas, alumno y docente de prueba. */
const BASE = 'http://localhost:3010/api';
let fallos = 0;
const ok = (n, c, extra = '') => {
  console.log((c ? '  OK ' : 'FAIL ') + n + (extra ? ' — ' + extra : ''));
  if (!c) fallos++;
};
const j = (r) => r.json().catch(() => ({}));

(async () => {
  let r;
  // 0) admin: crea un docente de prueba con el curso asistente
  r = await fetch(BASE + '/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nombre: 'admin', password: 'admin123' }) });
  ok('login admin', r.ok, String(r.status));
  const tAdmin = (await j(r)).token;
  // si quedó de una corrida anterior, se borra
  r = await fetch(BASE + '/docentes', { headers: { Authorization: 'Bearer ' + tAdmin } });
  for (const u of (await j(r)).docentes || []) {
    if (u.usuario === 'prof.test' || u.nombre === 'prof.test') {
      await fetch(BASE + '/docentes/' + u.id, { method: 'DELETE', headers: { Authorization: 'Bearer ' + tAdmin } });
    }
  }
  r = await fetch(BASE + '/docentes', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tAdmin }, body: JSON.stringify({ nombre: 'prof.test', nombre_completo: 'Docente Prueba', password: 'test123', cursos: ['asistente-administrativo'] }) });
  ok('admin crea docente de prueba', r.ok, String(r.status));

  // 1) login docente
  r = await fetch(BASE + '/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nombre: 'prof.test', password: 'test123' }) });
  ok('login docente prof.test', r.ok, String(r.status));
  const tDoc = (await j(r)).token;

  // limpia restos de corridas anteriores
  r = await fetch(BASE + '/alumnos', { headers: { Authorization: 'Bearer ' + tDoc } });
  for (const a of (await j(r)).alumnos || []) {
    if (a.usuario === 'prueba.entrega') {
      await fetch(BASE + '/alumnos/' + a.id, { method: 'DELETE', headers: { Authorization: 'Bearer ' + tDoc } });
    }
  }

  // 2) clase 1 del curso asistente + sus fids
  r = await fetch(BASE + '/catalogo', { headers: { Authorization: 'Bearer ' + tDoc } });
  const cat = await j(r);
  const cursos = cat.capacitaciones || [];
  const cur = cursos.find((c) => c.id === 'asistente-administrativo') || cursos[0];
  if (!cur) { ok('catalogo con cursos', false); return; }
  const cursoId = cur.id || cur.cursoId;
  let clase1 = null;
  for (const m of cur.modulos || []) for (const cl of m.clases || []) { if (cl && cl.id && !clase1) clase1 = cl; }
  if (!clase1) { ok('hay clases en el catalogo', false); return; }
  ok('clase elegida del catalogo', true, cursoId + ' / ' + clase1.id);

  r = await fetch(BASE + '/clase/' + encodeURIComponent(clase1.id), { headers: { Authorization: 'Bearer ' + tDoc } });
  const det = await j(r);
  const claseDet = det.clase || det;
  const fids = (claseDet.archivos || []).map((f) => f.fid).filter(Boolean);
  ok('clase con archivos y fids', fids.length > 0, fids.length + ' fids');

  // 3) docente habilita la clase
  r = await fetch(BASE + '/prof/habilitacion', { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tDoc }, body: JSON.stringify({ claseId: clase1.id, habilitada: true }) });
  ok('docente habilita la clase', r.ok, String(r.status));

  // 4) crear alumno con permisos = fids de esa clase
  r = await fetch(BASE + '/alumnos', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tDoc }, body: JSON.stringify({ nombre_completo: 'Prueba Entregas', usuario: 'prueba.entrega', password: 'prueba123', cursos: [cursoId], permisos: fids }) });
  ok('crear alumno con permisos', r.ok, String(r.status));
  const alumnoId = ((await j(r)).alumno || {}).id;

  // limpia marcas de asistencia residuales sobre ese id (evita "ausente" de otros E2E)
  await fetch(BASE + '/prof/asistencia', { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tDoc }, body: JSON.stringify({ claseId: clase1.id, alumnoId, estado: 'sin-marcar' }) });

  // 5) login alumno
  r = await fetch(BASE + '/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nombre: 'prueba.entrega', password: 'prueba123' }) });
  ok('login alumno', r.ok, String(r.status));
  const tAl = (await j(r)).token;

  // 6) entrega archivo
  const b64 = Buffer.from('TRABAJO DE PRUEBA - contenido del entregable').toString('base64');
  r = await fetch(BASE + '/alumno/entregas', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tAl }, body: JSON.stringify({ claseId: clase1.id, tipo: 'archivo', nombre: 'Practica_1_Prueba.txt', mime: 'text/plain', data: b64 }) });
  const dEnt = await j(r);
  ok('entrega archivo', r.ok, JSON.stringify(dEnt.entrega || dEnt.error));
  const entregaId = (dEnt.entrega || {}).id;

  // 7) entrega enlace
  r = await fetch(BASE + '/alumno/entregas', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tAl }, body: JSON.stringify({ claseId: clase1.id, tipo: 'enlace', enlace: 'https://drive.google.com/file/d/prueba' }) });
  ok('entrega enlace', r.ok, String(r.status));

  // 8) listar como docente
  r = await fetch(BASE + '/prof/entregas?clase=' + encodeURIComponent(clase1.id), { headers: { Authorization: 'Bearer ' + tDoc } });
  const dLis = await j(r);
  ok('docente lista entregas (2)', r.ok && (dLis.entregas || []).length === 2, (dLis.entregas || []).length + ' entregas');

  // 9) corregir con nota y devolución
  r = await fetch(BASE + '/prof/entregas/' + entregaId, { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tDoc }, body: JSON.stringify({ nota: 8.5, devolucion: 'Muy bueno, falta la parte B.' }) });
  const dCor = await j(r);
  ok('corregir entrega', r.ok && dCor.entrega && dCor.entrega.nota === 8.5, JSON.stringify(dCor.entrega || dCor.error));

  // nota invalida rechazada
  r = await fetch(BASE + '/prof/entregas/' + entregaId, { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tDoc }, body: JSON.stringify({ nota: 45 }) });
  ok('nota 45 rechazada', r.status === 400, String(r.status));

  // 10) el alumno ve su correccion
  r = await fetch(BASE + '/alumno/entregas?clase=' + encodeURIComponent(clase1.id), { headers: { Authorization: 'Bearer ' + tAl } });
  const dMias = await j(r);
  const mia = (dMias.entregas || []).find((e) => String(e.id) === String(entregaId));
  ok('alumno ve nota y devolucion', mia && mia.estado === 'corregida' && mia.nota === 8.5 && String(mia.devolucion || '').includes('parte B'), JSON.stringify(mia || {}).slice(0, 160));

  // bajar el archivo corregido
  r = await fetch(BASE + '/entregas/' + entregaId + '/file', { headers: { Authorization: 'Bearer ' + tAl } });
  const texto = await r.text();
  ok('alumno baja su archivo', r.ok && texto.includes('TRABAJO DE PRUEBA'), r.status + ' / ' + texto.slice(0, 30));

  // 11) practica con fechaLimite vencida
  r = await fetch(BASE + '/prof/practicas', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tDoc }, body: JSON.stringify({ claseId: clase1.id, nombre: 'Practica vencida.txt', mime: 'text/plain', data: b64, fechaLimite: '2026-01-01' }) });
  const dPrac = await j(r);
  ok('docente sube practica con fechaLimite', r.ok && dPrac.practica && dPrac.practica.fechaLimite === '2026-01-01', JSON.stringify(dPrac.practica || dPrac.error));
  r = await fetch(BASE + '/alumno/entregas', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tAl }, body: JSON.stringify({ claseId: clase1.id, tipo: 'archivo', practicaId: dPrac.practica.id, nombre: 'respuesta.txt', data: b64 }) });
  ok('entrega vencida rechazada', r.status === 403, String(r.status));

  // 12) archivo grande rechazado
  const grande = Buffer.alloc(9 * 1024 * 1024, 65).toString('base64');
  r = await fetch(BASE + '/alumno/entregas', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tAl }, body: JSON.stringify({ claseId: clase1.id, tipo: 'archivo', nombre: 'grande.txt', data: grande }) });
  ok('archivo >6MB rechazado', r.status === 413, String(r.status));

  // 13) el aula del alumno trae entregas y practicas en el detalle de clase
  r = await fetch(BASE + '/alumno/catalogo', { headers: { Authorization: 'Bearer ' + tAl } });
  const catAl = await j(r);
  const curAl = (catAl.cursos || []).find((c) => c.id === cursoId);
  let clConEntregas = 0;
  for (const m of (curAl || {}).modulos || []) for (const cl of m.clases || []) { if (Array.isArray(cl.entregas)) clConEntregas++; }
  ok('aula del alumno trae cl.entregas', clConEntregas >= 1, clConEntregas + ' clases con entregas');

  // cleanup: borrar entregas de prueba, alumno y docente de prueba
  for (const e of (await j(await fetch(BASE + '/prof/entregas?clase=' + encodeURIComponent(clase1.id), { headers: { Authorization: 'Bearer ' + tDoc } }))).entregas || []) {
    await fetch(BASE + '/prof/entregas/' + e.id, { method: 'DELETE', headers: { Authorization: 'Bearer ' + tDoc } });
  }
  if (alumnoId) await fetch(BASE + '/alumnos/' + alumnoId, { method: 'DELETE', headers: { Authorization: 'Bearer ' + tDoc } });
  r = await fetch(BASE + '/docentes', { headers: { Authorization: 'Bearer ' + tAdmin } });
  for (const u of (await j(r)).docentes || []) {
    if (u.usuario === 'prof.test') await fetch(BASE + '/docentes/' + u.id, { method: 'DELETE', headers: { Authorization: 'Bearer ' + tAdmin } });
  }
  console.log(fallos ? '\nHAY ' + fallos + ' FALLOS' : '\nE2E COMPLETO SIN FALLOS');
})().catch((e) => { console.log('ERROR FATAL:', e.message); });
