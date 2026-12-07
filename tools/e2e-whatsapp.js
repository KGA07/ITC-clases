'use strict';
/* E2E del aviso por WhatsApp etapa 1 (plan 6.4.3) contra el server local (3010).
   Uso: arrancar el server con PORT=3010 (sin db.json) y correr
   `node tools/e2e-whatsapp.js`.
   1 unit de lib/whatsapp.js (textoDelDia, grupoValido, linkCompartir)
   -> 2 link invalido rechazado (400)
   -> 3 link de grupo valido guardado
   -> 4 GET devuelve el link + texto con los datos del dia
   -> 5 texto vacio borra el link
   Limpia el docente de prueba al final. */
const path = require('path');
process.chdir(path.join(__dirname, '..'));
const BASE = 'http://localhost:3010/api';
const wa = require('../lib/whatsapp');
let fallos = 0;
const ok = (n, c, extra = '') => {
  console.log((c ? '  OK ' : 'FAIL ') + n + (extra ? ' — ' + extra : ''));
  if (!c) fallos++;
};
const j = (r) => r.json().catch(() => ({}));

// ── 1) unit del texto y del link ─────────────────────────────────────────────
const HOY = '2026-12-07';
let t = wa.textoDelDia({
  hoy: HOY, diaNombre: 'lunes', curso: 'Administración de PyMEs', cursanHoy: 12,
  feriados: [{ fecha: HOY, nombre: 'Feriado puente', nota: 'no hay clase' }],
  eventos: [{ fecha: '2026-12-09', tipo: 'evaluacion', titulo: 'Parcial clase 10', curso: 'Administración de PyMEs' }],
  practicas: [{ fechaLimite: HOY, nombre: 'Práctica 9', clase: 'Clase 9 — Costos' }, { fechaLimite: '2026-12-08', nombre: 'Práctica 10', clase: '' }]
});
ok('unit: feriado HOY con nota', t.includes('Feriado hoy: *Feriado puente* — no hay clase'));
ok('unit: cursan hoy con cantidad', t.includes('Cursan hoy: 12 alumnos'));
ok('unit: evento con etiqueta de fecha', t.includes('9/12 — Evaluacion: *Parcial clase 10*'));
ok('unit: practica HOY y Mañana', t.includes('HOY — *Práctica 9*') && t.includes('Mañana — *Práctica 10*'));
ok('unit: encabezado con curso y aula', t.includes('Curso: Administración de PyMEs') && t.includes('https://itc-classes.vercel.app/alumno'));
t = wa.textoDelDia({ hoy: HOY, diaNombre: 'lunes' });
ok('unit: sin datos = aviso de todo en orden', t.includes('Sin eventos ni vencimientos'));
t = wa.textoDelDia({ hoy: HOY, diaNombre: 'lunes', cursanHoy: 1 });
ok('unit: 1 alumno singular', t.includes('1 alumno\n') || t.includes('1 alumno'));
ok('unit: grupoValido acepta chat.whatsapp.com', wa.grupoValido('https://chat.whatsapp.com/AbC123') === true);
ok('unit: grupoValido rechaza otros dominios', wa.grupoValido('https://evil.com/x') === false && wa.grupoValido('http://chat.whatsapp.com/x') === false);
ok('unit: linkCompartir pre-carga el texto', wa.linkCompartir('hola mundo').startsWith('https://wa.me/?text=hola%20mundo'));

(async () => {
  // ── 2) flujo API real ────────────────────────────────────────────────────────
  let r;
  r = await fetch(BASE + '/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nombre: 'admin', password: 'admin123' }) });
  const tAdmin = (await j(r)).token;
  const H = { Authorization: 'Bearer ' + tAdmin, 'Content-Type': 'application/json' };

  // docente de prueba
  r = await fetch(BASE + '/docentes', { headers: { Authorization: 'Bearer ' + tAdmin } });
  for (const u of (await j(r)).docentes || []) {
    if (u.usuario === 'prof.test') await fetch(BASE + '/docentes/' + u.id, { method: 'DELETE', headers: { Authorization: 'Bearer ' + tAdmin } });
  }
  r = await fetch(BASE + '/docentes', { method: 'POST', headers: H, body: JSON.stringify({ nombre: 'prof.test', nombre_completo: 'Docente Prueba', password: 'test123', cursos: ['asistente-administrativo'] }) });
  ok('docente de prueba creado', r.ok, String(r.status));
  r = await fetch(BASE + '/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nombre: 'prof.test', password: 'test123' }) });
  const tDoc = (await j(r)).token;
  const HD = { Authorization: 'Bearer ' + tDoc, 'Content-Type': 'application/json' };

  // link invalido -> 400
  r = await fetch(BASE + '/prof/wa', { method: 'PUT', headers: HD, body: JSON.stringify({ grupoUrl: 'https://evil.com/grupo' }) });
  ok('link fuera de WhatsApp rechazado (400)', r.status === 400, String(r.status));

  // link valido -> guardado
  r = await fetch(BASE + '/prof/wa', { method: 'PUT', headers: HD, body: JSON.stringify({ grupoUrl: 'https://chat.whatsapp.com/AbC123xyz' }) });
  const g1 = await j(r);
  ok('link del grupo guardado', r.ok && g1.grupoUrl === 'https://chat.whatsapp.com/AbC123xyz', JSON.stringify(g1));

  // GET: link + texto con encabezado y aula
  r = await fetch(BASE + '/prof/wa', { headers: { Authorization: 'Bearer ' + tDoc } });
  const d = await j(r);
  ok('GET devuelve el link guardado', d.grupoUrl === 'https://chat.whatsapp.com/AbC123xyz', JSON.stringify(d.grupoUrl));
  ok('GET devuelve texto con encabezado del aula', typeof d.texto === 'string' && d.texto.includes('Aula ITC'), String(d.texto || '').slice(0, 60).replace(/\n/g, ' | '));
  ok('GET devuelve fecha de hoy (Argentina)', /^\d{4}-\d{2}-\d{2}$/.test(d.hoy || ''), d.hoy);

  // texto vacio borra el link
  r = await fetch(BASE + '/prof/wa', { method: 'PUT', headers: HD, body: JSON.stringify({ grupoUrl: '' }) });
  ok('link borrable con texto vacio', r.ok && (await j(r)).grupoUrl === '');

  // limpieza
  r = await fetch(BASE + '/docentes', { headers: { Authorization: 'Bearer ' + tAdmin } });
  for (const u of (await j(r)).docentes || []) {
    if (u.usuario === 'prof.test') await fetch(BASE + '/docentes/' + u.id, { method: 'DELETE', headers: { Authorization: 'Bearer ' + tAdmin } });
  }
  console.log(fallos ? 'FALLOS: ' + fallos : 'TODO OK');
  process.exit(fallos ? 1 : 0);
})().catch((e) => { console.error('ERROR FATAL:', e.message); process.exit(2); });
