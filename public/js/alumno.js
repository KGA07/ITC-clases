'use strict';
// Aula del alumno: solo muestra el curso asignado y los materiales
// habilitados material por material por el docente.
// 1 solo pedido (el bulk de /alumno/catalogo trae las clases CON sus
// archivos permitidos) + barra de progreso + búsqueda local + marcas "vista".

const modal = document.getElementById('modal');
const modalFrame = document.getElementById('modalFrame');

// clases marcadas como vistas (por alumno, en este navegador)
const VISTOS_KEY = 'itc_alumno_vistas';
const leidos = new Set(JSON.parse(localStorage.getItem(VISTOS_KEY) || '[]'));

function guardarVistos() {
  localStorage.setItem(VISTOS_KEY, JSON.stringify([...leidos]));
}

let _cursos = []; // catálogo bulk recibido (objeto completo)
let _sel = null; // curso abierto (null = grilla de cursos)
let _clasesOrden = []; // ids de las clases visibles en orden de lectura (flechas prev/next)
const _dudaCtx = { nombre: '', docente: null, curso: '' }; // para el boton de dudas por WhatsApp
let _cupos = { total: 2, usados: 0, restantes: 2 }; // saldo de recuperaciones (M4)

function abrirModal(url, nombre) {
  document.getElementById('modalTitle').textContent = nombre;
  modalFrame.src = url;
  modal.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}
function cerrarModal() {
  modal.classList.add('hidden');
  modalFrame.src = 'about:blank';
  document.body.style.overflow = '';
}
function idDriveDe(url) {
  const m = (String(url || '').match(/[?&]id=([A-Za-z0-9_-]+)/) || [])[1] || '';
  return m;
}

function accionesArchivo(f) {
  const wrap = document.createElement('div');
  wrap.className = 'acciones';

  if (f.embedUrl) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-primary btn-sm';
    btn.textContent = '▶ Abrir';
    btn.addEventListener('click', () => abrirModal(f.embedUrl, f.nombre));
    wrap.appendChild(btn);
    return wrap;
  }

  const idDrive = f.tipo === 'PDF' ? idDriveDe(f.url) : '';
  if (idDrive) {
    const ver = document.createElement('a');
    ver.className = 'btn btn-primary btn-sm';
    ver.href = `/visor?t=${encodeURIComponent(f.nombre)}&drive=${idDrive}`;
    ver.textContent = '👁 Ver';
    wrap.appendChild(ver);
  }
  if (f.url) {
    const a = document.createElement('a');
    a.className = 'btn btn-ghost btn-sm';
    a.href = f.url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = f.tipo === 'Carpeta' ? '📂 Abrir carpeta' : '⬇ Descargar';
    wrap.appendChild(a);
  }
  return wrap;
}

/* marca de clase vista */
function btnVisto(claseId) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'btn-visto' + (leidos.has(claseId) ? ' ok' : '');
  b.title = 'Marcar/desmarcar como clase vista';
  b.setAttribute('aria-pressed', leidos.has(claseId) ? 'true' : 'false');
  b.innerHTML = leidos.has(claseId)
    ? '<span class="v-icon">✔</span><span class="v-txt">Vista</span>'
    : '<span class="v-icon"></span><span class="v-txt">Marcar vista</span>';
  b.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (leidos.has(claseId)) leidos.delete(claseId);
    else leidos.add(claseId);
    guardarVistos();
    // persistir en la base (si falla la red, queda el respaldo local)
    apiFetch('/alumno/progreso', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ claseId, visto: leidos.has(claseId) }) }).catch(() => {});
    render();
    renderContinuar(_sel);
  });
  return b;
}

/* la clase se acaba de habilitar (badge NUEVA, 7 dias) */
function esNueva(cl) {
  if (!cl.fh) return false;
  const t = Date.parse(String(cl.fh));
  return !isNaN(t) && Date.now() - t <= 7 * 24 * 60 * 60 * 1000;
}

/* cartel NUEVA / ACTUALIZADO de la clase (Ola 2). El server calcula con la
   ultima vista guardada (v:) y las fechas de modificacion del catalogo; si
   no llegan, se cae al criterio viejo por fecha de habilitacion local. */
function etiquetaClase(cl) {
  const act = cl.actualizado === true;
  const nue = cl.actualizado === undefined && cl.nuevo === undefined
    ? (esNueva(cl) && !leidos.has(cl.id))
    : cl.nuevo === true;
  if (act) return ' <span class="badge-act" title="Hay material de esta clase actualizado despu&eacute;s de tu &uacute;ltima visita">ACTUALIZADO</span>';
  if (nue) return ' <span class="badge-nuevo" title="Clase habilitada hace poco: todav&iacute;a no la viste">NUEVA</span>';
  return '';
}

/* flechas prev/next: navega entre las clases habilitadas del curso */
function navClase(claseId) {
  const nav = document.createElement('div');
  nav.className = 'clase-nav';
  const i = _clasesOrden.indexOf(claseId);
  const prev = i > 0 ? _clasesOrden[i - 1] : null;
  const next = i > -1 && i < _clasesOrden.length - 1 ? _clasesOrden[i + 1] : null;
  nav.innerHTML =
    '<button type="button" class="cn-prev"' + (prev ? '' : ' disabled') + '>\u2190 Anterior</button>' +
    '<button type="button" class="cn-next"' + (next ? '' : ' disabled') + '>Siguiente \u2192</button>';
  if (prev || next) {
    const irA = (id) => {
      const det = document.getElementById('clase-' + id);
      if (det) { det.open = true; det.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
    };
    nav.querySelector('.cn-prev').addEventListener('click', () => irA(prev));
    nav.querySelector('.cn-next').addEventListener('click', () => irA(next));
  }
  return nav;
}

/* clase bloqueada: fila gris con candado y el motivo (no se puede abrir) */
function renderClaseBloqueada(cl) {
  const fila = document.createElement('div');
  fila.className = 'alumno-clase-bloqueada';
  fila.innerHTML =
    '<span class="b-icon" aria-hidden="true">\ud83d\udd12</span>' +
    '<span class="info"><b>' + esc(cl.titulo) + '</b>' +
    '<small>' + esc(cl.motivo || 'Todav\u00eda no disponible.') + '</small></span>';
  // recuperacion con cupos (M4): solo si el motivo es la ausencia de ese dia
  const esAusente = /ausente/i.test(String(cl.motivo || ''));
  if (esAusente || cl.recuperacion) {
    fila.appendChild(cajaRecuperacion(cl, fila));
  }
  return fila;
}

/* pide recuperacion de la clase gastando 1 cupo (M4) */
function cajaRecuperacion(cl, fila) {
  const caja = document.createElement('div');
  caja.className = 'rec-caja';
  caja.style.cssText = 'width:100%;display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:6px;padding-top:6px;border-top:1px dashed rgba(128,128,128,.3)';
  const estado = (cl.recuperacion || {}).estado;
  const fecha = cl.recuperacion && cl.recuperacion.fecha
    ? new Date(cl.recuperacion.fecha).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' }) : '';
  if (estado === 'aprobada') {
    caja.innerHTML = `<small style="color:var(--text-soft)">🎟 Recuperación aprobada${fecha ? ' el ' + esc(fecha) : ''} — coordiná con tu profesor cuándo la rendís.</small>`;
    return caja;
  }
  if (estado === 'pendiente') {
    caja.innerHTML = `<small style="color:var(--text-soft)">⏳ Pediste esta recuperación${fecha ? ' el ' + esc(fecha) : ''}: esperando que tu profesor la apruebe.</small>`;
    return caja;
  }
  const saldo = document.createElement('small');
  saldo.style.color = 'var(--text-soft)';
  saldo.textContent = `🎟 Recuperaciones disponibles: ${_cupos.restantes} de ${_cupos.total}`;
  caja.appendChild(saldo);
  if (_cupos.restantes <= 0) {
    const aviso = document.createElement('small');
    aviso.style.color = '#c0392b';
    aviso.textContent = 'Se te acabaron las recuperaciones: hablalo con tu profesor para que te las renueve.';
    caja.appendChild(aviso);
    return caja;
  }
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn btn-ghost btn-sm';
  btn.textContent = '🎟 Solicitar recuperación';
  btn.title = 'Usa 1 de tus recuperaciones para reponer esta clase';
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    try {
      const res = await apiFetch('/alumno/recuperaciones', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ claseId: cl.id })
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        alert(d.error || 'No se pudo pedir la recuperación.');
        btn.disabled = false;
        return;
      }
      _cupos = d.cupos || _cupos;
      cl.recuperacion = d.recuperacion || { estado: 'pendiente', fecha: new Date().toISOString() };
      // re-render de la fila con el estado nuevo
      const padre = fila.parentElement;
      if (padre) {
        const nueva = renderClaseBloqueada(cl);
        padre.replaceChild(nueva, fila);
      }
    } catch (e) {
      btn.disabled = false;
      alert('Error de red. Probá de nuevo.');
    }
  });
  caja.appendChild(btn);
  return caja;
}

/* botón de duda por clase: abre WhatsApp con el mensaje prellenado */
function btnDuda(cl) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'btn-duda';
  b.title = 'Consultar una duda sobre esta clase por WhatsApp';
  b.innerHTML = '<span class="w-icon">\uD83D\uDCAC</span><span class="v-txt">Consultar</span>';
  b.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const doc = _dudaCtx.docente || {};
    const texto = `Hola ${doc.nombre || 'profesor'}, soy ${_dudaCtx.nombre || 'un alumno'}` +
      `. \u00bfMe ayud\u00e1s con una duda de la clase "${cl.titulo}" del curso ${_dudaCtx.curso || ''}?`;
    let fono = String(doc.telefono || '').replace(/\D/g, '');
    if (fono.startsWith('0')) fono = '54' + fono.slice(1); // '011 ...' -> '5411...'
    // con numero del docente abre su chat directo; sin numero, WhatsApp deja elegir contacto
    const base = fono ? 'https://wa.me/' + fono : 'https://wa.me/';
    window.open(base + '?text=' + encodeURIComponent(texto), '_blank', 'noopener');
  });
  return b;
}

/* acciones de una practica subida por el docente (fila extra de la clase) */
function accionesPractica(p) {
  const wrap = document.createElement('div');
  wrap.className = 'acciones';
  const ext = (String(p.nombre || '').match(/\.[a-z0-9]+$/i) || [''])[0].toLowerCase();
  const alNavegador = ['.html', '.htm', '.pdf', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.txt'].includes(ext);
  // el token viaja en el query: una pestaña nueva no puede mandar Authorization
  const url = `/api/practicas/${encodeURIComponent(p.id)}/file?t=${encodeURIComponent(getToken())}`;
  if (alNavegador) {
    const ver = document.createElement('a');
    ver.className = 'btn btn-primary btn-sm';
    ver.textContent = '👁 Ver';
    ver.title = 'Abrir la practica';
    ver.href = url;
    ver.target = '_blank';
    ver.rel = 'noopener noreferrer';
    wrap.appendChild(ver);
  }
  const bajo = document.createElement('a');
  bajo.className = 'btn btn-ghost btn-sm';
  bajo.textContent = '⬇ Descargar';
  bajo.href = url + '&dl=1';
  wrap.appendChild(bajo);
  return wrap;
}

/* practicas del docente de una clase (listadas despues de los archivos) */
function renderPracticasDeClase(det, cl) {
  const prac = cl.practicas || [];
  if (!prac.length) return;
  const tituloFila = document.createElement('div');
  tituloFila.className = 'alumno-archivo';
  tituloFila.innerHTML = '<small style="font-weight:800;color:var(--text-soft);letter-spacing:.4px">🧩 PR&Aacute;CTICAS DEL DOCENTE</small>';
  det.appendChild(tituloFila);
  prac.forEach((p) => {
    const fila = document.createElement('div');
    fila.className = 'alumno-archivo';
    fila.innerHTML =
      `<span class="f-emoji" aria-hidden="true">🧩</span>` +
      `<span class="info"><b>${esc(p.nombre)}</b><small>Practica del docente${p.size ? ' · ' + fmtSize(p.size) : ''}${p.subidoPorNombre ? ' · ' + esc(p.subidoPorNombre) : ''}</small></span>`;
    fila.appendChild(accionesPractica(p));
    det.appendChild(fila);
  });
}

/* ── Entregas de trabajos: estado + formulario (M1) ─────────────────────
   El alumno entrega un archivo (hasta 6 MB) o un enlace en la clase; el
   docente corrige desde su panel y aca aparece el estado y la devolucion. */
const MAX_ENTREGA_MB = 6;

function archivoABase64(file) {
  return new Promise((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(',')[1] || '');
    r.onerror = no;
    r.readAsDataURL(file);
  });
}

function accionesEntrega(e) {
  const wrap = document.createElement('div');
  wrap.className = 'acciones';
  if (e.tipo === 'enlace') {
    const a = document.createElement('a');
    a.className = 'btn btn-primary btn-sm';
    a.textContent = '🔗 Abrir enlace';
    a.href = e.enlace || '#';
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    wrap.appendChild(a);
    return wrap;
  }
  const ext = (String(e.nombre || '').match(/\.[a-z0-9]+$/i) || [''])[0].toLowerCase();
  const alNavegador = ['.html', '.htm', '.pdf', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.txt'].includes(ext);
  const url = `/api/entregas/${encodeURIComponent(e.id)}/file?t=${encodeURIComponent(getToken())}`;
  if (alNavegador) {
    const ver = document.createElement('a');
    ver.className = 'btn btn-primary btn-sm';
    ver.textContent = '👁 Ver';
    ver.title = 'Abrir tu entrega';
    ver.href = url;
    ver.target = '_blank';
    ver.rel = 'noopener noreferrer';
    wrap.appendChild(ver);
  }
  const bajo = document.createElement('a');
  bajo.className = 'btn btn-ghost btn-sm';
  bajo.textContent = '⬇ Descargar';
  bajo.href = url + '&dl=1';
  wrap.appendChild(bajo);
  return wrap;
}

function filaEntrega(e) {
  const fila = document.createElement('div');
  fila.className = 'alumno-archivo';
  const esLink = e.tipo === 'enlace';
  const estado = e.estado === 'corregida'
    ? `✅ Corregida${e.nota !== null && e.nota !== undefined ? ` · nota ${e.nota}/10` : ''}`
    : '⏳ Entregada — esperando corrección';
  const fecha = e.creado ? new Date(e.creado).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' }) : '';
  fila.innerHTML =
    `<span class="f-emoji" aria-hidden="true">${esLink ? '🔗' : '📤'}</span>` +
    `<span class="info"><b>${esc(esLink ? 'Trabajo por enlace' : e.nombre)}</b>` +
    `<small>${estado}${fecha ? ' · ' + fecha : ''}${e.practicaNombre ? ' · responde a: ' + esc(e.practicaNombre) : ''}</small>` +
    (e.devolucion ? `<small class="f-desc">💬 ${esc(e.devolucion)}</small>` : '') +
    `</span>`;
  fila.appendChild(accionesEntrega(e));
  return fila;
}

function formEntrega(cl, caja) {
  const box = document.createElement('div');
  box.className = 'alumno-archivo';
  const mias = cl.entregas || [];
  box.innerHTML =
    `<span class="f-emoji" aria-hidden="true">➕</span>` +
    `<span class="info"><b>${mias.length ? 'Entregar otra versión' : 'Entregar un trabajo'}</b>` +
    `<small>Archivo de hasta ${MAX_ENTREGA_MB} MB (te avisa antes si pesa más) o un enlace (Drive, Canva, video...).</small></span>`;

  const form = document.createElement('form');
  form.className = 'form-entrega';
  form.style.cssText = 'display:flex;flex-direction:column;gap:6px;width:100%;margin-top:4px';

  const selPrac = document.createElement('select');
  selPrac.style.cssText = 'font-size:13px;padding:6px;border-radius:8px;border:1px solid rgba(128,128,128,.35);background:rgba(0,0,0,.03)';
  selPrac.innerHTML = '<option value="">— No responde a una práctica del docente —</option>';
  (cl.practicas || []).forEach((p) => {
    const op = document.createElement('option');
    op.value = p.id;
    op.textContent = 'Responde a: ' + p.nombre + (p.fechaLimite ? ' (vence ' + p.fechaLimite + ')' : '');
    selPrac.appendChild(op);
  });
  form.appendChild(selPrac);

  const selTipo = document.createElement('select');
  selTipo.style.cssText = selPrac.style.cssText;
  selTipo.innerHTML = '<option value="archivo">📄 Entregar un archivo</option><option value="enlace">🔗 Entregar un enlace</option>';
  form.appendChild(selTipo);

  const filaFile = document.createElement('div');
  filaFile.style.cssText = 'display:flex;align-items:center;gap:8px;flex-wrap:wrap';
  const inFile = document.createElement('input');
  inFile.type = 'file';
  inFile.style.cssText = 'font-size:13px;max-width:280px';
  const infoFile = document.createElement('small');
  infoFile.style.color = 'var(--text-soft)';
  filaFile.appendChild(inFile);
  filaFile.appendChild(infoFile);
  form.appendChild(filaFile);

  const filaLink = document.createElement('div');
  filaLink.style.display = 'none';
  const inLink = document.createElement('input');
  inLink.type = 'url';
  inLink.placeholder = 'https://... (link del trabajo compartido)';
  inLink.style.cssText = 'font-size:13px;padding:6px;border-radius:8px;border:1px solid rgba(128,128,128,.35);width:100%';
  filaLink.appendChild(inLink);
  form.appendChild(filaLink);

  const msg = document.createElement('small');
  msg.style.color = 'var(--text-soft)';
  form.appendChild(msg);

  const btn = document.createElement('button');
  btn.type = 'submit';
  btn.className = 'btn btn-primary btn-sm';
  btn.textContent = '📤 Enviar entrega';
  form.appendChild(btn);

  inFile.addEventListener('change', () => {
    const f = inFile.files && inFile.files[0];
    if (!f) { infoFile.textContent = ''; return; }
    const mb = f.size / (1024 * 1024);
    // advertencia pedida por el docente: entender el peso ANTES de subir
    if (mb > MAX_ENTREGA_MB) {
      infoFile.style.color = '#c0392b';
      infoFile.textContent = `Pesa ${mb.toFixed(1)} MB: supera el límite de ${MAX_ENTREGA_MB} MB. Comprimilo o mandá un enlace.`;
    } else {
      infoFile.style.color = 'var(--text-soft)';
      infoFile.textContent = `Pesa ${mb.toFixed(1)} MB de ${MAX_ENTREGA_MB} MB permitidos ✓`;
    }
  });

  selTipo.addEventListener('change', () => {
    const esLink = selTipo.value === 'enlace';
    filaFile.style.display = esLink ? 'none' : 'flex';
    filaLink.style.display = esLink ? 'block' : 'none';
  });

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const practicaId = selPrac.value || undefined;
    msg.style.color = 'var(--text-soft)';
    msg.textContent = 'Subiendo...';
    try {
      let body;
      if (selTipo.value === 'enlace') {
        if (!inLink.value.trim()) { msg.textContent = 'Pegá el enlace primero.'; return; }
        body = { claseId: cl.id, tipo: 'enlace', enlace: inLink.value.trim(), practicaId };
      } else {
        const f = inFile.files && inFile.files[0];
        if (!f) { msg.textContent = 'Elegí un archivo primero.'; return; }
        const mb = f.size / (1024 * 1024);
        if (mb > MAX_ENTREGA_MB) {
          msg.style.color = '#c0392b';
          msg.textContent = `El archivo pesa ${mb.toFixed(1)} MB y el límite es ${MAX_ENTREGA_MB} MB. Comprimilo o entregá un enlace.`;
          return;
        }
        msg.textContent = 'Leyendo el archivo...';
        body = { claseId: cl.id, tipo: 'archivo', nombre: f.name, mime: f.type || '', data: await archivoABase64(f), practicaId };
      }
      const res = await apiFetch('/alumno/entregas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        msg.style.color = '#c0392b';
        msg.textContent = d.error || 'No se pudo entregar.';
        return;
      }
      // refresco solo la caja de entregas de esta clase
      const rec = await apiFetch('/alumno/entregas?clase=' + encodeURIComponent(cl.id));
      const rd = await rec.json().catch(() => ({ entregas: [] }));
      cl.entregas = rd.entregas || [];
      reconstruirCajaEntregas(caja, cl);
    } catch (err) {
      msg.style.color = '#c0392b';
      msg.textContent = 'Error de red. Probá de nuevo.';
    }
  });

  box.appendChild(form);
  return box;
}

// reconstruye titulo + lista + formulario con los datos actualizados
function reconstruirCajaEntregas(caja, cl) {
  caja.innerHTML = '';
  const tituloFila = document.createElement('div');
  tituloFila.className = 'alumno-archivo';
  const n = (cl.entregas || []).length;
  tituloFila.innerHTML = `<small style="font-weight:800;color:var(--text-soft);letter-spacing:.4px">📤 MIS ENTREGAS${n ? ` (${n})` : ''}</small>`;
  caja.appendChild(tituloFila);
  const lista = (cl.entregas || []);
  if (!lista.length) {
    const vacia = document.createElement('div');
    vacia.className = 'alumno-archivo';
    vacia.innerHTML = '<span class="f-emoji" aria-hidden="true">📭</span><span class="info"><b>Todavía no entregaste nada acá.</b><small>Cuando tengas el trabajo listo, subilo por acá.</small></span>';
    caja.appendChild(vacia);
  } else {
    lista.forEach((e) => caja.appendChild(filaEntrega(e)));
  }
  caja.appendChild(formEntrega(cl, caja));
}

function renderEntregasDeClase(det, cl) {
  const caja = document.createElement('div');
  caja.className = 'entregas-box';
  det.appendChild(caja);
  reconstruirCajaEntregas(caja, cl);
}

/* una clase con sus archivos */
function renderClase(cl) {
  if (!(cl.archivos || []).length) return null;
  _clasesOrden.push(cl.id);
  const det = document.createElement('details');
  det.className = 'alumno-clase' + (leidos.has(cl.id) ? ' vista' : '');
  det.id = 'clase-' + cl.id;
  const nPrac = (cl.practicas || []).length;
  det.dataset.nombre = `${cl.titulo} ${cl.archivos.map((f) => f.nombre).join(' ')}` +
    ` ${(cl.practicas || []).map((p) => p.nombre).join(' ')}`.toLowerCase();
  const sum = document.createElement('summary');
  const nueva = etiquetaClase(cl);
  sum.innerHTML = `<span class="sum-txt">📘 ${esc(cl.titulo)}${nueva}<small style="font-weight:600;color:var(--text-soft)"> · ${cl.archivos.length} materiales${nPrac ? ` · ${nPrac} práctica${nPrac === 1 ? '' : 's'}` : ''}</small></span>`;
  sum.appendChild(btnVisto(cl.id));
  sum.appendChild(btnDuda(cl));
  det.appendChild(sum);
  (cl.archivos || []).forEach((f) => {
    const fila = document.createElement('div');
    fila.className = 'alumno-archivo';
    fila.innerHTML =
      `<span class="f-emoji" aria-hidden="true">${f.emoji || '📄'}</span>` +
      `<span class="info"><b>${esc(f.nombre)}</b><small>${esc(f.tipo || '')}${f.size ? ' · ' + fmtSize(f.size) : ''}</small>` +
      (f.descripcion ? `<small class="f-desc">${esc(f.descripcion)}</small>` : '') +
      `</span>`;
    fila.appendChild(accionesArchivo(f));
    det.appendChild(fila);
  });
  renderPracticasDeClase(det, cl);
  renderEntregasDeClase(det, cl);
  det.appendChild(navClase(cl.id));
  return det;
}

/* barra de progreso de un curso */
function renderProgreso(cur) {
  const total = cur.totalClases || 0;
  if (total > 0 && leidos.size >= 0) {
    let vistas = 0;
    for (const m of cur.modulos || []) for (const cl of (m.clases || [])) if (leidos.has(cl.id)) vistas++;
    const porc = total ? Math.round((vistas / total) * 100) : 0;
    const box = document.createElement('div');
    box.className = 'alumno-progreso';
    box.innerHTML =
      `<div class="p-info"><b>${vistas} de ${total} clase${total === 1 ? '' : 's'} vista${vistas === 1 ? '' : 's'}</b>` +
      `<small>${total} clase${total === 1 ? '' : 's'} habilitada${total === 1 ? '' : 's'} · ${cur.totalMateriales || 0} materiales${cur.totalBloqueadas ? ' · + ' + cur.totalBloqueadas + ' por habilitar' : ''}</small></div>` +
      `<div class="p-barra"><span style="width:${porc}%"></span></div>`;
    return box;
  }
  return null;
}

/* un curso completo (conProgreso=false durante una búsqueda filtrada) */
function renderCurso(cur, conProgreso = true) {
  const bloque = document.createElement('section');
  bloque.className = 'alumno-curso-bloque';
  bloque.dataset.nombre = cur.nombre.toLowerCase();

  // título si hay más de un curso
  if (_cursos.length > 1) {
    const t = document.createElement('h2');
    t.className = 'alumno-curso-titulo';
    t.textContent = `${cur.emoji || ''} ${cur.nombre}`;
    bloque.appendChild(t);
  }

  const prog = conProgreso ? renderProgreso(cur) : null;
  if (prog) bloque.appendChild(prog);

  for (const mod of cur.modulos || []) {
    const tituloMod = document.createElement('div');
    tituloMod.className = 'alumno-modulo';
    tituloMod.textContent = mod.titulo;
    bloque.appendChild(tituloMod);
    let n = 0;
    for (const cl of mod.clases || []) {
      if (cl.bloqueada) { bloque.appendChild(renderClaseBloqueada(cl)); continue; }
      const nodo = renderClase(cl);
      if (nodo) { bloque.appendChild(nodo); n++; }
    }
    if (!n) tituloMod.remove();
  }
  return bloque;
}

/* render completo con filtro de búsqueda */
function render(filtro = '') {
  const filtroTxt = String(filtro || '').trim().toLowerCase();
  const caja = document.getElementById('listaMaterial');
  caja.innerHTML = '';
  _clasesOrden = [];
  const aviso = document.getElementById('sinResultados');
  if (!_sel) { aviso.classList.add('hidden'); return; }
  let hayAlgo = false;

  for (const cur of [_sel]) {
    if (!filtroTxt) {
      caja.appendChild(renderCurso(cur, true));
      hayAlgo = true;
      continue;
    }
    // con búsqueda: mostrar solo clases cuyo título o material coincida
    const filtrado = { ...cur };
    filtrado.modulos = (cur.modulos || [])
      .map((m) => ({
        titulo: m.titulo,
        clases: (m.clases || []).filter((cl) =>
          cl.titulo.toLowerCase().includes(filtroTxt) ||
          (cl.archivos || []).some((f) => (f.nombre || '').toLowerCase().includes(filtroTxt)) ||
          (cl.practicas || []).some((p) => (p.nombre || '').toLowerCase().includes(filtroTxt)))
      }))
      .filter((m) => m.clases.length > 0);
    if (!filtrado.modulos.length) continue;
    caja.appendChild(renderCurso(filtrado, false));
    hayAlgo = true;
  }

  if (filtroTxt && !hayAlgo) {
    aviso.classList.remove('hidden');
    aviso.textContent = `Sin resultados para "${filtroTxt}". Probá con otra palabra.`;
  } else {
    aviso.classList.add('hidden');
  }
  const bt = document.getElementById('btnExpandirTodo');
  if (bt) bt.textContent = 'Expandir todo ▾';
}

/* certificado al 100%: vista imprimible cuando el alumno ve todas las
   clases habilitadas del curso (se arma en el navegador, sin backend) */
let _certCaja = null;

function cerrarCertificado() {
  if (_certCaja) _certCaja.classList.add('hidden');
  document.body.style.overflow = '';
  document.body.classList.remove('cert-activo');
}

function abrirCertificado(cur) {
  if (!_certCaja) {
    _certCaja = document.createElement('div');
    _certCaja.id = 'certificadoOverlay';
    _certCaja.className = 'cert-overlay hidden';
    document.body.appendChild(_certCaja);
  }
  let vistas = 0;
  for (const m of cur.modulos || []) for (const cl of (m.clases || [])) if (leidos.has(cl.id)) vistas++;
  const hoy = new Date().toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric' });
  const doc = _dudaCtx.docente || {};
  _certCaja.innerHTML =
    '<div class="cert-hoja">' +
    '<div class="cert-cuerpo">' +
    '<div class="cert-marca">🎓 <b>ITC</b><small>Capacitaciones</small></div>' +
    '<p class="cert-titulo">CERTIFICADO DE FINALIZACIÓN</p>' +
    '<p class="cert-texto">Se certifica que</p>' +
    '<h2 class="cert-nombre">' + esc(_dudaCtx.nombre || 'El alumno') + '</h2>' +
    '<p class="cert-texto">completó la totalidad de las clases habilitadas del curso</p>' +
    '<h3 class="cert-curso">' + esc((cur.emoji || '') + ' ' + cur.nombre) + '</h3>' +
    '<p class="cert-datos">' + vistas + ' clase' + (vistas === 1 ? '' : 's') + ' vista' + (vistas === 1 ? '' : 's') + ' · finalizado el ' + esc(hoy) + '</p>' +
    '<div class="cert-firma"><span>Docente: ' + esc(doc.nombre || '—') + (doc.nombre ? '' : ' (sin docente asignado)') + '</span><span>Fecha: ' + esc(hoy) + '</span></div>' +
    '<p class="cert-nota">Certificado generado por el Aula Virtual de ITC. El registro de clases vistas se guarda en la plataforma.</p>' +
    '</div>' +
    '<div class="cert-acciones">' +
    '<button type="button" class="btn btn-primary btn-sm" id="btnCertImprimir">🖨 Imprimir / Guardar PDF</button>' +
    '<button type="button" class="btn btn-ghost btn-sm" id="btnCertCerrar">✕ Cerrar</button>' +
    '</div>' +
    '</div>';
  _certCaja.querySelector('#btnCertImprimir').addEventListener('click', () => {
    document.body.classList.add('cert-activo');
    window.print();
    setTimeout(() => document.body.classList.remove('cert-activo'), 300);
  });
  _certCaja.querySelector('#btnCertCerrar').addEventListener('click', cerrarCertificado);
  document.body.classList.add('cert-activo');
  _certCaja.classList.remove('hidden');
}

/* tarjeta "segui por": primera clase sin marcar del curso abierto */
function renderContinuar(cur) {
  const caja = document.getElementById('cajaContinuar');
  if (!caja) return;
  if (!cur || !Array.isArray(cur.modulos)) { caja.classList.add('hidden'); return; }
  const clases = [];
  for (const m of cur.modulos || []) for (const cl of (m.clases || [])) if ((cl.archivos || []).length) clases.push(cl);
  caja.innerHTML = '';
  if (!clases.length) { caja.classList.add('hidden'); return; }
  const idx = clases.findIndex((cl) => !leidos.has(cl.id));
  const card = document.createElement('div');
  if (idx === -1) {
    card.className = 'continuar-card completo';
    card.innerHTML =
      `<div><b>🎉 ¡Terminaste las ${clases.length} clases del curso!</b>` +
      `<small>Podés pedirle a tu profesor el certificado de aprobación.</small></div>` +
      `<div class="continuar-acciones"><button type="button" class="btn btn-sm btn-continuar" onclick="window.scrollTo({ top: 0, behavior: 'smooth' })">↑ Volver arriba</button><button type="button" class="btn btn-sm btn-continuar" id="btnCertAbrir">🎓 Ver mi certificado</button></div>`;
    caja.classList.remove('hidden');
    caja.appendChild(card);
    const bcert = card.querySelector('#btnCertAbrir');
    if (bcert) bcert.addEventListener('click', () => abrirCertificado(cur));
    return;
  }
  const cl = clases[idx];
  card.className = 'continuar-card';
  card.innerHTML =
    `<div><b>▶ Seguí por: ${esc(cl.titulo)}</b>` +
    `<small>Clase ${idx + 1} de ${clases.length} · te quedan ${clases.length - idx - 1}</small></div>` +
    `<div class="continuar-acciones"><button type="button" class="btn btn-sm btn-continuar">Ir a la clase →</button></div>`;
  card.querySelector('.btn-continuar').addEventListener('click', () => {
    const det = document.getElementById('clase-' + cl.id);
    if (det) { det.open = true; det.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
  });
  caja.classList.remove('hidden');
  caja.appendChild(card);
}

document.addEventListener('DOMContentLoaded', async () => {
  if (!requireAuth(localStorage.getItem('itc_clases_nombre'))) return;

  // Solo alumnos: el docente no entra acá
  if (localStorage.getItem('itc_clases_tipo') !== 'alumno') {
    location.href = '/gestor';
    return;
  }

  try {
    const res = await apiFetch('/alumno/catalogo');
    if (res.status === 401) return logout();
    if (!res.ok) throw new Error('No se pudo cargar tu material.');
    const d = await res.json();
    _cursos = d.cursos || [];
    _cupos = d.cupos || { total: 2, usados: 0, restantes: 2 };
    // programas de estudios oficiales (estaticos, de itcarg.com)
    let _planes = {};
    try { const rp = await fetch('/data/planes.json'); if (rp.ok) _planes = await rp.json(); } catch (e) {}
    // ficha de cursada del alumno (dia/horario/docente)
    const _ficha = { dia: d.dia || '', horario: d.horario || '', docente: d.docente || null };
    _dudaCtx.nombre = d.nombre_completo || '';
    _dudaCtx.docente = d.docente || null;

    function actualizarHero(cur) {
      const extra = document.getElementById('alumnoHeroExtra');
      if (!extra) return;
      const partes = [];
      const fh = [_ficha.dia, _ficha.horario].filter(Boolean);
      if (fh.length) partes.push('📅 Tu clase: ' + esc(fh.join(' ')));
      if (_ficha.docente && _ficha.docente.nombre) partes.push('👨‍🏫 Profesor: ' + esc(_ficha.docente.nombre));
      if (partes.length) {
        extra.classList.remove('hidden');
        extra.innerHTML = partes.map((p) => `<span>${p}</span>`).join('');
      } else {
        extra.classList.add('hidden');
      }
    }

    // progreso persistido en el servidor (ademas del respaldo local):
    // unir marcas de ambos lados; las locales que faltan en el server se suben
    try {
      const pv = await apiFetch('/alumno/progreso');
      if (pv.ok) {
        const vistasSrv = (await pv.json()).vistas || {};
        const subir = [];
        for (const id of leidos) if (!vistasSrv[id]) subir.push(id);
        for (const id of Object.keys(vistasSrv)) leidos.add(id);
        for (const id of subir) {
          try { await apiFetch('/alumno/progreso', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ claseId: id, visto: true }) }); } catch (e) {}
        }
      }
    } catch (e) {}

    document.getElementById('alumnoSaludo').textContent = `Hola, ${d.nombre_completo || 'alumno'} 👋`;
    document.getElementById('loading').classList.add('hidden');

    if (d.sinMateriales) {
      document.getElementById('alumnoCursoNombre').textContent = 'Tu profesor todavía no habilitó materiales para vos.';
      const e = document.getElementById('empty');
      e.classList.remove('hidden');
      e.textContent = 'Cuando el profesor los habilite, van a aparecer acá.';
      return;
    }
    if (!_cursos.length) {
      document.getElementById('alumnoCursoNombre').textContent = 'Sin cursos asignados todavía.';
      const e = document.getElementById('empty');
      e.classList.remove('hidden');
      e.textContent = 'Consultá con el administrador para que te asigne un curso.';
      return;
    }

    /* ── Grilla de tarjetas por curso (estilo panel de docentes) ── */
    const cajaGrilla = document.getElementById('grillaCursos');
    const cajaVolver = document.getElementById('cajaVolver');
    const heroNombre = document.getElementById('alumnoCursoNombre');

    function vistasDe(cur) {
      let n = 0;
      for (const m of cur.modulos || []) for (const cl of (m.clases || [])) if (leidos.has(cl.id)) n++;
      return n;
    }

    function renderGrilla() {
      cajaGrilla.innerHTML = '';
      document.getElementById('main').classList.add('grid-vista');
      const grid = document.createElement('div');
      grid.className = 'alumno-cursos-grid';
      for (const cur of _cursos) {
        const nClases = cur.totalClases || 0;
        const v = vistasDe(cur);
        const card = document.createElement('div');
        card.className = 'alumno-curso-card';
        card.tabIndex = 0;
        card.setAttribute('role', 'button');
        card.setAttribute('aria-label', 'Entrar a ' + cur.nombre);
        card.innerHTML =
          `<img class="alumno-curso-thumb" alt="${esc(cur.nombre)}" loading="lazy">` +
          `<div class="alumno-curso-body">` +
          `  <b>${esc(cur.emoji || '')} ${esc(cur.nombre)}</b>` +
          `  <small>${nClases} clase${nClases === 1 ? '' : 's'} · ${cur.totalMateriales || 0} materiales · ${v} vista${v === 1 ? '' : 's'}${cur.totalBloqueadas ? ' · +' + cur.totalBloqueadas + ' por habilitar' : ''}</small>` +
          `  <div class="alumno-curso-foot"><span class="btn btn-primary btn-sm">Entrar →</span></div>` +
          `</div>`;
        const img = card.querySelector('img');
        let intentoImg = 0;
        img.addEventListener('error', () => {
          intentoImg++;
          if (intentoImg === 1) img.src = '/img/cursos/' + cur.id + '.svg';
          else img.style.display = 'none';
        });
        img.src = '/img/cursos/' + cur.id + '.webp';
        card.addEventListener('click', () => entrarCurso(cur));
        card.addEventListener('keydown', (ev) => {
          if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); entrarCurso(cur); }
        });
        grid.appendChild(card);
      }
      cajaGrilla.appendChild(grid);
    }

    /* ——— Programa de estudios (presentación como en la página oficial) ——— */
    function renderPrograma(cur) {
      const caja = document.getElementById('cajaPrograma');
      const plan = (_planes || {})[cur.id];
      caja.innerHTML = '';
      if (!plan || !Array.isArray(plan.modulos) || !plan.modulos.length) { caja.classList.add('hidden'); return; }
      caja.classList.remove('hidden');
      const totalCls = plan.modulos.reduce((n, m) => n + ((m.clases || []).length), 0);
      const sect = document.createElement('section');
      sect.className = 'plan-curso';
      sect.innerHTML =
        `<div class="plan-head"><div><b>📋 Programa de estudios</b>` +
        `<small>${esc(plan.nombre || cur.nombre)} · ${plan.modulos.length} módulos · ${totalCls} clases</small></div>` +
        `<a class="btn btn-primary btn-sm" href="${esc(plan.pdf || '')}" target="_blank" rel="noopener noreferrer">⬇ Descargar plan de estudios (PDF)</a></div>`;
      if (plan.paraQuien) sect.innerHTML += `<p class="plan-quien"><b>¿Para quién es?</b> ${esc(plan.paraQuien)}</p>`;
      let n = 1;
      let detalles = '<details class="plan-modulos"><summary>Ver las clases por módulo</summary><div class="plan-modulos-body">';
      for (const m of plan.modulos) {
        const items = (m.clases || []).map((c) => `<li><b>Clase ${n++}:</b> ${esc(c)}</li>`).join('');
        detalles +=
          `<div class="plan-modulo">` +
          `<h4>${esc(m.titulo || '')}${m.software ? ` <small>${esc(m.software)}</small>` : ''}</h4>` +
          `<ol>${items}</ol></div>`;
      }
      detalles += '</div></details>';
      sect.innerHTML += detalles;
      caja.appendChild(sect);
    }

    function entrarCurso(cur) {
      _sel = cur;
      _dudaCtx.curso = cur.nombre;
      cajaGrilla.classList.add('hidden');
      document.getElementById('main').classList.remove('grid-vista');
      document.getElementById('listaMaterial').innerHTML = '';
      if (_cursos.length > 1) cajaVolver.classList.remove('hidden');
      document.getElementById('cajaBuscar').classList.remove('hidden');
      heroNombre.textContent = `${cur.emoji || ''} ${cur.nombre}`;
      document.title = `Mi Aula — ${cur.nombre}`;
      render();
      renderPrograma(cur);
      renderContinuar(cur);
      actualizarHero(cur);
      window.scrollTo({ top: 0 });
    }

    function volverGrilla() {
      _sel = null;
      document.getElementById('alumnoBuscar').value = '';
      render();
      cajaGrilla.classList.remove('hidden');
      cajaVolver.classList.add('hidden');
      document.getElementById('cajaPrograma').classList.add('hidden');
      document.getElementById('cajaContinuar').classList.add('hidden');
      const he = document.getElementById('alumnoHeroExtra');
      if (he) { he.innerHTML = ''; he.classList.add('hidden'); }
      document.getElementById('cajaBuscar').classList.add('hidden');
      document.getElementById('main').classList.add('grid-vista');
      heroNombre.textContent = `${_cursos.length} capacitaciones`;
      document.title = `Mi Aula — ${_cursos.length} capacitaciones`;
      renderGrilla();
      window.scrollTo({ top: 0 });
    }

    document.getElementById('btnVolverCursos').addEventListener('click', volverGrilla);

    /* vista inicial: 1 curso entra directo; varios muestran la grilla de tarjetas */
    if (_cursos.length === 1) {
      document.title = `Mi Aula — ${_cursos[0].nombre}`;
      entrarCurso(_cursos[0]);
    } else {
      heroNombre.textContent = `${_cursos.length} capacitaciones`;
      document.title = `Mi Aula — ${_cursos.length} capacitaciones`;
      renderGrilla();
    }

    // Deep-link por clase: /alumno#clase=<id> abre ese curso y hace scroll a la clase
    const hashClase = (location.hash.match(/#clase=([^&]+)/) || [])[1];
    if (hashClase) {
      const idObjetivo = decodeURIComponent(hashClase);
      if (!_sel) {
        const cont = _cursos.find((c) => (c.modulos || []).some((m) => (m.clases || []).some((x) => x.id === idObjetivo)));
        if (cont) entrarCurso(cont);
      }
      const det = document.getElementById('clase-' + idObjetivo);
      if (det) {
        det.open = true;
        setTimeout(() => det.scrollIntoView({ behavior: 'smooth', block: 'center' }), 100);
      }
      else toast('🔒 Esa clase todavía no está habilitada para vos.');
    }
    const input = document.getElementById('alumnoBuscar');
    let timer = null;
    input.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(() => render(input.value), 200);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { input.value = ''; render(''); }
    });

    // Expandir / contraer todas las clases (estilo Moodle)
    const btnTodo = document.getElementById('btnExpandirTodo');
    btnTodo.addEventListener('click', () => {
      const detalles = document.querySelectorAll('#listaMaterial details.alumno-clase');
      const algunoCerrado = [...detalles].some((d) => !d.open);
      detalles.forEach((d) => { d.open = algunoCerrado; });
      btnTodo.textContent = algunoCerrado ? 'Contraer todo ▴' : 'Expandir todo ▾';
    });

    // Índice lateral (estilo Moodle): cajón con módulos y clases
    const btnIndice = document.createElement('button');
    btnIndice.type = 'button';
    btnIndice.className = 'btn-toggle-todo';
    btnIndice.id = 'btnIndice';
    btnIndice.title = 'Mostrar/ocultar índice del curso';
    btnIndice.textContent = '📑 Índice';
    document.getElementById('cajaBuscar').appendChild(btnIndice);

    const indicePanel = document.createElement('aside');
    indicePanel.id = 'indicePanel';
    indicePanel.className = 'indice-panel hidden';
    document.body.appendChild(indicePanel);

    function pintarIndice() {
      indicePanel.innerHTML =
        '<div class="indice-titulo"><span>📑 Índice del curso</span>' +
        '<button type="button" class="btn-indice-cerrar" id="btnIndiceCerrar" aria-label="Cerrar índice">✕</button></div>';
      document.getElementById('btnIndiceCerrar').addEventListener('click', () => indicePanel.classList.add('hidden'));
      const listaVista = _sel ? [_sel] : _cursos;
      for (const cur of listaVista) {
        if (listaVista.length > 1) {
          const h = document.createElement('div');
          h.className = 'indice-curso';
          h.textContent = `${cur.emoji || ''} ${cur.nombre}`;
          indicePanel.appendChild(h);
        }
        for (const mod of cur.modulos || []) {
          const mt = document.createElement('div');
          mt.className = 'indice-modulo';
          mt.textContent = mod.titulo;
          indicePanel.appendChild(mt);
          for (const cl of mod.clases || []) {
            if (!(cl.archivos || []).length) continue;
            const a = document.createElement('a');
            a.className = 'indice-clase';
            a.href = '#clase-' + cl.id;
            a.textContent = cl.titulo;
            a.addEventListener('click', (e) => {
              e.preventDefault();
              if (!_sel) {
                const cont = _cursos.find((c) => (c.modulos || []).some((m) => (m.clases || []).some((x) => x.id === cl.id)));
                if (cont) entrarCurso(cont);
              }
              const det = document.getElementById('clase-' + cl.id);
              if (det) { det.open = true; det.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
            });
            indicePanel.appendChild(a);
          }
        }
      }
    }
    btnIndice.addEventListener('click', () => {
      indicePanel.classList.toggle('hidden');
      if (!indicePanel.classList.contains('hidden')) pintarIndice();
    });
    indicePanel.addEventListener('click', (e) => {
      if (e.target === indicePanel) indicePanel.classList.add('hidden');
    });
    pintarIndice();
  } catch (err) {
    toast(err.message);
    document.getElementById('loading').classList.add('hidden');
  }

  document.getElementById('modalClose').addEventListener('click', cerrarModal);
  document.getElementById('modalOpen').addEventListener('click', () => {
    if (modalFrame.src) window.open(modalFrame.src, '_blank', 'noopener');
  });
  modal.addEventListener('click', (e) => { if (e.target === modal) cerrarModal(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') cerrarModal(); });
});
