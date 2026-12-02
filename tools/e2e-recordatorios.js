'use strict';
/* E2E del calendario y los recordatorios (M3) contra el server local (3010).
   Uso: arrancar el server con PORT=3010 (sin db.json, sin SMTP seteado) y
   correr `node tools/e2e-recordatorios.js`.
   1 admin loguea -> 2 feriado de hoy -> 3 evento de hoy en un curso
   -> 4 practica que vence hoy -> 5 alumno de prueba con dia=hoy y email
   -> 6 /alumno/calendario ve feriado+evento -> 7 /prof/calendario completo
   -> 8 cron corre y manda (sin SMTP: encola en ntf:) -> 9 segunda corrida no
   duplica (antiduplicado rd:) -> 10 sin clave da 401. Limpia al final. */
const BASE = 'http://localhost:3010/api';
let fallos = 0;
const ok = (n, c, extra = '') => {
  console.log((c ? '  OK ' : 'FAIL ') + n + (extra ? ' — ' + extra : ''));
  if (!c) fallos++;
};
const j = (r) => r.json().catch(() => ({}));
const norm = (t) => String(t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const diaHoy = norm(new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', weekday: 'long' }).format(new Date()));

(async () => {
  let r;
  // 0) admin
  r = await fetch(BASE + '/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nombre: 'admin', password: 'admin123' }) });
  ok('login admin', r.ok, String(r.status));
  const tAdmin = (await j(r)).token;

  // limpia restos de corridas anteriores
  r = await fetch(BASE + '/alumnos', { headers: { Authorization: 'Bearer ' + tAdmin } });
  for (const a of (await j(r)).alumnos || []) {
    if (a.usuario === 'prueba.recordatorio') await fetch(BASE + '/alumnos/' + a.id, { method: 'DELETE', headers: { Authorization: 'Bearer ' + tAdmin } });
  }
  await fetch(BASE + '/prof/feriados/' + hoy, { method: 'DELETE', headers: { Authorization: 'Bearer ' + tAdmin } });
  r = await fetch(BASE + '/prof/calendario', { headers: { Authorization: 'Bearer ' + tAdmin } });
  for (const ev of (await j(r)).eventos || []) {
    if (ev.titulo === 'E2E Evaluacion') await fetch(BASE + '/prof/eventos/' + ev.id + '?cursoId=' + ev.cursoId, { method: 'DELETE', headers: { Authorization: 'Bearer ' + tAdmin } });
  }

  // 1) curso y clase del catalogo
  r = await fetch(BASE + '/catalogo', { headers: { Authorization: 'Bearer ' + tAdmin } });
  const cur = ((await j(r)).capacitaciones || []).find((c) => c.id === 'asistente-administrativo') || ((await j(r)).capacitaciones || [])[0];
  const cursoId = cur.id;
  let clase1 = null;
  for (const m of cur.modulos || []) for (const cl of m.clases || []) { if (cl && cl.id && !clase1) clase1 = cl; }
  ok('catalogo con curso y clase', !!(cursoId && clase1), cursoId + ' / ' + (clase1 && clase1.id));

  // 2) feriado de hoy (con nota)
  r = await fetch(BASE + '/prof/feriados', { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tAdmin }, body: JSON.stringify({ fecha: hoy, nombre: 'Feriado E2E', nota: 'Se trabaja igual con tarea para casa.' }) });
  ok('feriado de hoy creado', r.ok, String(r.status));

  // 3) evento de hoy en ese curso
  r = await fetch(BASE + '/prof/eventos', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tAdmin }, body: JSON.stringify({ cursoId, tipo: 'evaluacion', fecha: hoy, titulo: 'E2E Evaluacion' }) });
  ok('evento de hoy creado', r.ok, String(r.status));
  const evId = ((await j(r)).evento || {}).id;

  // 4) practica que vence hoy en esa clase
  r = await fetch(BASE + '/prof/practicas', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tAdmin }, body: JSON.stringify({ claseId: clase1.id, nombre: 'e2e-practica.txt', mime: 'text/plain', data: 'aGVsbG8h', fechaLimite: hoy }) });
  ok('practica con fecha limite de hoy', r.ok, String(r.status));
  const prId = ((await j(r)).practica || {}).id;

  // 5) alumno de prueba que cursa HOY y con email
  r = await fetch(BASE + '/alumnos', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tAdmin }, body: JSON.stringify({ nombre_completo: 'Prueba Recordatorio', usuario: 'prueba.recordatorio', password: 'prueba123', cursos: [cursoId], dia: diaHoy, horario: '18:00 a 20:00', email: 'prueba.recordatorio@example.com' }) });
  ok('crear alumno que cursa hoy', r.ok, String(r.status));
  const alumnoId = ((await j(r)).alumno || {}).id;

  // 6) login alumno + calendario del alumno
  r = await fetch(BASE + '/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nombre: 'prueba.recordatorio', password: 'prueba123' }) });
  ok('login alumno', r.ok, String(r.status));
  const tAl = (await j(r)).token;
  r = await fetch(BASE + '/alumno/calendario', { headers: { Authorization: 'Bearer ' + tAl } });
  const calA = await j(r);
  ok('alumno/calendario 200', r.ok, String(r.status));
  ok('calendario del alumno trae su cursada', calA.cursada && calA.cursada.dia === diaHoy, JSON.stringify(calA.cursada || {}));
  ok('calendario del alumno trae el feriado de hoy', (calA.feriados || []).some((f) => f.fecha === hoy));
  ok('calendario del alumno trae el evento', (calA.eventos || []).some((e) => String(e.id) === String(evId)));

  // 7) calendario del docente
  r = await fetch(BASE + '/prof/calendario', { headers: { Authorization: 'Bearer ' + tAdmin } });
  const calP = await j(r);
  ok('prof/calendario 200 con eventos+feriados+alumnos', r.ok && Array.isArray(calP.eventos) && Array.isArray(calP.feriados) && Array.isArray(calP.alumnos), String(r.status));

  // 8) primera corrida del cron (sin SMTP: todo queda encolado en ntf:)
  r = await fetch(BASE + '/cron/recordatorios?clave=dev-cron-secret');
  const c1 = await j(r);
  ok('cron 200 con clave correcta', r.ok, String(r.status));
  const tiposAlumno = (c1.resumen ? c1.resumen.detalle : []).filter((d) => d.destino === String(alumnoId)).map((d) => d.tipo);
  ok('alumno recibio feriado', tiposAlumno.includes('feriado'), tiposAlumno.join(','));
  ok('alumno recibio recordatorio de clase de hoy', tiposAlumno.includes('clase-hoy'));
  ok('alumno recibio aviso del evento', tiposAlumno.includes('evento:' + evId));
  ok('alumno recibio aviso de practica que vence', tiposAlumno.some((t) => t.startsWith('practica:')), tiposAlumno.join(','));
  const enviados1 = (c1.resumen || {}).enviados;

  // 9) segunda corrida: antiduplicado (nada nuevo)
  r = await fetch(BASE + '/cron/recordatorios?clave=dev-cron-secret');
  const c2 = await j(r);
  ok('segunda corrida no envia nada nuevo', r.ok && (c2.resumen || {}).enviados === 0, 'enviados=' + (c2.resumen || {}).enviados + ' saltados=' + (c2.resumen || {}).saltados + ' (antes ' + enviados1 + ')');

  // 10) sin clave: 401
  r = await fetch(BASE + '/cron/recordatorios');
  ok('cron sin clave rechaza', r.status === 401, String(r.status));

  // limpieza: practica, evento, feriado, alumno
  if (prId) await fetch(BASE + '/prof/practicas/' + prId, { method: 'DELETE', headers: { Authorization: 'Bearer ' + tAdmin } });
  if (evId) await fetch(BASE + '/prof/eventos/' + evId + '?cursoId=' + cursoId, { method: 'DELETE', headers: { Authorization: 'Bearer ' + tAdmin } });
  await fetch(BASE + '/prof/feriados/' + hoy, { method: 'DELETE', headers: { Authorization: 'Bearer ' + tAdmin } });
  if (alumnoId) await fetch(BASE + '/alumnos/' + alumnoId, { method: 'DELETE', headers: { Authorization: 'Bearer ' + tAdmin } });
  console.log(fallos ? 'FALLOS: ' + fallos : 'TODO OK');
  process.exit(fallos ? 1 : 0);
})().catch((e) => { console.error('ERROR FATAL:', e.message); process.exit(2); });
