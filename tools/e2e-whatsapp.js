'use strict';
/* E2E de WhatsApp etapa 1 (grupos por curso) + correo confirmable del docente,
   contra el server local (3010). Uso: arrancar el server con PORT=3010 (sin
   db.json) y correr `node tools/e2e-whatsapp.js`.
   1 unit de lib/whatsapp.js (textoDelDia, grupoValido, linkCompartir)
   -> 2 correo invalido rechazado (400)
   -> 3 pedir codigo: sin SMTP local devuelve el codigo (con nota)
   -> 4 codigo equivocado -> 400
   -> 5 codigo correcto -> emailOk true
   -> 6 link de grupo por curso: guardado y devuelto por GET
   -> 7 texto vacio borra el link de ESE curso (los otros quedan)
   -> 8 curso ajeno rechazado (400)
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

  // ── correo confirmable ──
  r = await fetch(BASE + '/prof/email', { method: 'POST', headers: HD, body: JSON.stringify({ email: 'correo-rompi@' }) });
  ok('correo invalido rechazado (400)', r.status === 400, String(r.status));
  r = await fetch(BASE + '/prof/email', { method: 'POST', headers: HD, body: JSON.stringify({ email: 'prof.test@itc.edu.ar' }) });
  const cod1 = await j(r);
  ok('codigo pedido: ok + fecha del docente', r.ok && cod1.email === 'prof.test@itc.edu.ar', JSON.stringify(cod1));
  ok('sin SMTP local: el codigo viene en la respuesta', !!cod1.codigo, 'codigo=' + cod1.codigo);
  r = await fetch(BASE + '/prof/email/confirmar', { method: 'POST', headers: HD, body: JSON.stringify({ codigo: '000000' }) });
  ok('codigo equivocado -> 400', r.status === 400, String(r.status));
  r = await fetch(BASE + '/prof/email/confirmar', { method: 'POST', headers: HD, body: JSON.stringify({ codigo: cod1.codigo }) });
  const conf = await j(r);
  ok('codigo correcto -> emailOk', r.ok && conf.emailOk === true, JSON.stringify(conf));
  r = await fetch(BASE + '/prof/wa', { headers: { Authorization: 'Bearer ' + tDoc } });
  ok('GET refleja el correo confirmado', ((await j(r)).correo || {}).emailOk === true);

  // ── grupos por curso ──
  const CUR = 'asistente-administrativo';
  r = await fetch(BASE + '/prof/wa', { method: 'PUT', headers: HD, body: JSON.stringify({ cursoId: CUR, grupoUrl: 'https://evil.com/grupo' }) });
  ok('link fuera de WhatsApp rechazado (400)', r.status === 400, String(r.status));
  r = await fetch(BASE + '/prof/wa', { method: 'PUT', headers: HD, body: JSON.stringify({ cursoId: CUR, grupoUrl: 'https://chat.whatsapp.com/AbC123xyz' }) });
  const g1 = await j(r);
  ok('link del grupo del curso guardado', r.ok && g1.grupoUrl === 'https://chat.whatsapp.com/AbC123xyz' && g1.cursoId === CUR, JSON.stringify(g1));
  r = await fetch(BASE + '/prof/wa', { method: 'PUT', headers: HD, body: JSON.stringify({ cursoId: 'curso-inventado', grupoUrl: 'https://chat.whatsapp.com/xyz' }) });
  ok('curso ajeno rechazado (400)', r.status === 400, String(r.status));
  r = await fetch(BASE + '/prof/wa', { headers: { Authorization: 'Bearer ' + tDoc } });
  const d = await j(r);
  ok('GET devuelve el link de ESE curso', d.grupoUrl === 'https://chat.whatsapp.com/AbC123xyz', JSON.stringify(d.grupoUrl));
  ok('GET trae la lista de cursos del docente', Array.isArray(d.cursos) && d.cursos.some((c) => c.id === CUR), JSON.stringify(d.cursos));
  ok('GET devuelve texto con encabezado del aula', typeof d.texto === 'string' && d.texto.includes('Aula ITC'), String(d.texto || '').slice(0, 60).replace(/\n/g, ' | '));
  ok('GET devuelve fecha de hoy (Argentina)', /^\d{4}-\d{2}-\d{2}$/.test(d.hoy || ''), d.hoy);
  r = await fetch(BASE + '/prof/wa', { method: 'PUT', headers: HD, body: JSON.stringify({ cursoId: CUR, grupoUrl: '' }) });
  ok('link borrable con texto vacio', r.ok && (await j(r)).grupoUrl === '');

  // limpieza
  r = await fetch(BASE + '/docentes', { headers: { Authorization: 'Bearer ' + tAdmin } });
  for (const u of (await j(r)).docentes || []) {
    if (u.usuario === 'prof.test') await fetch(BASE + '/docentes/' + u.id, { method: 'DELETE', headers: { Authorization: 'Bearer ' + tAdmin } });
  }
  console.log(fallos ? 'FALLOS: ' + fallos : 'TODO OK');
  process.exit(fallos ? 1 : 0);
})().catch((e) => { console.error('ERROR FATAL:', e.message); process.exit(2); });
