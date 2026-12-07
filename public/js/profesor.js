'use strict';
// Panel del profesor: habilitación de clases semana a semana + asistencia.
// Un alumno Ausente no ve la clase; una clase no habilitada tampoco.

let estado = null; // respuesta de /api/prof/panel
let claseAsisActual = '';

function initials(n) {
  return String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0].toUpperCase()).join('');
}
function fechaCorta(f) {
  if (!f) return '';
  const [y, m, d] = String(f).split('-');
  return `${d}/${m}/${y}`;
}
function clasePorId(id) {
  for (const m of (estado.curso || {}).modulos || []) {
    for (const cl of m.clases || []) if (cl.id === id) return cl;
  }
  return null;
}
function clasesEnOrden() {
  const out = [];
  const lista = (estado.cursosDetalle && estado.cursosDetalle.length) ? estado.cursosDetalle : [{ curso: estado.curso }];
  for (const c of lista) for (const m of (c.curso || {}).modulos || []) for (const cl of m.clases || []) out.push(cl);
  return out;
}

// ── carga ──────────────────────────────────────────────────────────────────
async function cargar(cursoId = '') {
  try {
    const res = await apiFetch('/prof/panel' + (cursoId ? `?curso=${encodeURIComponent(cursoId)}` : ''));
    if (res.status === 401) return logout();
    if (!res.ok) throw new Error('No se pudo cargar el panel.');
    estado = await res.json();
    document.getElementById('pLoading').classList.add('hidden');
    if (!estado.curso) {
      document.getElementById('pSinCurso').classList.remove('hidden');
      document.getElementById('pDocenteNombre').textContent = estado.docente.nombre_completo || '';
      const pN0 = document.getElementById('pPreviewNombre');
      if (pN0) pN0.textContent = estado.docente.nombre_completo || '';
      return;
    }
    document.getElementById('pContenido').classList.remove('hidden');
    document.getElementById('pDocenteNombre').textContent = estado.docente.nombre_completo || '';
    const pN = document.getElementById('pPreviewNombre');
    if (pN) pN.textContent = estado.docente.nombre_completo || '';
    document.getElementById('pCursoLateral').textContent = `${estado.curso.emoji || ''} ${estado.nombreCurso}`;
    document.getElementById('pTituloCurso').textContent = `${estado.curso.emoji || ''} ${estado.nombreCurso}`;

    // selector de curso si el docente tiene varios
    const selCurso = document.getElementById('pCursoSel');
    const varios = (estado.cursosAsignados || []).length > 1;
    if (selCurso && varios) {
      selCurso.classList.remove('hidden');
      const valor = estado.docente.curso;
      selCurso.innerHTML = (estado.cursosAsignados || [])
        .map((c) => `<option value="${esc(c.id)}" ${c.id === valor ? 'selected' : ''}>${esc(c.emoji || '')} ${esc(c.nombre)}</option>`)
        .join('');
    } else if (selCurso) {
      selCurso.classList.add('hidden');
    }

    document.getElementById('pSubGeneral').textContent = `${clasesEnOrden().length} clases · ${estado.alumnos.length} alumnos`;
    renderGeneral();
    renderAlumnos();
    renderClases();
    renderAsistenciaSelect();
    llenarSelectPracticas();
    cargarPracticas();
    cargarSemaforo();
    // el correo confirmado es requisito para recibir los avisos del aula:
    // si falta, se avisa apenas entra (la gestion esta en la seccion WhatsApp)
    if (estado.docente && estado.docente.emailOk === false) {
      toast(estado.docente.email
        ? '⚠️ Tu correo esta sin confirmar: confirmalo en la seccion WhatsApp.'
        : '⚠️ Carga y confirma tu correo en la seccion WhatsApp.');
    }
  } catch (e) {
    toast(e.message);
    document.getElementById('pLoading').classList.add('hidden');
  }
}

// ── Panel General ──────────────────────────────────────────────────────────
function clasesHabilitadasCount() {
  return Object.keys(estado.habilitaciones || {}).length;
}

/* Una tarjeta de clase (compartida por Panel General y Gestión de Clases) */
function cardClase(cl, n) {
  const hab = (estado.habilitaciones || {})[cl.id];
  const card = document.createElement('div');
  card.className = 'p-card p-clase';
  card.innerHTML =
    `<div class="p-num">${String(n).padStart(2, '0')}</div>` +
    `<div class="p-clase-info"><b>${esc(cl.titulo)}${hab ? ' <span class="p-chip-ok">✔</span>' : ''}</b>` +
    `<small>${cl.count} material(es)${hab ? ' · habilitada el ' + fechaCorta(hab) : ' · sin habilitar'}</small></div>` +
    `<div class="p-acciones-fila">` +
    `<button type="button" class="btn btn-sm btn-ghost" data-ver="${esc(cl.id)}" title="Ver los materiales de esta clase">📚 Ver</button>` +
    `<button type="button" class="btn btn-sm btn-ghost" data-pres="${esc(cl.id)}" title="Proyectar la presentación a pantalla completa">▶ Presentar</button>` +
    `<button type="button" class="btn btn-sm ${hab ? 'btn-deshab' : 'btn-primary'}" data-hab="${esc(cl.id)}">` +
    `${hab ? '🔒 Deshabilitar' : '🔓 Habilitar'}</button></div>`;
  return card;
}

/* Panel General: muestra SOLO los cursos del docente (resumen + botón para
   gestionar sus clases en la sección "Gestión de Clases"). No despliega la
   lista completa de clases acá. */
function pintarCursosPanel(caja) {
  caja.innerHTML = '';
  const lista = (estado.cursosDetalle && estado.cursosDetalle.length)
    ? estado.cursosDetalle
    : (estado.curso ? [{ id: estado.curso.id, nombre: estado.nombreCurso, emoji: estado.curso.emoji, color: estado.curso.color, curso: estado.curso }] : []);
  if (!lista.length) { caja.innerHTML = '<p class="sub">Sin cursos asignados todavía.</p>'; return; }
  const grid = document.createElement('div');
  grid.className = 'p-cursos-grid';
  for (const c of lista) {
    const clasesCurso = (c.curso && c.curso.modulos) ? c.curso.modulos.reduce((n, m) => n + (m.clases || []).length, 0) : 0;
    const habCurso = Object.keys(estado.habilitaciones || {}).filter((id) => {
      return (c.curso && c.curso.modulos) && c.curso.modulos.some((m) => (m.clases || []).some((cl) => cl.id === id));
    }).length;
    const card = document.createElement('div');
    card.className = 'p-card p-curso-card';
    card.innerHTML =
      `<img class="p-curso-thumb" src="/img/cursos/${esc(c.id)}.webp" alt="${esc(c.nombre)}" loading="lazy" onerror="this.onerror=null;this.src='/img/cursos/${esc(c.id)}.svg'">` +
      `<div class="p-curso-body">` +
      `  <div class="p-curso-emoji" aria-hidden="true">${esc(c.emoji || '')}</div>` +
      `  <div class="p-curso-info"><b>${esc(c.nombre)}</b><small>${clasesCurso} clase${clasesCurso === 1 ? '' : 's'} · ${habCurso} habilitada${habCurso === 1 ? '' : 's'}</small></div>` +
      `  <button type="button" class="btn btn-primary btn-sm" data-curso="${esc(c.id)}">📖 Gestionar clases</button>` +
      `</div>`;
    grid.appendChild(card);
  }
  caja.appendChild(grid);
  caja.querySelectorAll('[data-curso]').forEach((b) => b.addEventListener('click', () => {
    const sel = document.getElementById('pCursoSel');
    if (sel) { sel.value = b.dataset.curso; sel.dispatchEvent(new Event('change')); }
    const nav = document.querySelector('[data-sec=clases]');
    if (nav) nav.click();
  }));
}

function renderGeneral() {
  const total = clasesEnOrden().length;
  const hab = clasesHabilitadasCount();
  document.getElementById('pStats').innerHTML =
    `<div class="p-stat"><b>${estado.alumnos.length}</b><span>alumnos activos</span></div>` +
    `<div class="p-stat"><b>${hab}</b><span>clases habilitadas</span></div>` +
    `<div class="p-stat"><b>${Math.max(total - hab, 0)}</b><span>clases por habilitar</span></div>` +
    `<div class="p-stat"><b>${(estado.docente && Array.isArray(estado.docente.permisos)) ? estado.docente.permisos.length : 0}</b><span>materiales habilitados para vos</span></div>`;
  pintarCursosPanel(document.getElementById('pRapidas'));
}

// ── Mis Alumnos ────────────────────────────────────────────────────────────
// ─── Semaforo de estado y alertas tempranas (M2) ─────────────────────────────
// Colores por alumno con el motivo, para contactar antes de que abandone:
// rojo = mas de 10 dias sin ingresar o practica CLAVE vencida sin entregar;
// amarillo = 5-10 dias sin entrar, practica vencida o ausente en la ultima
// clase; verde = sin disparadores. Las reglas completas las calcula el server.
const SEMAFORO_COLORES = { rojo: '#ef4444', amarillo: '#f59e0b', verde: '#22c55e' };

async function cargarSemaforo() {
  try {
    const res = await apiFetch('/prof/semaforo');
    if (!res.ok) return;
    const data = await res.json();
    estado.semaforoMap = {};
    for (const s of data.semaforo || []) estado.semaforoMap[String(s.alumnoId)] = s;
    renderAlumnos(); // repinta con los puntos de color
  } catch (e) { /* el semaforo es un extra: si falla, no molesta */ }
}

function renderAlumnos() {
  const caja = document.getElementById('pListaAlumnos');
  document.getElementById('pSubAlumnos').textContent = `${estado.alumnos.length} ${estado.alumnos.length === 1 ? 'alumno' : 'alumnos'} de tus cursos · entrada con usuario y contraseña en itc-clases.vercel.app`;
  caja.innerHTML = '';
  if (!estado.alumnos.length) {
    caja.innerHTML = '<p class="sub">Todavía no hay alumnos cargados. Usá “➕ Nuevo alumno”.</p>';
    return;
  }
  estado.alumnos.forEach((a) => {
    const sem = (estado.semaforoMap || {})[String(a.id)];
    const punto = sem ? `<span class="p-semaforo-dot" style="display:inline-block;width:11px;height:11px;border-radius:50%;background:${SEMAFORO_COLORES[sem.color] || '#22c55e'};margin-right:6px;flex-shrink:0" title="Semaforo: ${esc(sem.color)}${sem.motivos && sem.motivos.length ? ' — ' + esc(sem.motivos.join(' | ')) : ''}"></span>` : '';
    const div = document.createElement('div');
    div.className = 'p-alumno';
    div.innerHTML =
      `<span class="p-avatar">${esc(initials(a.nombre_completo))}</span>` +
      `<div class="p-alumno-info"><b>${punto}${esc(a.nombre_completo)}</b><small>${esc(a.usuario)}${a.horario ? ' · ' + esc(a.horario) : ''}${a.email ? '<br>' + esc(a.email) : ''}</small><small>${(a.permisos || []).length} ${(a.permisos || []).length === 1 ? 'material' : 'materiales'} · 🎟 ${Math.max(0, (a.cuposTotal || 2) - (a.cuposUsados || 0))}/${a.cuposTotal === undefined ? 2 : a.cuposTotal} cupos · ${esc(etiquetaCursosProf(a))}</small></div>`;
    const acciones = document.createElement('div');
    acciones.className = 'p-alumno-acciones';
    const btnEdit = document.createElement('button');
    btnEdit.type = 'button'; btnEdit.className = 'btn btn-ghost btn-sm'; btnEdit.textContent = '✏️'; btnEdit.title = 'Editar alumno';
    btnEdit.addEventListener('click', () => abrirModalAlumnoProf(a));
    const btnPass = document.createElement('button');
    btnPass.type = 'button'; btnPass.className = 'btn btn-ghost btn-sm'; btnPass.textContent = '🔑'; btnPass.title = 'Nueva contraseña';
    btnPass.addEventListener('click', () => cambiarClaveAlumnoProf(a));
    const btnCupos = document.createElement('button');
    btnCupos.type = 'button'; btnCupos.className = 'btn btn-ghost btn-sm'; btnCupos.textContent = '➕1 cupo'; btnCupos.title = 'Renovar cupos de recuperación (suma 1 al total)';
    btnCupos.addEventListener('click', () => renovarCupos(a));
    const btnDel = document.createElement('button');
    btnDel.type = 'button'; btnDel.className = 'btn btn-ghost btn-sm'; btnDel.textContent = '🗑️'; btnDel.title = 'Borrar alumno';
    btnDel.addEventListener('click', () => borrarAlumnoProf(a));
    acciones.appendChild(btnEdit);
    acciones.appendChild(btnPass);
    acciones.appendChild(btnCupos);
    acciones.appendChild(btnDel);
    div.appendChild(acciones);
    // progreso del alumno en el curso activo (vistas marcadas en el aula).
    // si el alumno no cursa este curso (ej: creado por el admin sin cursos,
    // se muestra "sin curso") la barra no corresponde y no se muestra
    const enCursoActivo = Array.isArray(a.cursos) ? a.cursos.includes(estado.docente.curso) : a.curso === estado.docente.curso;
    const pro = enCursoActivo ? (estado.progreso || {})[String(a.id)] : null;
    if (pro) {
      const pct = pro.total ? Math.round((pro.vistas / pro.total) * 100) : 0;
      const info = div.querySelector('.p-alumno-info');
      const pb = document.createElement('div');
      pb.className = 'p-progreso-mini';
      pb.innerHTML =
        `<small>📚 <b>${pro.vistas}/${pro.total}</b> clases vistas${pro.ultima ? ' · última ' + esc(pro.ultima) : ''}</small>` +
        `<div class="pm-barra"><span style="width:${pct}%"></span></div>`;
      if (info) info.appendChild(pb);
    }
    caja.appendChild(div);
  });
}

function etiquetaCursosProf(p) {
  const lista = Array.isArray(p.cursos) && p.cursos.length ? p.cursos : (p.curso ? [p.curso] : []);
  if (!lista.length) return 'sin curso';
  const nombres = lista.map((id) => {
    const c = (estado.cursosAsignados || []).find((x) => x.id === id);
    return c ? c.nombre : id;
  });
  return nombres.length === 1 ? nombres[0] : nombres[0] + ` +${nombres.length - 1}`;
}

// ── Gestión de Clases ──────────────────────────────────────────────────────
/* Gestión de Clases: un solo curso (el activo), con sus clases. */
function pintarClases(caja) {
  caja.innerHTML = '';
  let n = 0;
  for (const mod of (estado.curso || {}).modulos || []) {
    const t = document.createElement('div');
    t.className = 'p-modulo-titulo';
    t.textContent = mod.titulo;
    caja.appendChild(t);
    const grid = document.createElement('div');
    grid.className = 'p-clase-grid';
    for (const cl of mod.clases || []) {
      n++;
      grid.appendChild(cardClase(cl, n));
    }
    caja.appendChild(grid);
  }
  if (!n) caja.innerHTML = '<p class="sub">Este curso no tiene clases en el catálogo.</p>';
  caja.querySelectorAll('[data-hab]').forEach((b) => b.addEventListener('click', () => {
    const hab = (estado.habilitaciones || {})[b.dataset.hab];
    toggleHabilitacion(b.dataset.hab, !hab);
  }));
  caja.querySelectorAll('[data-ver]').forEach((b) => b.addEventListener('click', () => abrirClase(b.dataset.ver, false)));
  caja.querySelectorAll('[data-pres]').forEach((b) => b.addEventListener('click', () => abrirClase(b.dataset.pres, true)));
}

function renderClases() {
  pintarClases(document.getElementById('pClasesModulos'));
}

// ── Ver / presentar una clase ──────────────────────────────────────────────
/* Abre el detalle de la clase con los materiales que el administrador
   habilitó para este docente. Con presentar=true lanza directo a pantalla
   completa el HTML de la clase (el primer material embebible). */
async function abrirClase(claseId, presentar = false) {
  try {
    const res = await apiFetch(`/prof/clase/${encodeURIComponent(claseId)}`);
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'No se pudo cargar la clase.');
    const d = await res.json();
    const archivos = d.clase.archivos || [];

    if (presentar) {
      // preferencia: la presentación de la clase; si no, cualquier html que no sea práctica; si no, el primero
      const orden = (f) => (/presentac/i.test(f.nombre) ? 0 : (/practica/i.test(f.nombre) ? 2 : 1));
      const embebibles = archivos.filter((f) => f.embebible && f.embedUrl).sort((a, b) => orden(a) - orden(b));
      const primera = embebibles[0];
      if (primera) return abrirPantalla(primera.embedUrl, `${d.clase.titulo} — ${primera.nombre}`);
      toast('Esta clase no tiene presentación para proyectar. Abrí 📚 Ver para ver el material.');
    }

    document.getElementById('pMaterialesTitulo').textContent = `${d.curso ? d.curso + ' · ' : ''}${d.modulo || ''} — ${d.clase.titulo}`;
    const lista = document.getElementById('pMaterialesLista');
    lista.innerHTML = '';
    if (!archivos.length) {
      lista.innerHTML = '<p class="p-sin-mats">El administrador todavía no habilitó materiales de esta clase para vos. Pedile que los marque en el gestor (📚 Materiales).</p>';
    } else {
      for (const f of archivos) {
        const fila = document.createElement('div');
        fila.className = 'p-mat-fila';
        fila.innerHTML =
          `<span class="p-mat-emoji" aria-hidden="true">${f.emoji || '📄'}</span>` +
          `<span class="p-mat-nombre">${esc(f.nombre)}<small>${esc(f.tipo || '')}${f.size ? ' · ' + fmtSize(f.size) : ''}</small></span>`;
        const acciones = document.createElement('span');
        acciones.className = 'p-mat-acciones';

        if (f.embebible && f.embedUrl) {
          const bt = document.createElement('button');
          bt.type = 'button';
          bt.className = 'btn btn-primary btn-sm';
          bt.textContent = '▶ Presentar';
          bt.title = 'Proyectar a pantalla completa';
          bt.addEventListener('click', () => abrirPantalla(f.embedUrl, f.nombre));
          acciones.appendChild(bt);
        }

        const driveId = (`${f.url || ''}`.match(/[?&]id=([A-Za-z0-9_-]+)/) || [])[1] || '';
        const bv = document.createElement('button');
        bv.type = 'button';
        bv.className = 'btn btn-ghost btn-sm';
        if (driveId) {
          bv.textContent = '👁 Ver';
          bv.title = 'Abrir en el visor (pestaña nueva)';
          bv.addEventListener('click', () => window.open(`/visor?t=${encodeURIComponent(f.nombre)}&drive=${driveId}`, '_blank', 'noopener'));
          acciones.appendChild(bv);
        } else if (f.url) {
          bv.textContent = '🔗 Abrir';
          bv.title = 'Abrir en pestaña nueva';
          bv.addEventListener('click', () => window.open(f.url, '_blank', 'noopener'));
          acciones.appendChild(bv);
        } else if (f.embedUrl) {
          bv.textContent = '👁 Ver';
          bv.addEventListener('click', () => window.open(f.embedUrl, '_blank', 'noopener'));
          acciones.appendChild(bv);
        }

        fila.appendChild(acciones);
        lista.appendChild(fila);
      }
    }
    document.getElementById('pMateriales').classList.remove('hidden');
  } catch (e) {
    toast(e.message);
  }
}

/* pantalla completa para proyectar */
function abrirPantalla(url, nombre) {
  document.getElementById('pPantallaTitulo').textContent = nombre || 'Clase';
  document.getElementById('pPantallaFrame').src = url;
  document.getElementById('pPantallaNueva').onclick = () => window.open(url, '_blank', 'noopener');
  document.getElementById('pPantalla').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}
function cerrarPantalla() {
  document.getElementById('pPantallaFrame').src = 'about:blank';
  document.getElementById('pPantalla').classList.add('hidden');
  document.body.style.overflow = '';
}

async function toggleHabilitacion(claseId, habilitada) {
  const res = await apiFetch('/prof/habilitacion', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ claseId, habilitada })
  });
  if (!res.ok) return toast((await res.json().catch(() => ({}))).error || 'No se pudo guardar.');
  estado.habilitaciones[claseId] = habilitada ? new Date().toISOString().slice(0, 10) : undefined;
  if (!habilitada) delete estado.habilitaciones[claseId];
  toast(habilitada ? '🔓 Clase habilitada: los alumnos la ven' : '🔒 Clase deshabilitada: oculta para los alumnos');
  renderGeneral();
  renderClases();
  llenarSelectAsistencia();
}

// ── Asistencia ─────────────────────────────────────────────────────────────
function llenarSelectAsistencia() {
  const sel = document.getElementById('pClaseAsis');
  const clases = clasesEnOrden();
  sel.innerHTML = clases.map((cl) => {
    const hab = (estado.habilitaciones || {})[cl.id];
    return `<option value="${esc(cl.id)}">${hab ? '✔' : '·'} ${esc(cl.titulo)}</option>`;
  }).join('');
  // default: la última habilitada; si no hay ninguna, la primera
  const habs = clases.filter((cl) => (estado.habilitaciones || {})[cl.id]);
  const def = habs.length ? habs[habs.length - 1].id : (clases[0] ? clases[0].id : '');
  if (def) sel.value = def;
  renderAsistencia();
}

function renderAsistenciaSelect() { llenarSelectAsistencia(); }

function renderAsistencia() {
  const id = document.getElementById('pClaseAsis').value;
  claseAsisActual = id;
  const caja = document.getElementById('pListaAsistencia');
  const marcas = (estado.asistencia || {})[id] || {};
  let p = 0, a = 0;
  caja.innerHTML = estado.alumnos.length ? '' : '<p class="sub">Sin alumnos cargados todavía.</p>';
  estado.alumnos.forEach((al) => {
    const m = marcas[al.id];
    const estadoM = m ? m.estado : '';
    if (estadoM === 'presente') p++;
    if (estadoM === 'ausente') a++;
    const fila = document.createElement('div');
    fila.className = 'p-asist-fila' + (estadoM === 'ausente' ? ' ausente' : estadoM === 'presente' ? '' : ' sin-marca');
    fila.innerHTML =
      `<span class="p-avatar">${esc(initials(al.nombre_completo))}</span>` +
      `<span class="p-asist-nombre"><b>${esc(al.nombre_completo)}</b><small>${esc(al.dia || '')}${al.horario ? ' ' + esc(al.horario) : ''}${m ? ` · marcado el ${fechaCorta(m.fecha)}` : ' · sin marcar'}</small></span>` +
      `<button type="button" class="btn btn-sm btn-pres ${estadoM === 'presente' ? 'sel' : ''}" data-al="${esc(al.id)}" data-est="presente">✓ Presente</button>` +
      `<button type="button" class="btn btn-sm btn-aus ${estadoM === 'ausente' ? 'sel' : ''}" data-al="${esc(al.id)}" data-est="ausente">✖ Ausente</button>`;
    caja.appendChild(fila);
  });
  document.getElementById('pCountP').textContent = `✔ ${p} presentes`;
  document.getElementById('pCountA').textContent = `✖ ${a} ausentes`;
  caja.querySelectorAll('[data-al]').forEach((b) => b.addEventListener('click', async () => {
    const marca = marcas[b.dataset.al];
    // clic en el mismo estado → sin-marcar (desmarcar)
    const nuevo = marca && marca.estado === b.dataset.est ? 'sin-marcar' : b.dataset.est;
    const res = await apiFetch('/prof/asistencia', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ claseId: claseAsisActual, alumnoId: b.dataset.al, estado: nuevo })
    });
    if (!res.ok) return toast((await res.json().catch(() => ({}))).error || 'No se pudo guardar.');
    estado.asistencia[claseAsisActual] = estado.asistencia[claseAsisActual] || {};
    if (nuevo === 'sin-marcar') delete estado.asistencia[claseAsisActual][b.dataset.al];
    else estado.asistencia[claseAsisActual][b.dataset.al] = { estado: nuevo, fecha: new Date().toISOString().slice(0, 10) };
    if (nuevo === 'ausente') toast('✖ Ausente: ese alumno no ve esta clase');
    if (nuevo === 'presente') toast('✓ Presente registrado');
    renderAsistencia();
  }));
}

// ── Alumnos del profesor: ABM ───────────────────────────────────────────────
function cursosDelProfesor() {
  return (estado && estado.cursosAsignados) ? estado.cursosAsignados : [];
}

function llenarCursosProfChecks() {
  const caja = document.getElementById('pAlumnoCursosChk');
  if (!caja) return;
  caja.innerHTML = '';
  cursosDelProfesor().forEach((c) => {
    const lab = document.createElement('label');
    lab.className = 'alta-curso-opt';
    lab.innerHTML = `<input type="checkbox" value="${esc(c.id)}"><span>${esc(c.emoji || '')} ${esc(c.nombre)}</span>`;
    caja.appendChild(lab);
  });
}

function leerCursosProfChecks() {
  const caja = document.getElementById('pAlumnoCursosChk');
  return caja ? [...caja.querySelectorAll('input:checked')].map((i) => i.value) : [];
}

function sugerirUsuarioProf(t) {
  const partes = String(t || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/\s+/).filter(Boolean);
  if (!partes.length) return '';
  return partes.length > 1 ? `${partes[0]}.${partes[partes.length - 1]}` : partes[0];
}

function abrirModalAlumnoProf(alumno = null) {
  llenarCursosProfChecks();
  const form = document.getElementById('pFormAlumno');
  form.reset();
  document.getElementById('pCredencialesBox').classList.add('hidden');
  form.style.display = '';
  if (alumno) {
    document.getElementById('pAlumnoId').value = alumno.id;
    document.getElementById('pModalAlumnoTitulo').textContent = 'Editar alumno';
    document.getElementById('pAlumnoNombre').value = alumno.nombre_completo || '';
    document.getElementById('pAlumnoUsuario').value = alumno.usuario || '';
    document.getElementById('pAlumnoEmail').value = alumno.email || '';
    document.getElementById('pAlumnoDni').value = alumno.dni || '';
    document.getElementById('pAlumnoTelefono').value = alumno.telefono || '';
    document.getElementById('pAlumnoDia').value = alumno.dia || '';
    document.getElementById('pAlumnoHorario').value = alumno.horario || '';
    const ids = Array.isArray(alumno.cursos) && alumno.cursos.length ? alumno.cursos : (alumno.curso ? [alumno.curso] : []);
    document.querySelectorAll('#pAlumnoCursosChk input').forEach((inp) => { inp.checked = ids.includes(inp.value); });
    document.getElementById('pAlumnoPass').value = '';
  } else {
    document.getElementById('pAlumnoId').value = '';
    document.getElementById('pModalAlumnoTitulo').textContent = 'Nuevo alumno';
    document.getElementById('pAlumnoPass').value = passwordCortaProf();
    // auto-marcar todos los cursos del profesor
    document.querySelectorAll('#pAlumnoCursosChk input').forEach((inp) => { inp.checked = true; });
  }
  document.getElementById('pModalAlumno').classList.remove('hidden');
}

function cerrarModalAlumnoProf() {
  document.getElementById('pModalAlumno').classList.add('hidden');
  cargar(); // refrescar estado (alumnos)
}

async function fidsDeCursos(ids) {
  const out = [];
  for (const id of ids) {
    try {
      const res = await apiFetch(`/curso/${encodeURIComponent(id)}`);
      if (!res.ok) continue;
      const d = await res.json();
      for (const m of d.modulos || []) for (const cl of m.clases || []) for (const f of cl.archivos || []) if (f.fid && !out.includes(f.fid)) out.push(f.fid);
    } catch { /* silencioso */ }
  }
  return out;
}

async function guardarAlumnoProf(e) {
  e.preventDefault();
  const id = document.getElementById('pAlumnoId').value;
  const cursos = leerCursosProfChecks();
  if (!cursos.length) { toast('Elegí al menos un curso.'); return; }
  const body = {
    nombre_completo: document.getElementById('pAlumnoNombre').value.trim(),
    usuario: document.getElementById('pAlumnoUsuario').value.trim(),
    email: document.getElementById('pAlumnoEmail').value.trim(),
    dni: document.getElementById('pAlumnoDni').value.trim(),
    telefono: document.getElementById('pAlumnoTelefono').value.trim(),
    dia: document.getElementById('pAlumnoDia').value.trim(),
    horario: document.getElementById('pAlumnoHorario').value.trim(),
    cursos,
    password: document.getElementById('pAlumnoPass').value.trim()
  };
  if (!body.nombre_completo || !body.usuario) { toast('Falta nombre o usuario.'); return; }
  try {
    // auto-habilitar todos los materiales de los cursos seleccionados
    const fids = await fidsDeCursos(cursos);
    body.permisos = fids;
    let res;
    if (id) {
      res = await apiFetch(`/alumnos/${encodeURIComponent(id)}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'No se pudo guardar.');
      toast('✓ Alumno actualizado');
      cerrarModalAlumnoProf();
    } else {
      res = await apiFetch('/alumnos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'No se pudo guardar.');
      const box = document.getElementById('pCredencialesBox');
      box.classList.remove('hidden');
      box.innerHTML =
        `<p>Compartí con <b>${esc(d.alumno.nombre_completo)}</b> sus datos para entrar al aula:</p>` +
        `<div class="g-cred-fila">Usuario <code>${esc(d.alumno.usuario)}</code></div>` +
        `<div class="g-cred-fila">Contraseña <code>${esc(d.password)}</code></div>` +
        `<p class="sub">Entrada: <code>itc-clases.vercel.app</code></p>` +
        `<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:10px;flex-wrap:wrap"><button type="button" class="btn btn-primary btn-sm" id="pBtnOtroAlumno">➕ Registrar otro</button><button type="button" class="btn btn-ghost btn-sm" id="pBtnCredListo">Listo ✕</button></div>`;
      form.style.display = 'none';
      toast('✓ Alumno creado');
      document.getElementById('pBtnOtroAlumno').addEventListener('click', () => abrirModalAlumnoProf());
      document.getElementById('pBtnCredListo').addEventListener('click', cerrarModalAlumnoProf);
      cargar(); // la lista se refresca en vivo, sin cerrar ni recargar
    }
  } catch (err) {
    toast(err.message);
  }
}

async function borrarAlumnoProf(a) {
  if (!confirm(`¿Borrar el alumno ${a.nombre_completo}? Perderá el acceso.`)) return;
  const res = await apiFetch(`/alumnos/${encodeURIComponent(a.id)}`, { method: 'DELETE' });
  if (!res.ok) return toast((await res.json().catch(() => ({}))).error || 'No se pudo borrar.');
  toast('Alumno borrado');
  cargar();
}

async function cambiarClaveAlumnoProf(a) {
  if (!confirm(`¿Generar una contraseña nueva para ${a.nombre_completo}?`)) return;
  const res = await apiFetch(`/alumnos/${encodeURIComponent(a.id)}/password`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  const d = await res.json();
  if (!res.ok) return toast(d.error || 'No se pudo cambiar la clave.');
  const box = document.getElementById('pCredencialesBox');
  document.getElementById('pModalAlumno').classList.remove('hidden');
  document.getElementById('pFormAlumno').style.display = 'none';
  box.classList.remove('hidden');
  box.innerHTML =
    `<p>🔑 Nueva clave para <b>${esc(a.nombre_completo)}</b>:</p>` +
    `<div class="g-cred-fila">Usuario <code>${esc(a.usuario)}</code></div>` +
    `<div class="g-cred-fila">Contraseña <code>${esc(d.password)}</code></div>` +
    `<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:10px"><button type="button" class="btn btn-ghost btn-sm" id="pBtnCredListo">Listo ✕</button></div>`;
  document.getElementById('pBtnCredListo').addEventListener('click', cerrarModalAlumnoProf);
  toast('✓ Clave actualizada');
}

function passwordCortaProf() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const dig = '23456789';
  const s = (arr, n) => Array.from({ length: n }, () => arr[Math.floor(Math.random() * arr.length)]).join('');
  return `ITC${s(abc, 2)}${s(dig, 3)}`;
}

// ── fin alumnos profesor ─────────────────────────────────────────────────────

// ── Mis Prácticas: archivos que el docente sube para una clase ─────────────
let practicasMias = [];

function llenarSelectPracticas() {
  const sel = document.getElementById('pPractClase');
  if (!sel) return;
  const clases = clasesEnOrden();
  sel.innerHTML = clases.map((cl) => `<option value="${esc(cl.id)}">${esc(cl.titulo)}</option>`).join('');
}

async function cargarPracticas() {
  try {
    const res = await apiFetch('/prof/practicas');
    if (res.status === 401) return logout();
    if (!res.ok) return;
    const d = await res.json();
    practicasMias = d.practicas || [];
    renderPracticas();
  } catch { /* silencioso: la lista no es critica */ }
}

function renderPracticas() {
  const sub = document.getElementById('pSubPracticas');
  const caja = document.getElementById('pListaPracticas');
  if (!caja) return;
  sub.textContent = `${practicasMias.length} práctica${practicasMias.length === 1 ? '' : 's'} subida${practicasMias.length === 1 ? '' : 's'} de tu curso. Los alumnos las ven dentro de la clase, junto a los materiales.`;
  caja.innerHTML = '';
  if (!practicasMias.length) {
    caja.innerHTML = '<p class="sub">Todavía no subiste prácticas. Elegí una clase arriba, traé un archivo y dale a Subir.</p>';
    return;
  }
  // título de cada clase según el catálogo activo
  const titulos = {};
  for (const cl of clasesEnOrden()) titulos[cl.id] = cl.titulo;
  practicasMias.forEach((p) => {
    const fila = document.createElement('div');
    fila.className = 'p-mat-fila';
    fila.innerHTML =
      `<span class="p-mat-emoji" aria-hidden="true">🧩</span>` +
      `<span class="p-mat-nombre">${esc(p.nombre)}` +
      `<small>${esc(titulos[p.claseId] || p.claseId || '--')}${p.size ? ' · ' + fmtSize(p.size) : ''}${p.fechaLimite ? ' · ⏰ vence ' + esc(p.fechaLimite) : ''}${p.creado ? ' · ' + fechaCorta(String(p.creado).slice(0, 10)) : ''}</small></span>`;
    const acciones = document.createElement('span');
    acciones.className = 'p-mat-acciones';
    // mismo endpoint que el alumno usa; el token va en la URL porque la
    // pestaña nueva no puede mandar Authorization
    const url = `/api/practicas/${encodeURIComponent(p.id)}/file?t=${encodeURIComponent(getToken())}`;
    const ver = document.createElement('button');
    ver.type = 'button';
    ver.className = 'btn btn-ghost btn-sm';
    ver.textContent = '👁 Ver';
    ver.title = 'Abrir la práctica (pestaña nueva)';
    ver.addEventListener('click', () => window.open(url, '_blank', 'noopener'));
    const bajo = document.createElement('a');
    bajo.className = 'btn btn-ghost btn-sm';
    bajo.textContent = '⬇ Descargar';
    bajo.href = url + '&dl=1';
    // marca/desmarca como practica CLAVE (semaforo M2): si vence sin entregar, rojo
    const btnClave = document.createElement('button');
    btnClave.type = 'button';
    btnClave.className = 'btn btn-ghost btn-sm';
    btnClave.textContent = p.clave ? '🔑 Clave' : '🥈 Normal';
    btnClave.title = p.clave
      ? 'Es una práctica CLAVE: si vence sin entregar sale ROJO en el semáforo. Clic para pasarla a normal.'
      : 'Marcar como práctica CLAVE: si vence sin entregar sale ROJO en el semáforo.';
    btnClave.addEventListener('click', () => alternarClave(p));
    const borrar = document.createElement('button');
    borrar.type = 'button';
    borrar.className = 'btn btn-ghost btn-sm';
    borrar.textContent = '🗑️';
    borrar.title = 'Borrar práctica';
    borrar.addEventListener('click', () => borrarPractica(p));
    acciones.appendChild(ver);
    acciones.appendChild(bajo);
    acciones.appendChild(btnClave);
    acciones.appendChild(borrar);
    fila.appendChild(acciones);
    caja.appendChild(fila);
  });
}

async function subirPractica() {
  const sel = document.getElementById('pPractClase');
  const fileInput = document.getElementById('pPractFile');
  if (!sel || !sel.value) { toast('Elegí una clase.'); return; }
  const file = fileInput.files && fileInput.files[0];
  if (!file) { toast('Elegí el archivo de la práctica.'); return; }
  if (file.size > 6 * 1024 * 1024) { toast('El archivo supera los 6 MB.'); return; }
  const btn = document.getElementById('pBtnSubirPractica');
  btn.disabled = true;
  try {
    // el archivo viaja en base64 dentro del JSON (mismo formulario, sin multipart)
    const b64 = await new Promise((ok, fail) => {
      const r = new FileReader();
      r.onload = () => ok(String(r.result).split(',')[1]);
      r.onerror = () => fail(new Error('No se pudo leer el archivo.'));
      r.readAsDataURL(file);
    });
    const res = await apiFetch('/prof/practicas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ claseId: sel.value, nombre: file.name, mime: file.type, data: b64, fechaLimite: (document.getElementById('pPractFecha') || {}).value || '' })
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d.error || 'No se pudo subir la práctica.');
    toast('✓ Práctica subida: los alumnos la ven en la clase');
    fileInput.value = '';
    cargarPracticas();
  } catch (e) {
    toast(e.message);
  } finally {
    btn.disabled = false;
  }
}

async function borrarPractica(p) {
  if (!confirm(`¿Borrar la práctica "${p.nombre}"?`)) return;
  const res = await apiFetch(`/prof/practicas/${encodeURIComponent(p.id)}`, { method: 'DELETE' });
  if (!res.ok) return toast((await res.json().catch(() => ({}))).error || 'No se pudo borrar.');
  toast('Práctica borrada');
  cargarPracticas();
}

// marca o desmarca la practica como CLAVE (semaforo M2)
async function alternarClave(p) {
  const res = await apiFetch(`/prof/practicas/${encodeURIComponent(p.id)}/clave`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clave: !p.clave })
  });
  if (!res.ok) return toast((await res.json().catch(() => ({}))).error || 'No se pudo marcar.');
  toast(p.clave ? 'Paso a práctica normal (amarillo si vence).' : 'Marcada como CLAVE (rojo si vence sin entregar).');
  cargarPracticas();
}

// ── fin prácticas ────────────────────────────────────────────────────────────

// ── Entregas: lo que los alumnos mandan y su corrección ────────────────────
let entregasMias = [];
let entregasCargadas = false;

function llenarSelectEntregas() {
  const sel = document.getElementById('pEntClase');
  if (!sel) return;
  const clases = clasesEnOrden();
  sel.innerHTML = '<option value="">Todas las clases</option>' +
    clases.map((cl) => `<option value="${esc(cl.id)}">${esc(cl.titulo)}</option>`).join('');
}

async function cargarEntregas() {
  try {
    const res = await apiFetch('/prof/entregas');
    if (res.status === 401) return logout();
    if (!res.ok) return;
    const d = await res.json();
    entregasMias = d.entregas || [];
    entregasCargadas = true;
    renderEntregas();
  } catch { /* silencioso: la lista no es critica */ }
}

function renderEntregas() {
  const sub = document.getElementById('pSubEntregas');
  const caja = document.getElementById('pListaEntregas');
  if (!caja) return;
  const selClase = document.getElementById('pEntClase');
  const selFiltro = document.getElementById('pEntFiltro');
  const clase = selClase ? selClase.value : '';
  const filtro = selFiltro ? selFiltro.value : '';
  const titulos = {};
  for (const cl of clasesEnOrden()) titulos[cl.id] = cl.titulo;
  let rows = entregasMias.filter((e) => (!clase || String(e.claseId) === clase) && (!filtro || e.estado === filtro));
  const sinCorregir = entregasMias.filter((e) => e.estado === 'entregada').length;
  sub.textContent = `${entregasMias.length} entrega${entregasMias.length === 1 ? '' : 's'} de tu curso · ${sinCorregir} sin corregir. Lo que corrijas lo ve el alumno en su clase.`;
  caja.innerHTML = '';
  if (!rows.length) {
    caja.innerHTML = '<p class="sub">' + (entregasMias.length ? 'Ninguna entrega con ese filtro.' : 'Todavía no hay entregas. Cuando un alumno entregue, aparece acá y en su clase.') + '</p>';
    return;
  }
  rows.forEach((e) => {
    const fila = document.createElement('div');
    fila.className = 'p-mat-fila';
    const esLink = e.tipo === 'enlace';
    const estado = e.estado === 'corregida'
      ? `✅ Corregida${e.nota !== null && e.nota !== undefined ? ' · ' + e.nota + '/10' : ''}`
      : '⏳ Sin corregir';
    fila.innerHTML =
      `<span class="p-mat-emoji" aria-hidden="true">${esLink ? '🔗' : '📤'}</span>` +
      `<span class="p-mat-nombre">${esc(esLink ? 'Trabajo por enlace' : e.nombre)}` +
      `<small>${esc(e.alumnoNombre || e.alumnoId)} · ${esc(titulos[e.claseId] || e.claseId || '--')}` +
      `${e.practicaNombre ? ' · responde a: ' + esc(e.practicaNombre) : ''}` +
      `${e.creado ? ' · ' + fechaCorta(String(e.creado).slice(0, 10)) : ''} · ${estado}` +
      `${e.devolucion ? ' · 💬 ' + esc(e.devolucion.slice(0, 60)) + (e.devolucion.length > 60 ? '…' : '') : ''}</small></span>`;
    const acciones = document.createElement('span');
    acciones.className = 'p-mat-acciones';
    if (esLink) {
      const abrir = document.createElement('button');
      abrir.type = 'button';
      abrir.className = 'btn btn-ghost btn-sm';
      abrir.textContent = '🔗 Abrir';
      abrir.addEventListener('click', () => window.open(e.enlace, '_blank', 'noopener'));
      acciones.appendChild(abrir);
    } else {
      const url = `/api/entregas/${encodeURIComponent(e.id)}/file?t=${encodeURIComponent(getToken())}`;
      const ver = document.createElement('button');
      ver.type = 'button';
      ver.className = 'btn btn-ghost btn-sm';
      ver.textContent = '👁 Ver';
      ver.addEventListener('click', () => window.open(url, '_blank', 'noopener'));
      const bajo = document.createElement('a');
      bajo.className = 'btn btn-ghost btn-sm';
      bajo.textContent = '⬇ Descargar';
      bajo.href = url + '&dl=1';
      acciones.appendChild(ver);
      acciones.appendChild(bajo);
    }
    const cor = document.createElement('button');
    cor.type = 'button';
    cor.className = 'btn btn-primary btn-sm';
    cor.textContent = e.estado === 'corregida' ? '✏️ Recorregir' : '✅ Corregir';
    cor.addEventListener('click', () => abrirCorreccion(e, fila));
    const bor = document.createElement('button');
    bor.type = 'button';
    bor.className = 'btn btn-ghost btn-sm';
    bor.textContent = '🗑️';
    bor.title = 'Borrar entrega';
    bor.addEventListener('click', () => borrarEntrega(e));
    acciones.appendChild(cor);
    acciones.appendChild(bor);
    fila.appendChild(acciones);
    caja.appendChild(fila);
  });
}

function abrirCorreccion(e, fila) {
  // evita formularios duplicados
  const viejo = fila.parentElement.querySelector('.form-correccion');
  if (viejo) viejo.remove();
  const form = document.createElement('div');
  form.className = 'form-correccion p-card';
  form.style.cssText = 'margin:6px 0 12px;padding:12px;display:flex;flex-direction:column;gap:8px';
  const info = document.createElement('b');
  info.textContent = (e.alumnoNombre || e.alumnoId) + ' — ' + (e.nombre || 'Trabajo por enlace');
  const filaNota = document.createElement('div');
  filaNota.style.cssText = 'display:flex;gap:10px;align-items:center;flex-wrap:wrap';
  const nota = document.createElement('input');
  nota.type = 'number';
  nota.min = '0';
  nota.max = '10';
  nota.step = '0.5';
  nota.placeholder = 'Nota 0 a 10 (opcional)';
  nota.value = (e.nota !== null && e.nota !== undefined) ? String(e.nota) : '';
  nota.style.cssText = 'width:180px';
  filaNota.appendChild(nota);
  form.appendChild(info);
  form.appendChild(filaNota);
  const dev = document.createElement('textarea');
  dev.placeholder = 'Devolución para el alumno (qué está bien, qué ajustar...)';
  dev.rows = 3;
  dev.value = e.devolucion || '';
  form.appendChild(dev);
  const filaBtn = document.createElement('div');
  filaBtn.style.cssText = 'display:flex;gap:8px';
  const ok = document.createElement('button');
  ok.type = 'button';
  ok.className = 'btn btn-primary btn-sm';
  ok.textContent = 'Guardar corrección';
  const cancelar = document.createElement('button');
  cancelar.type = 'button';
  cancelar.className = 'btn btn-ghost btn-sm';
  cancelar.textContent = 'Cancelar';
  cancelar.addEventListener('click', () => form.remove());
  ok.addEventListener('click', async () => {
    ok.disabled = true;
    try {
      const res = await apiFetch(`/prof/entregas/${encodeURIComponent(e.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nota: nota.value === '' ? null : nota.value, devolucion: dev.value })
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'No se pudo guardar.');
      toast('✓ Corrección guardada: el alumno la ve en su clase');
      form.remove();
      await cargarEntregas();
    } catch (err) {
      toast(err.message);
    } finally {
      ok.disabled = false;
    }
  });
  filaBtn.appendChild(ok);
  filaBtn.appendChild(cancelar);
  form.appendChild(filaBtn);
  fila.after(form);
}

async function borrarEntrega(e) {
  if (!confirm(`¿Borrar la entrega de ${e.alumnoNombre || e.alumnoId}?`)) return;
  const res = await apiFetch(`/prof/entregas/${encodeURIComponent(e.id)}`, { method: 'DELETE' });
  if (!res.ok) return toast((await res.json().catch(() => ({}))).error || 'No se pudo borrar.');
  toast('Entrega borrada');
  cargarEntregas();
}

// ── fin entregas ────────────────────────────────────────────────────────────

// ── Recuperaciones con cupos (M4) ──────────────────────────────────────────
let recupMias = [];

async function cargarRecuperaciones() {
  try {
    const res = await apiFetch('/prof/recuperaciones');
    if (res.status === 401) return logout();
    if (!res.ok) return;
    recupMias = (await res.json()).recuperaciones || [];
    renderRecuperaciones();
  } catch { /* silencioso */ }
}

function renderRecuperaciones() {
  const sub = document.getElementById('pSubRecuperaciones');
  const caja = document.getElementById('pListaRecuperaciones');
  if (!caja) return;
  const selFiltro = document.getElementById('pRecFiltro');
  const filtro = selFiltro ? selFiltro.value : '';
  const rows = recupMias.filter((r) => !filtro || r.estado === filtro);
  const pendientes = recupMias.filter((r) => r.estado === 'pendiente').length;
  sub.textContent = `${pendientes} pendiente${pendientes === 1 ? '' : 's'} de ${recupMias.length} pedido${recupMias.length === 1 ? '' : 's'} de tus cursos. Aprobar la de un menor sugiere avisar a su tutor (hablá con la familia).`;
  caja.innerHTML = '';
  if (!rows.length) {
    caja.innerHTML = '<p class="sub">' + (recupMias.length ? 'Ningún pedido con ese filtro.' : 'Cuando un alumno pida una recuperación, aparece acá y le resta un cupo.') + '</p>';
    return;
  }
  const icono = { pendiente: '⏳', aprobada: '✅', rechazada: '❌' };
  rows.forEach((r) => {
    const fila = document.createElement('div');
    fila.className = 'p-mat-fila';
    fila.innerHTML =
      `<span class="p-mat-emoji" aria-hidden="true">${icono[r.estado] || '🎟️'}</span>` +
      `<span class="p-mat-nombre">${esc(r.alumnoNombre || r.alumnoId)}<small>${esc(r.claseTitulo || r.claseId)}` +
      `${r.fecha ? ' · pedido ' + fechaCorta(String(r.fecha).slice(0, 10)) : ''} · ${esc(r.estado)}` +
      `${r.resueltoPor ? ' · resuelto por ' + esc(r.resueltoPor) : ''}</small></span>`;
    const acciones = document.createElement('span');
    acciones.className = 'p-mat-acciones';
    if (r.estado === 'pendiente') {
      const ok = document.createElement('button');
      ok.type = 'button';
      ok.className = 'btn btn-primary btn-sm';
      ok.textContent = '✅ Aprobar';
      ok.addEventListener('click', () => resolverRecuperacion(r, 'aprobada', false));
      const no = document.createElement('button');
      no.type = 'button';
      no.className = 'btn btn-ghost btn-sm';
      no.textContent = '❌ Rechazar';
      no.addEventListener('click', () => resolverRecuperacion(r, 'rechazada', false));
      const noDev = document.createElement('button');
      noDev.type = 'button';
      noDev.className = 'btn btn-ghost btn-sm';
      noDev.textContent = '❌↩️ Rechazar + devolver cupo';
      noDev.title = 'Rechaza y le devuelve el cupo al alumno';
      noDev.addEventListener('click', () => resolverRecuperacion(r, 'rechazada', true));
      acciones.appendChild(ok);
      acciones.appendChild(no);
      acciones.appendChild(noDev);
    }
    fila.appendChild(acciones);
    caja.appendChild(fila);
  });
}

async function resolverRecuperacion(r, estado, devolverCupo) {
  const res = await apiFetch('/prof/recuperaciones', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ alumnoId: r.alumnoId, claseId: r.claseId, estado, devolverCupo })
  });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) return toast(d.error || 'No se pudo resolver.');
  toast(estado === 'aprobada' ? '✓ Recuperación aprobada' : (devolverCupo ? '✓ Rechazada y cupo devuelto' : '✓ Rechazada (el cupo queda consumido)'));
  cargarRecuperaciones();
}

async function renovarCupos(a) {
  const res = await apiFetch(`/prof/alumnos/${encodeURIComponent(a.id)}/cupos`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ suma: 1 })
  });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) return toast(d.error || 'No se pudo renovar.');
  toast(`✓ Cupos renovados: ${d.cupos.restantes}/${d.cupos.total} disponibles`);
  cargar();
}

// ── fin recuperaciones ──────────────────────────────────────────────────────

// ── nav + boot ─────────────────────────────────────────────────────────────
  // —— WhatsApp: aviso pre-armado por curso + correo confirmable (etapa 1) ——
  async function cargarWhatsApp(cursoId = '') {
    try {
      const d = await apiFetch('/prof/wa' + (cursoId ? `?curso=${encodeURIComponent(cursoId)}` : ''));
      const sel = document.getElementById('pWaCurso');
      if (sel) {
        sel.innerHTML = (d.cursos || []).map((c) => `<option value="${esc(c.id)}" ${c.id === d.curso ? 'selected' : ''}>${esc(c.nombre)}</option>`).join('');
        sel.onchange = () => cargarWhatsApp(sel.value);
      }
      const g = document.getElementById('pWaGrupo');
      if (g) g.value = d.grupoUrl || '';
      const t = document.getElementById('pWaTexto');
      if (t) t.value = d.texto || '';
      pintarCorreo(d.correo, d.smtp);
    } catch (e) { toast(e.message); }
  }

  /* estado del correo del docente: chip verde/amarillo + inputs precargados */
  function pintarCorreo(correo, smtp) {
    const c = correo || {};
    const estado = document.getElementById('pWaEmailEstado');
    const inEmail = document.getElementById('pWaEmail');
    if (inEmail && c.email) inEmail.value = c.email;
    if (estado) {
      estado.textContent = c.emailOk ? '✅ Confirmado' : (c.email ? '⚠️ Sin confirmar' : '⚠️ Cargá tu correo');
      estado.style.color = c.emailOk ? '#16a34a' : '#b45309';
    }
    const nota = document.getElementById('pWaEmailNota');
    if (nota && !c.emailOk && smtp === false && c.email) {
      nota.textContent = 'El correo del aula todavía no puede enviar (SMTP sin configurar): el código te aparece como aviso al pedirlo, para que puedas confirmar ya.';
    }
  }

  async function guardarWaGrupo() {
    try {
      const sel = document.getElementById('pWaCurso');
      const g = document.getElementById('pWaGrupo');
      const r = await apiFetch('/prof/wa', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cursoId: sel ? sel.value : '', grupoUrl: g ? g.value : '' }) });
      if (g) g.value = r.grupoUrl || '';
      toast(r.grupoUrl ? 'Link del grupo guardado para este curso.' : 'Link del grupo borrado.');
    } catch (e) { toast(e.message); }
  }

  async function pedirCodigoWa() {
    try {
      const inEmail = document.getElementById('pWaEmail');
      const r = await apiFetch('/prof/email', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: inEmail ? inEmail.value : '' }) });
      const inCod = document.getElementById('pWaCodigo');
      if (r.codigo && inCod) {
        inCod.value = r.codigo;
        toast('El correo del aula todavía no puede enviar: tu código es ' + r.codigo + ' (ya cargado en el campo).');
      } else {
        toast('Código enviado a ' + r.email + '. Revisá tu correo y cargalo acá.');
      }
    } catch (e) { toast(e.message); }
  }

  async function confirmarCodigoWa() {
    try {
      const inCod = document.getElementById('pWaCodigo');
      const r = await apiFetch('/prof/email/confirmar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ codigo: inCod ? inCod.value : '' }) });
      if (estado && estado.docente) estado.docente.emailOk = true;
      pintarCorreo({ email: r.email, emailOk: true }, undefined);
      if (inCod) inCod.value = '';
      toast('Correo confirmado: ya vas a recibir los avisos del aula.');
    } catch (e) { toast(e.message); }
  }

  function copiarWaTexto() {
    const t = document.getElementById('pWaTexto');
    if (!t) return;
    const listo = () => toast('Texto copiado: pegalo en tu grupo.');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(t.value).then(listo, () => { t.select(); document.execCommand('copy'); listo(); });
    } else {
      t.select();
      document.execCommand('copy');
      listo();
    }
  }

  function abrirWaGrupo() {
    const g = document.getElementById('pWaGrupo');
    const url = String((g && g.value) || '').trim();
    if (!url) { toast('Primero cargá y guardá el link del grupo de este curso.'); return; }
    window.open(url, '_blank', 'noopener');
  }

  function compartirWa() {
    const t = document.getElementById('pWaTexto');
    if (!t || !t.value) return;
    window.open('https://wa.me/?text=' + encodeURIComponent(t.value), '_blank', 'noopener');
  }

document.addEventListener('DOMContentLoaded', () => {
  // vista previa: el admin abrió /profesor#pi=<token>. El token va a memoria,
  // se limpia el hash de la URL y la sesión del admin no se toca.
  const pi = (location.hash.match(/[#&]pi=([^&]+)/) || [])[1];
  if (pi) {
    setPreviewToken(decodeURIComponent(pi));
    history.replaceState(null, '', location.pathname + location.search);
  }

  document.querySelectorAll('.p-nav-item').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('.p-nav-item').forEach((x) => x.classList.remove('activo'));
    b.classList.add('activo');
    document.querySelectorAll('section[data-panel]').forEach((s) => s.classList.toggle('hidden', s.dataset.panel !== b.dataset.sec));
  }));

  const salir = () => logout();
  document.getElementById('pLogout').addEventListener('click', salir);
  const l2 = document.getElementById('pLogout2');
  if (l2) l2.addEventListener('click', salir);
  const cerrarPreview = document.getElementById('pPreviewCerrar');
  if (cerrarPreview) cerrarPreview.addEventListener('click', salir);

  // modales de ver/presentar clase
  document.getElementById('pMaterialesCerrar').addEventListener('click', () => document.getElementById('pMateriales').classList.add('hidden'));
  document.getElementById('pPantallaCerrar').addEventListener('click', cerrarPantalla);
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!document.getElementById('pPantalla').classList.contains('hidden')) { cerrarPantalla(); return; }
    if (!document.getElementById('pMateriales').classList.contains('hidden')) document.getElementById('pMateriales').classList.add('hidden');
  });

  document.getElementById('pClaseAsis').addEventListener('change', renderAsistencia);
  const selCurso = document.getElementById('pCursoSel');
  if (selCurso) selCurso.addEventListener('change', () => cargar(selCurso.value));

  // prácticas: wiring
  const btnSubPract = document.getElementById('pBtnSubirPractica');
  if (btnSubPract) btnSubPract.addEventListener('click', subirPractica);
  document.querySelectorAll('.p-nav-item').forEach((b) => {
    // al entrar a la sección refrescamos la lista (queda al día)
    if (b.dataset.sec === 'practicas') b.addEventListener('click', () => { llenarSelectPracticas(); cargarPracticas(); });
    if (b.dataset.sec === 'entregas') b.addEventListener('click', () => { llenarSelectEntregas(); cargarEntregas(); });
    if (b.dataset.sec === 'recuperaciones') b.addEventListener('click', cargarRecuperaciones);
    if (b.dataset.sec === 'whatsapp') b.addEventListener('click', () => cargarWhatsApp());
  });

  // whatsapp: wiring
  const btnWaGuardar = document.getElementById('pBtnWaGuardar');
  if (btnWaGuardar) {
    btnWaGuardar.addEventListener('click', guardarWaGrupo);
    document.getElementById('pBtnWaRegenerar').addEventListener('click', () => cargarWhatsApp());
    document.getElementById('pBtnWaCopiar').addEventListener('click', copiarWaTexto);
    document.getElementById('pBtnWaAbrir').addEventListener('click', abrirWaGrupo);
    document.getElementById('pBtnWaCompartir').addEventListener('click', compartirWa);
    document.getElementById('pBtnWaEmail').addEventListener('click', pedirCodigoWa);
    document.getElementById('pBtnWaConfirmar').addEventListener('click', confirmarCodigoWa);
  }

  // entregas: wiring
  const btnEnt = document.getElementById('pBtnVerEntregas');
  if (btnEnt) btnEnt.addEventListener('click', () => { llenarSelectEntregas(); cargarEntregas(); });
  const selEntClase = document.getElementById('pEntClase');
  if (selEntClase) selEntClase.addEventListener('change', renderEntregas);
  const selEntFiltro = document.getElementById('pEntFiltro');
  if (selEntFiltro) selEntFiltro.addEventListener('change', renderEntregas);

  // recuperaciones: wiring
  const btnRec = document.getElementById('pBtnVerRecuperaciones');
  if (btnRec) btnRec.addEventListener('click', cargarRecuperaciones);
  const selRecFiltro = document.getElementById('pRecFiltro');
  if (selRecFiltro) selRecFiltro.addEventListener('change', renderRecuperaciones);

  // alumnos: wiring
  const btnNuevoAl = document.getElementById('pBtnNuevoAlumno');
  if (btnNuevoAl) {
    btnNuevoAl.addEventListener('click', () => abrirModalAlumnoProf());
    document.getElementById('pBtnRefreshAlumnos').addEventListener('click', () => cargar());
    document.getElementById('pModalAlumnoCerrar').addEventListener('click', cerrarModalAlumnoProf);
    document.getElementById('pModalAlumnoCancelar').addEventListener('click', cerrarModalAlumnoProf);
    document.getElementById('pFormAlumno').addEventListener('submit', guardarAlumnoProf);
    document.getElementById('pBtnGenPassAlumno').addEventListener('click', () => {
      document.getElementById('pAlumnoPass').value = passwordCortaProf();
    });
    // auto-sugerir usuario
    const inNombre = document.getElementById('pAlumnoNombre');
    const inUsuario = document.getElementById('pAlumnoUsuario');
    let tocado = false;
    inUsuario.addEventListener('input', () => { tocado = true; });
    inNombre.addEventListener('input', () => { if (!tocado) inUsuario.value = sugerirUsuarioProf(inNombre.value); });
  }

  if (esVistaPrevia()) {
    // banner arriba + header sin nombre (el docente aparece en el banner)
    const banner = document.getElementById('pBannerPreview');
    if (banner) {
      banner.classList.remove('hidden');
      document.body.classList.add('en-preview');
    }
    renderHeader('');
    cargar();
    return;
  }

  if (!requireAuth('')) return;
  const tipo = localStorage.getItem('itc_clases_tipo');
  if (tipo === 'alumno') return (location.href = '/alumno');
  if (tipo !== 'profesor') return (location.href = '/gestor');
  cargar();
});
