'use strict';
/*
 * whatsapp.js — Etapa 1 del plan (6.4.3): el aviso se genera tambien como
 * texto pre-armado + link de WhatsApp en el panel del docente. Sin costo y
 * sin API de Meta: el docente controla que sale y cuando (copia el texto y
 * lo pega en su grupo de difusion).
 *
 * Funciones puras (sin base ni catalogo) para poder testearlas: igual que
 * lib/avisos.js, el E2E pasa datos de sintesis.
 */

const BASE_AULA = 'https://itc-classes.vercel.app/alumno';

/* 'YYYY-MM-DD' -> '7/12' */
function fechaCorta(yyyyMmDd) {
  const [y, m, d] = String(yyyyMmDd || '').split('-').map(Number);
  if (!y || !m || !d) return String(yyyyMmDd || '');
  return `${d}/${m}`;
}

/* etiqueta de fecha relativa a hoy: HOY / Manana / dd/mm */
function etiqueta(fecha, hoy) {
  if (!fecha) return '';
  if (fecha === hoy) return 'HOY';
  if (hoy) {
    const t = new Date(fecha + 'T12:00:00Z').getTime();
    const h = new Date(hoy + 'T12:00:00Z').getTime();
    if (!isNaN(t) && !isNaN(h) && t - h === 24 * 3600 * 1000) return 'Mañana';
  }
  return fechaCorta(fecha);
}

const TIPO_EVENTO = {
  entrega: 'Entrega',
  evaluacion: 'Evaluacion',
  'clase-especial': 'Clase especial',
  cierre: 'Cierre de cursada'
};

/*
 * datos: {
 *   hoy: 'YYYY-MM-DD', diaNombre: 'lunes',
 *   curso: nombre del curso activo del docente,
 *   feriados: [{ fecha, nombre, nota }],
 *   eventos: [{ fecha, tipo, titulo, curso }],
 *   practicas: [{ fechaLimite, nombre, clase }],
 *   cursanHoy: cantidad de alumnos que cursan hoy
 * }
 * Devuelve el texto del aviso listo para pegar en WhatsApp (plain text con
 * el formato basico de WhatsApp: *negrita*).
 */
function textoDelDia(datos) {
  const d = datos || {};
  const hoy = d.hoy || '';
  const diaNombre = d.diaNombre ? d.diaNombre.charAt(0).toUpperCase() + String(d.diaNombre).slice(1) : '';
  const lineas = [];
  lineas.push('*Aula ITC — aviso del día*');
  lineas.push(`📅 ${diaNombre ? diaNombre + ' ' : ''}${fechaCorta(hoy)}`);
  if (d.curso) lineas.push(`🎓 Curso: ${d.curso}`);
  lineas.push('');

  let hay = false;

  for (const f of d.feriados || []) {
    hay = true;
    lineas.push(`🔴 Feriado ${etiqueta(f.fecha, hoy).toLowerCase()}: *${f.nombre || 'Feriado'}*${f.nota ? ' — ' + f.nota : ''}`);
  }
  if (Number(d.cursanHoy) > 0) {
    hay = true;
    lineas.push(`👤 Cursan hoy: ${d.cursanHoy} alumno${Number(d.cursanHoy) === 1 ? '' : 's'}`);
  }
  if ((d.eventos || []).length) {
    hay = true;
    lineas.push('📌 Eventos de la semana:');
    for (const e of d.eventos) {
      lineas.push(`  • ${etiqueta(e.fecha, hoy)} — ${TIPO_EVENTO[e.tipo] || 'Evento'}: *${e.titulo || ''}*${e.curso ? ' (' + e.curso + ')' : ''}`);
    }
  }
  if ((d.practicas || []).length) {
    hay = true;
    lineas.push('⏰ Prácticas con vencimiento:');
    for (const p of d.practicas) {
      lineas.push(`  • ${etiqueta(p.fechaLimite, hoy)} — *${p.nombre || 'práctica'}*${p.clase ? ' (' + p.clase + ')' : ''}`);
    }
  }
  if (!hay) {
    lineas.push('✅ Sin eventos ni vencimientos esta semana. Todo en orden.');
  }
  lineas.push('');
  lineas.push(`🔗 Aula: ${BASE_AULA}`);
  return lineas.join('\n');
}

/* el link del grupo tiene que ser de WhatsApp: invitacion de grupo o wa.me */
function grupoValido(url) {
  const s = String(url || '').trim();
  if (!s) return false;
  return /^https:\/\/(chat\.whatsapp\.com\/|wa\.me\/|api\.whatsapp\.com\/)/i.test(s);
}

/* abre el selector de chats de WhatsApp con el texto ya pre-cargado */
function linkCompartir(texto) {
  return 'https://wa.me/?text=' + encodeURIComponent(String(texto || ''));
}

module.exports = { textoDelDia, grupoValido, linkCompartir, etiqueta, fechaCorta };
