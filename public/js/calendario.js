/* exported
  _cal
*/
'use strict';
// Calendario de cursada (M3): vista mensual con eventos, feriados y cursada.
// Docente/admin usa /prof/calendario (con alumnos por dia); alumno usa
// /alumno/calendario (su dia y horario). Funciona con la sesion que haya.

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DIAS_SEM = ['domingo', 'lunes', 'martes', 'mi\u00e9rcoles', 'jueves', 'viernes', 's\u00e1bado'];
const NOMBRES_FERIADO = { entrega: 'Entrega', evaluacion: 'Evaluaci\u00f3n', 'clase-especial': 'Clase especial', cierre: 'Cierre' };

let _cal = {
  y: new Date().getFullYear(),
  m: new Date().getMonth(),
  eventos: [],
  feriados: [],
  cursada: null,   // { dia, horario, cursos } (alumno)
  alumnos: [],     // docente: alumnos con dia/horario
  esDocente: false
};

// esc/toast/apiFetch/requireAuth vienen de common.js

function normDia(t) {
  return String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
}

function fechaISO(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

async function cargar() {
  const tipo = localStorage.getItem('itc_clases_tipo');
  _cal.esDocente = tipo === 'profesor' || tipo === 'admin';
  const ruta = _cal.esDocente ? '/prof/calendario' : '/alumno/calendario';
  try {
    const data = await apiFetch(ruta);
    _cal.eventos = data.eventos || [];
    _cal.feriados = data.feriados || [];
    _cal.cursada = data.cursada || null;
    _cal.alumnos = data.alumnos || [];
  } catch (e) {
    toast('No se pudo cargar el calendario: ' + e.message);
  }
}

// mapa fecha -> [{ clase, titulo, detalle }]
function itemsPorFecha() {
  const map = new Map();
  const push = (f, it) => {
    if (!map.has(f)) map.set(f, []);
    map.get(f).push(it);
  };
  for (const ev of _cal.eventos) {
    push(ev.fecha, { clase: ev.tipo, titulo: ev.titulo, detalle: _cal.esDocente ? '' : '' });
  }
  for (const f of _cal.feriados) {
    push(f.fecha, { clase: 'feriado', titulo: f.nombre, detalle: f.nota || '' });
  }
  return map;
}

function diasDeCursada() {
  // indices de dia de semana (0=domingo) con cursada
  const dias = new Set();
  const lista = _cal.esDocente ? _cal.alumnos.map((a) => ({ dia: a.dia })) : [_cal.cursada || {}];
  for (const c of lista) {
    const n = normDia(c.dia);
    if (!n) continue;
    const i = DIAS_SEM.findIndex((d) => normDia(d) === n);
    if (i >= 0) dias.add(i);
  }
  return dias;
}

function pintar() {
  const grid = document.getElementById('calGrid');
  grid.innerHTML = '';
  document.getElementById('calTitulo').textContent = MESES[_cal.m] + ' ' + _cal.y;

  const dow = ['Lun', 'Mar', 'Mi\u00e9', 'Jue', 'Vie', 'S\u00e1b', 'Dom'];
  for (const d of dow) {
    const el = document.createElement('div');
    el.className = 'cal-dow';
    el.textContent = d;
    grid.appendChild(el);
  }

  const primero = new Date(_cal.y, _cal.m, 1);
  const offset = (primero.getDay() + 6) % 7; // lunes primero
  const cant = new Date(_cal.y, _cal.m + 1, 0).getDate();
  const items = itemsPorFecha();
  const cursan = diasDeCursada();
  const hoyISO = fechaISO(new Date());

  for (let i = 0; i < 42; i++) {
    const dayNum = i - offset + 1;
    const cell = document.createElement('div');
    if (dayNum < 1 || dayNum > cant) {
      cell.className = 'cal-cell out';
      grid.appendChild(cell);
      continue;
    }
    const iso = fechaISO(new Date(_cal.y, _cal.m, dayNum));
    cell.className = 'cal-cell';
    if (iso === hoyISO) cell.classList.add('hoy');
    if (cursan.has(new Date(_cal.y, _cal.m, dayNum).getDay())) cell.classList.add('cursada');
    cell.innerHTML = '<div class="cal-num">' + dayNum + '</div>';
    for (const it of (items.get(iso) || [])) {
      const tag = document.createElement('span');
      tag.className = 'cal-item ' + it.clase;
      tag.textContent = it.titulo;
      if (it.detalle) tag.title = it.titulo + ' — ' + it.detalle;
      cell.appendChild(tag);
    }
    grid.appendChild(cell);
  }
}

function pintarLeyenda() {
  const l = document.getElementById('calLeyenda');
  l.innerHTML = [
    ['entrega', 'Entrega'], ['evaluacion', 'Evaluaci\u00f3n'], ['clase-especial', 'Clase especial'],
    ['cierre', 'Cierre'], ['feriado', 'Feriado']
  ].map(([k, t]) => '<span><i class="cal-chip ' + k + '" style="background:var(--cal-' + k + ',#64748b)"></i>' + t + '</span>').join('');
  // colores reales via clases inline para no depender del CSS del aula
  l.querySelectorAll('.cal-chip').forEach((ch) => {
    const colores = { entrega: '#f59e0b', evaluacion: '#ef4444', 'clase-especial': '#0ea5e9', cierre: '#8b5cf6', feriado: '#64748b' };
    ch.style.background = colores[ch.className.split(' ')[1]] || '#64748b';
  });
}

function pintarCursada() {
  const el = document.getElementById('calCursada');
  if (!_cal.esDocente && _cal.cursada && _cal.cursada.dia) {
    el.innerHTML = '<b>Tu cursada:</b> todos los ' + esc(_cal.cursada.dia) + ', ' + esc(_cal.cursada.horario || 'horario a confirmar') + '. Los d\u00edas sombreados son tus d\u00edas de clase.';
  } else if (_cal.esDocente && _cal.alumnos.length) {
    const porDia = new Map();
    for (const a of _cal.alumnos) {
      const d = normDia(a.dia);
      if (!d) continue;
      if (!porDia.has(d)) porDia.set(d, []);
      porDia.get(d).push(a.nombre || a.id);
    }
    if (porDia.size) {
      el.innerHTML = '<b>D\u00edas de cursada de tus alumnos:</b> ' +
        [...porDia.entries()].map(([d, ns]) => esc(d) + ' (' + ns.length + ')').join(' \u00b7 ') + '. Los d\u00edas sombreados son d\u00edas con clase.';
    } else el.innerHTML = '<b>Tus alumnos</b> todav\u00eda no tienen d\u00eda de cursada cargado en su perfil.';
  } else {
    el.innerHTML = '<b>Tu cursada</b> todav\u00eda no tiene d\u00eda cargado. Consult\u00e1 con tu profesor.';
  }
}

function pintarProximos() {
  const cont = document.getElementById('calProximos');
  const hoyISO = fechaISO(new Date());
  const todos = [
    ..._cal.eventos.map((e) => ({ fecha: e.fecha, clase: e.tipo, titulo: e.titulo, nota: '' })),
    ..._cal.feriados.map((f) => ({ fecha: f.fecha, clase: 'feriado', titulo: f.nombre, nota: f.nota || '' }))
  ].filter((x) => x.fecha >= hoyISO).sort((a, b) => a.fecha.localeCompare(b.fecha));
  if (!todos.length) { cont.innerHTML = '<div class="cal-fila"><span class="titulo">No hay eventos pr\u00f3ximos cargados.</span></div>'; return; }
  cont.innerHTML = todos.slice(0, 12).map((x) => {
    const [y, m, d] = x.fecha.split('-');
    const color = { entrega: '#f59e0b', evaluacion: '#ef4444', 'clase-especial': '#0ea5e9', cierre: '#8b5cf6', feriado: '#64748b' }[x.clase] || '#64748b';
    const etiqueta = x.clase === 'feriado' ? 'Feriado' : (NOMBRES_FERIADO[x.clase] || x.clase);
    return '<div class="cal-fila">' +
      '<span class="fecha">' + esc(d + '/' + m + '/' + y) + '</span>' +
      '<span class="cal-chip" style="background:' + color + '"></span>' +
      '<span class="titulo"><b>' + esc(etiqueta) + ':</b> ' + esc(x.titulo) + (x.nota ? ' <span class="nota">\u2014 ' + esc(x.nota) + '</span>' : '') + '</span>' +
      '</div>';
  }).join('');
}

async function _calInit() {
  if (!requireAuth()) return;
  await cargar();
  pintar();
  pintarLeyenda();
  pintarCursada();
  pintarProximos();
  gestionCargar();
  document.getElementById('calPrev').addEventListener('click', () => {
    _cal.m--; if (_cal.m < 0) { _cal.m = 11; _cal.y--; } pintar();
  });
  document.getElementById('calNext').addEventListener('click', () => {
    _cal.m++; if (_cal.m > 11) { _cal.m = 0; _cal.y++; } pintar();
  });
}

document.addEventListener('DOMContentLoaded', _calInit);

// ─── Gestión (solo docente/admin): eventos + feriados desde la pantalla ──────
async function gestionCargar() {
  if (!_cal.esDocente) return;
  const sec = document.getElementById('calGestion');
  sec.classList.remove('hidden');
  // cursos para el selector: los del panel del docente
  const sel = document.getElementById('gfCurso');
  if (!sel.options.length) {
    try {
      const cat = await apiFetch('/catalogo');
      for (const c of cat.capacitaciones || []) {
        const o = document.createElement('option');
        o.value = c.id; o.textContent = c.nombre || c.id;
        sel.appendChild(o);
      }
    } catch (e) { /* vista previa sin catalogo: queda el select vacio */ }
  }
  pintarGestionLista();
}

function pintarGestionLista() {
  const cont = document.getElementById('gfLista');
  const filas = [];
  for (const ev of _cal.eventos) {
    filas.push('<div class="gf-item"><span class="fecha">' + esc(ev.fecha) + '</span>' +
      '<span><b>' + esc(NOMBRES_FERIADO[ev.tipo] || ev.tipo) + ':</b> ' + esc(ev.titulo) + '</span>' +
      '<button class="btn btn-ghost btn-sm" data-del-ev="' + esc(ev.id) + '" data-curso="' + esc(ev.cursoId) + '" type="button">Borrar</button></div>');
  }
  for (const f of _cal.feriados) {
    filas.push('<div class="gf-item"><span class="fecha">' + esc(f.fecha) + '</span>' +
      '<span><b>Feriado:</b> ' + esc(f.nombre) + (f.nota ? ' <span class="nota">\u2014 ' + esc(f.nota) + '</span>' : '') + '</span>' +
      '<button class="btn btn-ghost btn-sm" data-del-fe="' + esc(f.fecha) + '" type="button">Borrar</button></div>');
  }
  cont.innerHTML = filas.length ? filas.join('') : '<div class="gf-item">Todav&iacute;a no hay eventos ni feriados cargados.</div>';
  cont.querySelectorAll('[data-del-ev]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('\u00BFBorrar este evento?')) return;
    try {
      await apiFetch('/prof/eventos/' + b.dataset.delEv + '?cursoId=' + encodeURIComponent(b.dataset.curso), { method: 'DELETE' });
      await cargar(); pintar(); pintarProximos(); pintarGestionLista();
      toast('Evento borrado.');
    } catch (e) { toast('No se pudo borrar: ' + e.message); }
  }));
  cont.querySelectorAll('[data-del-fe]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('\u00BFBorrar este feriado?')) return;
    try {
      await apiFetch('/prof/feriados/' + b.dataset.delFe, { method: 'DELETE' });
      await cargar(); pintar(); pintarProximos(); pintarGestionLista();
      toast('Feriado borrado.');
    } catch (e) { toast('No se pudo borrar: ' + e.message); }
  }));
}

document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('gfCrear').addEventListener('click', async () => {
    const body = {
      cursoId: document.getElementById('gfCurso').value,
      tipo: document.getElementById('gfTipo').value,
      fecha: document.getElementById('gfFecha').value,
      titulo: document.getElementById('gfTitulo').value
    };
    if (!body.cursoId || !body.fecha || !body.titulo) { toast('Complet\u00e1 curso, fecha y t\u00edtulo.'); return; }
    try {
      await apiFetch('/prof/eventos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      document.getElementById('gfTitulo').value = '';
      await cargar(); pintar(); pintarProximos(); pintarGestionLista();
      toast('Evento agregado al calendario.');
    } catch (e) { toast('No se pudo crear: ' + e.message); }
  });
  document.getElementById('gfCrearF').addEventListener('click', async () => {
    const body = {
      fecha: document.getElementById('gfFechaf').value,
      nombre: document.getElementById('gfNombre').value,
      nota: document.getElementById('gfNota').value
    };
    if (!body.fecha) { toast('Eleg\u00ed la fecha del feriado.'); return; }
    try {
      await apiFetch('/prof/feriados', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      document.getElementById('gfNombre').value = ''; document.getElementById('gfNota').value = '';
      await cargar(); pintar(); pintarProximos(); pintarGestionLista();
      toast('Feriado guardado.');
    } catch (e) { toast('No se pudo guardar: ' + e.message); }
  });
});

