'use strict';
/*
 * recordatorios.js — Motor de recordatorios diarios del calendario (M3).
 *
 * Lo llama el endpoint /api/cron/recordatorios una vez por dia (Vercel Cron,
 * 13:00 UTC = 10:00 Argentina). Arma los avisos del dia y los manda por
 * correo con lib/mailer.js (si no hay SMTP configurado, el mailer encola y
 * reintentara solo cuando haya credenciales — nada se pierde).
 *
 * Que avisa, segun la decision del docente (02/12/2026) TODO va a AMBOS
 * correos, al del docente y al de cada alumno:
 *   1. Feriado de hoy (fila fest:<fecha>) — a todos, con su nota.
 *   2. Clase de hoy: alumnos cuyo campo `dia` cae hoy — recordatorio de
 *      cursada con horario y sus cursos.
 *   3. Eventos de hoy (filas ev:<cursoId|id> fecha == hoy) — a los alumnos
 *      del curso y al docente.
 *   4. Practicas que vencen hoy o manana (fechaLimite) — a los alumnos del
 *      curso de esa clase y al docente.
 *   5. Resumen consolidado para el docente (config.correoDocente).
 *
 * Antiduplicado: fila rd:<fecha|tipo|destino>. Si el cron corre dos veces
 * (manual + programado), nadie recibe dos correos del mismo aviso el mismo
 * dia.
 */

const config = require('../config');
const db = require('../data/db');
const catalog = require('../data/catalog');
const mailer = require('./mailer');

const TZ = 'America/Argentina/Buenos_Aires';

function norm(txt) {
  return String(txt || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
}

// YYYY-MM-DD en Argentina (en-CA da ese orden de formato)
function hoyBsAs() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

function mananaBsAs() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() + 24 * 3600 * 1000));
}

// nombre del dia de la semana en Argentina, normalizado sin acentos
function diaSemanaBsAs() {
  return norm(new Intl.DateTimeFormat('es-AR', { timeZone: TZ, weekday: 'long' }).format(new Date()));
}

function fechaHumana(yyyyMmDd) {
  const [y, m, d] = String(yyyyMmDd).split('-');
  const meses = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  return `${d} de ${meses[Number(m) - 1] || m} de ${y}`;
}

function lista(txts) {
  if (!txts.length) return '';
  if (txts.length === 1) return txts[0];
  return txts.slice(0, -1).join(', ') + ' y ' + txts[txts.length - 1];
}

function nombreDe(a) {
  return a.nombre_completo || a.nombre || a.usuario || a.id;
}

async function avisar(destino, tipo, fecha, para, asunto, titulo, html, resumen, forzar) {
  const clave = `${fecha}|${tipo}|${destino}`;
  if (!forzar && (await db.avisoYaEnviado(clave))) {
    resumen.saltados++;
    return false;
  }
  const r = await mailer.enviar({ para, asunto, titulo, html });
  await db.marcarAvisoEnviado(clave);
  resumen.enviados++;
  resumen.detalle.push({ tipo, destino, para, resultado: r });
  return true;
}

function correoDocente() {
  // el docente define su correo en la variable CORREO_DOCENTE de Vercel;
  // si ademas hay un user admin con email, tambien le llega (copia).
  const destinos = [];
  if (config.correoDocente) destinos.push(config.correoDocente);
  return destinos;
}

/*
 * Corrida completa del dia. Devuelve un resumen (para el log y para pruebas).
 * opts.forzar: vuelve a mandar aunque el antiduplicado diga que ya fue (solo pruebas).
 */
async function correr(opts) {
  const forzar = !!(opts && opts.forzar);
  const fecha = hoyBsAs();
  const diaHoy = diaSemanaBsAs();
  const cat = catalog.getCatalog();

  const data = await db.loadData();
  const alumnos = (data.alumnos || []).filter((a) => a && a.estado !== 'inactivo');
  const feriados = await db.listFeriados();
  const eventos = await db.listEventos();
  const practicas = await db.listPracticas();

  const resumen = { fecha, dia: diaHoy, enviados: 0, saltados: 0, errores: 0, detalle: [] };

  // mapa cursoId -> nombre
  const nombreCurso = (id) => { const c = cat.cursoIndex.get(String(id)); return c ? c.nombre : String(id); };
  // alumnos de un curso (con email cargado)
  const alumnosDe = (cursoId) => alumnos.filter((a) => (a.cursos || []).map(String).includes(String(cursoId)) && a.email);

  const docentesPara = correoDocente();
  const avisarDocente = async (tipo, asunto, titulo, html) => {
    for (const para of docentesPara) {
      await avisar('docente:' + para, tipo, fecha, para, asunto, titulo, html, resumen, forzar);
    }
  };
  const avisarAlumno = async (alumno, tipo, asunto, titulo, html) => {
    if (!alumno.email) { resumen.saltados++; return; }
    await avisar(String(alumno.id), tipo, fecha, alumno.email, asunto, titulo, html, resumen, forzar);
  };

  // 1) Feriado de hoy → todos (docente + alumnos)
  const feriadoHoy = feriados.find((f) => f.fecha === fecha);
  if (feriadoHoy) {
    const nota = feriadoHoy.nota ? `<p><b>Nota del docente:</b> ${feriadoHoy.nota}</p>` : '<p>Si tu curso tiene clase hoy, coordin&aacute; con tu profesor c&oacute;mo se recupera.</p>';
    const html = `<p>Hoy, <b>${fechaHumana(fecha)}</b>, es feriado: <b>${feriadoHoy.nombre || 'Feriado'}</b>.</p>${nota}`;
    const asunto = `Aula ITC — Feriado hoy: ${feriadoHoy.nombre || 'sin nombre'}`;
    for (const para of docentesPara) await avisar('docente:' + para, 'feriado', fecha, para, asunto, 'Feriado de hoy', html, resumen);
    for (const a of alumnos) await avisarAlumno(a, 'feriado', asunto, 'Feriado de hoy', html);
  }

  // 2) Clase de hoy → alumnos cuyo `dia` cae hoy
  const cursanHoy = alumnos.filter((a) => norm(a.dia) === diaHoy);
  if (cursanHoy.length) {
    for (const a of cursanHoy) {
      const cursos = (a.cursos || []).map(nombreCurso);
      const html = `
        <p>Hola <b>${nombreDe(a)}</b>: hoy te toca cursar.</p>
        <ul>
          <li><b>Cursos:</b> ${lista(cursos) || '—'}</li>
          <li><b>Horario:</b> ${a.horario || 'consult&aacute; con tu profesor'}</li>
          <li><b>D&iacute;a:</b> ${fechaHumana(fecha)}</li>
        </ul>
        <p>Entr&aacute; al aula desde <a href="https://itc-classes.vercel.app/alumno">itc-classes.vercel.app/alumno</a>.</p>`;
      await avisarAlumno(a, 'clase-hoy', `Aula ITC — Hoy te toca cursar (${lista(cursos) || 'cursos'})`, 'Hoy te toca cursar', html);
    }
    if (docentesPara.length) {
      const filas = cursanHoy.map((a) => `<li>${nombreDe(a)} — ${lista((a.cursos || []).map(nombreCurso)) || '—'} (${a.horario || 'sin horario'})</li>`).join('');
      const html = `<p>Hoy cursan <b>${cursanHoy.length}</b> ${cursanHoy.length === 1 ? 'alumno' : 'alumnos'}:</p><ul>${filas}</ul><p>Recordatorio: hoy es <b>${diaHoy}</b>, ${fechaHumana(fecha)}.</p>`;
      for (const para of docentesPara) await avisar('docente:' + para, 'clase-hoy', 'Aula ITC — Alumnos que cursan hoy', 'Alumnos que cursan hoy', html, resumen);
    }
  }

  // 3) Eventos de hoy → alumnos del curso + docente
  const eventosHoy = eventos.filter((e) => e.fecha === fecha);
  for (const ev of eventosHoy) {
    const titulo = ev.titulo || 'Evento del calendario';
    const tipoTxt = { entrega: 'Entrega', evaluacion: 'Evaluaci&oacute;n', 'clase-especial': 'Clase especial', cierre: 'Cierre de cursada' }[ev.tipo] || 'Evento';
    const cursoNombre = nombreCurso(ev.cursoId);
    const html = `<p><b>${tipoTxt}:</b> ${titulo}</p><p>Curso: <b>${cursoNombre}</b>. Fecha: <b>${fechaHumana(fecha)}</b>.</p><p>Entr&aacute; al aula para m&aacute;s detalles: <a href="https://itc-classes.vercel.app/alumno">itc-classes.vercel.app/alumno</a></p>`;
    const asunto = `Aula ITC — ${tipoTxt.replace(/&oacute;/g, 'ó')}: ${titulo} (${cursoNombre})`;
    for (const a of alumnosDe(ev.cursoId)) await avisarAlumno(a, 'evento:' + ev.id, asunto, tipoTxt + ': ' + titulo, html);
    for (const para of docentesPara) await avisar('docente:' + para, 'evento:' + ev.id, fecha, para, asunto, tipoTxt + ': ' + titulo, html, resumen);
  }

  // 4) Practicas que vencen hoy o manana → alumnos del curso + docente
  const manana = mananaBsAs();
  const vencen = practicas.filter((p) => p.fechaLimite && (p.fechaLimite === fecha || p.fechaLimite === manana));
  for (const p of vencen) {
    const clase = cat.claseIndex.get(String(p.claseId));
    const cursoId = (clase && clase.cursoId) || '';
    const cursoNombre = cursoId ? nombreCurso(cursoId) : '—';
    const cuando = p.fechaLimite === fecha ? 'HOY' : 'ma&ntilde;ana';
    const html = `<p>La pr&aacute;ctica <b>${p.nombre || p.id}</b> ${p.fechaLimite === fecha ? 'vence <b>HOY</b>' : 'vence <b>ma&ntilde;ana</b>'} (${fechaHumana(p.fechaLimite)}).</p><p>Curso: <b>${cursoNombre}</b>${clase ? ' — clase: ' + (clase.titulo || clase.id) : ''}.</p><p>Entreg&aacute; desde el aula: <a href="https://itc-classes.vercel.app/alumno">itc-classes.vercel.app/alumno</a></p>`;
    const asunto = `Aula ITC — La práctica "${p.nombre || p.id}" vence ${p.fechaLimite === fecha ? 'HOY' : 'mañana'}`;
    if (cursoId) for (const a of alumnosDe(cursoId)) await avisarAlumno(a, 'practica:' + p.id, asunto, 'Vence una práctica', html);
    for (const para of docentesPara) await avisar('docente:' + para, 'practica:' + p.id, fecha, para, asunto, 'Vence una práctica', html, resumen);
  }

  // 5) Resumen del dia para el docente (aunque no haya nada: confirma que el cron vive)
  if (docentesPara.length) {
    const partes = [];
    if (feriadoHoy) partes.push(`<li>Feriado: ${feriadoHoy.nombre || ''}</li>`);
    if (cursanHoy.length) partes.push(`<li>Cursan hoy: ${cursanHoy.length} alumno/s</li>`);
    if (eventosHoy.length) partes.push(`<li>Eventos: ${eventosHoy.map((e) => e.titulo || e.id).join(', ')}</li>`);
    if (vencen.length) partes.push(`<li>Pr&aacute;cticas que vencen: ${vencen.map((p) => p.nombre || p.id).join(', ')}</li>`);
    const cuerpo = partes.length ? `<ul>${partes.join('')}</ul>` : '<p>No hay eventos ni vencimientos para hoy. Todo en orden.</p>';
    const html = `<p>Resumen del ${fechaHumana(fecha)} (${diaHoy}):</p>${cuerpo}<p style="color:#6b7a8c"><small>Correos enviados hoy por este aviso: ${resumen.enviados}.</small></p>`;
    for (const para of docentesPara) await avisar('docente:' + para, 'resumen', fecha, para, 'Aula ITC — Resumen del día', 'Resumen del día', html, resumen);
  }

  // reintentos de la cola (si ahora hay SMTP y antes no habia)
  try {
    const cola = await mailer.reintentarEncolados();
    if (cola.reintentados) resumen.colaReenviada = cola.reintentados;
  } catch (e) { resumen.errores++; }

  return resumen;
}

module.exports = { correr, hoyBsAs, diaSemanaBsAs };
