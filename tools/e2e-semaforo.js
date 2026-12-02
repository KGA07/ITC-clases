'use strict';
/* E2E del semaforo de alertas tempranas (M2) contra el server local (3010).
   Uso: arrancar el server con PORT=3010 (sin db.json) y correr
   `node tools/e2e-semaforo.js`.
   1 admin loguea -> 2 practica CLAVE vencida ayer + practica normal vencida
   -> 3 alumno de prueba que aun no ingreso -> semaforo ROJO (clave vencida)
   con motivo de sin-ingresos -> 4 el alumno entra (login) y ya no sale el
   motivo de sin-ingresos -> 5 se marca la practica como no-clave -> baja a
   AMARILLO (vencida sin entregar) -> 6 ausente en la ultima clase suma el
   motivo de ausencia -> 7 alumno sin nada vencido y con ingreso = VERDE.
   Limpia practicas y alumno al final. */
const BASE = 'http://localhost:3010/api';
let fallos = 0;
const ok = (n, c, extra = '') => {
  console.log((c ? '  OK ' : 'FAIL ') + n + (extra ? ' — ' + extra : ''));
  if (!c) fallos++;
};
const j = (r) => r.json().catch(() => ({}));
const ayer = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() - 24 * 3600 * 1000));

(async () => {
  let r;
  // 0) admin + docente de prueba (habilitar/asistencia exigen docente con curso)
  r = await fetch(BASE + '/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nombre: 'admin', password: 'admin123' }) });
  ok('login admin', r.ok, String(r.status));
  const tAdmin = (await j(r)).token;
  const H = { Authorization: 'Bearer ' + tAdmin, 'Content-Type': 'application/json' };
  r = await fetch(BASE + '/docentes', { headers: { Authorization: 'Bearer ' + tAdmin } });
  for (const u of (await j(r)).docentes || []) {
    if (u.usuario === 'prof.test') await fetch(BASE + '/docentes/' + u.id, { method: 'DELETE', headers: { Authorization: 'Bearer ' + tAdmin } });
  }
  r = await fetch(BASE + '/docentes', { method: 'POST', headers: H, body: JSON.stringify({ nombre: 'prof.test', nombre_completo: 'Docente Prueba', password: 'test123', cursos: ['asistente-administrativo'] }) });
  ok('docente de prueba creado', r.ok, String(r.status));
  r = await fetch(BASE + '/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nombre: 'prof.test', password: 'test123' }) });
  ok('login docente', r.ok, String(r.status));
  const tDoc = (await j(r)).token;

  // limpia restos de corridas anteriores
  r = await fetch(BASE + '/alumnos', { headers: { Authorization: 'Bearer ' + tAdmin } });
  for (const a of (await j(r)).alumnos || []) {
    if (a.usuario === 'prueba.semaforo' || a.usuario === 'prueba.verde') {
      await fetch(BASE + '/alumnos/' + a.id, { method: 'DELETE', headers: { Authorization: 'Bearer ' + tAdmin } });
    }
  }

  // 1) curso + clase del catalogo
  r = await fetch(BASE + '/catalogo', { headers: { Authorization: 'Bearer ' + tAdmin } });
  const cur = ((await j(r)).capacitaciones || []).find((c) => c.id === 'asistente-administrativo') || ((await j(r)).capacitaciones || [])[0];
  const cursoId = cur.id;
  let clase1 = null;
  for (const m of cur.modulos || []) for (const cl of m.clases || []) { if (cl && cl.id && !clase1) clase1 = cl; }
  ok('curso y clase del catalogo', !!(cursoId && clase1), cursoId);

  // habilitar la clase (para el test de "ausente en la ultima clase")
  r = await fetch(BASE + '/prof/habilitacion', { method: 'PUT', headers: { Authorization: 'Bearer ' + tDoc, 'Content-Type': 'application/json' }, body: JSON.stringify({ claseId: clase1.id, habilitada: true }) });
  ok('clase habilitada', r.ok, String(r.status));

  // 2) practica CLAVE vencida ayer + practica normal vencida ayer
  const ids = [];
  for (const clave of [true, false]) {
    r = await fetch(BASE + '/prof/practicas', { method: 'POST', headers: H, body: JSON.stringify({ claseId: clase1.id, nombre: 'e2e-sem-' + (clave ? 'clave' : 'normal') + '.txt', mime: 'text/plain', data: 'aGVsbG8h', fechaLimite: ayer }) });
    ok('practica ' + (clave ? 'clave' : 'normal') + ' vencida creada', r.ok, String(r.status));
    const pid = ((await j(r)).practica || {}).id;
    ids.push(pid);
    if (clave) {
      r = await fetch(BASE + '/prof/practicas/' + pid + '/clave', { method: 'PUT', headers: H, body: JSON.stringify({ clave: true }) });
      ok('marcada como clave', r.ok && ((await j(r)).practica || {}).clave === true, String(r.status));
    }
  }

  // 3) alumno de prueba (todavia no ingreso al aula)
  r = await fetch(BASE + '/alumnos', { method: 'POST', headers: H, body: JSON.stringify({ nombre_completo: 'Prueba Semaforo', usuario: 'prueba.semaforo', password: 'prueba123', cursos: [cursoId] }) });
  ok('alumno de prueba creado', r.ok, String(r.status));
  const alId = ((await j(r)).alumno || {}).id;

  r = await fetch(BASE + '/prof/semaforo', { headers: { Authorization: 'Bearer ' + tAdmin } });
  const s1 = ((await j(r)).semaforo || []).find((x) => String(x.alumnoId) === String(alId));
  ok('semaforo 200 con el alumno', !!s1, String(r.status));
  ok('alumno nuevo sin ingresar = ROJO por clave vencida', s1 && s1.color === 'rojo', JSON.stringify(s1 && s1.motivos));
  ok('motivo de sin-ingresos presente', s1 && s1.motivos.some((m) => m.includes('Sin ingresos')));
  ok('motivo de clave vencida presente', s1 && s1.motivos.some((m) => m.includes('CLAVE vencida')));

  // 4) el alumno entra (login + una llamada autenticada -> registra ingreso)
  r = await fetch(BASE + '/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nombre: 'prueba.semaforo', password: 'prueba123' }) });
  ok('login del alumno', r.ok, String(r.status));
  const tAl = (await j(r)).token;
  await fetch(BASE + '/alumno/calendario', { headers: { Authorization: 'Bearer ' + tAl } });
  await new Promise((x) => setTimeout(x, 1200)); // el ingreso se graba sin await
  r = await fetch(BASE + '/prof/semaforo', { headers: { Authorization: 'Bearer ' + tAdmin } });
  const s2 = ((await j(r)).semaforo || []).find((x) => String(x.alumnoId) === String(alId));
  ok('tras entrar ya no sale "Sin ingresos"', s2 && !s2.motivos.some((m) => m.includes('Sin ingresos')), JSON.stringify(s2 && s2.motivos));

  // 5) la clave pasa a normal -> baja a AMARILLO (vencida sin entregar)
  r = await fetch(BASE + '/prof/practicas/' + ids[0] + '/clave', { method: 'PUT', headers: H, body: JSON.stringify({ clave: false }) });
  ok('clave pasara a normal', r.ok, String(r.status));
  r = await fetch(BASE + '/prof/semaforo', { headers: { Authorization: 'Bearer ' + tAdmin } });
  const s3 = ((await j(r)).semaforo || []).find((x) => String(x.alumnoId) === String(alId));
  ok('sin clave vencida = AMARILLO', s3 && s3.color === 'amarillo', JSON.stringify(s3 && s3.motivos));
  ok('motivo de practica vencida (sin CLAVE)', s3 && s3.motivos.some((m) => m.includes('Práctica vencida')));

  // 6) ausente en la ultima clase habilitada -> suma el motivo de ausencia
  r = await fetch(BASE + '/prof/asistencia', { method: 'PUT', headers: { Authorization: 'Bearer ' + tDoc, 'Content-Type': 'application/json' }, body: JSON.stringify({ claseId: clase1.id, alumnoId: alId, estado: 'ausente' }) });
  ok('marca de ausente', r.ok, String(r.status));
  r = await fetch(BASE + '/prof/semaforo', { headers: { Authorization: 'Bearer ' + tAdmin } });
  const s4 = ((await j(r)).semaforo || []).find((x) => String(x.alumnoId) === String(alId));
  ok('motivo de ausente en la ultima clase', s4 && s4.motivos.some((m) => m.includes('Ausente')), JSON.stringify(s4 && s4.motivos));

  // 7) alumno sin vencimientos, con ingreso y presente = VERDE
  // (las practicas vencidas del curso aplican a TODOS sus alumnos: correcto
  // segun las reglas del plan; para ver el verde las borramos primero)
  r = await fetch(BASE + '/alumnos', { method: 'POST', headers: H, body: JSON.stringify({ nombre_completo: 'Prueba Verde', usuario: 'prueba.verde', password: 'prueba123', cursos: [cursoId] }) });
  const verdeId = ((await j(r)).alumno || {}).id;
  await fetch(BASE + '/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nombre: 'prueba.verde', password: 'prueba123' }) }).then(async (lr) => {
    const tv = (await j(lr)).token;
    await fetch(BASE + '/alumno/calendario', { headers: { Authorization: 'Bearer ' + tv } });
  });
  await new Promise((x) => setTimeout(x, 1200));
  for (const pid of ids) await fetch(BASE + '/prof/practicas/' + pid, { method: 'DELETE', headers: { Authorization: 'Bearer ' + tAdmin } });
  r = await fetch(BASE + '/prof/semaforo', { headers: { Authorization: 'Bearer ' + tAdmin } });
  const sv = ((await j(r)).semaforo || []).find((x) => String(x.alumnoId) === String(verdeId));
  ok('alumno al dia = VERDE', sv && sv.color === 'verde', JSON.stringify(sv && sv.motivos));

  // limpieza (las practicas ya se borraron para el test del verde)
  if (alId) await fetch(BASE + '/alumnos/' + alId, { method: 'DELETE', headers: { Authorization: 'Bearer ' + tAdmin } });
  if (verdeId) await fetch(BASE + '/alumnos/' + verdeId, { method: 'DELETE', headers: { Authorization: 'Bearer ' + tAdmin } });
  await fetch(BASE + '/prof/asistencia', { method: 'PUT', headers: { Authorization: 'Bearer ' + tDoc, 'Content-Type': 'application/json' }, body: JSON.stringify({ claseId: clase1.id, alumnoId: alId, estado: 'sin-marcar' }) });
  r = await fetch(BASE + '/docentes', { headers: { Authorization: 'Bearer ' + tAdmin } });
  for (const u of (await j(r)).docentes || []) {
    if (u.usuario === 'prof.test') await fetch(BASE + '/docentes/' + u.id, { method: 'DELETE', headers: { Authorization: 'Bearer ' + tAdmin } });
  }
  console.log(fallos ? 'FALLOS: ' + fallos : 'TODO OK');
  process.exit(fallos ? 1 : 0);
})().catch((e) => { console.error('ERROR FATAL:', e.message); process.exit(2); });
