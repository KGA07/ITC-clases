'use strict';
/*
 * avisos.js — Etiquetas NUEVO / ACTUALIZADO del aula (Ola 2, idea del panel).
 *
 * Reglas (los datos ya existen: hb: fecha de habilitacion, v: ultima vista
 * del alumno, modificado = fecha de modificacion del archivo en el catalogo):
 *   NUEVO        — clase habilitada hace 7 dias o menos Y el alumno todavia
 *                  no la vio. Al verla, el cartel desaparece.
 *   ACTUALIZADO  — el alumno ya vio la clase, pero hay al menos un archivo
 *                  del catalogo con fecha de modificacion posterior a esa
 *                  ultima vista.
 * Funcion pura: sin base ni catalogo, para poder testearla con datos de
 * sintesis (E2E e2e-avisos.js).
 */

const DIAS_NUEVO_MS = 7 * 24 * 3600 * 1000;

function parseMs(txt) {
  if (!txt) return NaN;
  const t = Date.parse(String(txt).length === 10 ? String(txt) + 'T12:00:00Z' : String(txt));
  return isNaN(t) ? NaN : t;
}

/*
 * cl: { fh (fecha de habilitacion YYYY-MM-DD), archivos: [{ modificado? }] }
 * opts: { vista (ISO de la ultima vista de ESTE alumno, o null), ahora (ISO opcional para tests) }
 * devuelve { nuevo, actualizado }
 */
function calcular(cl, opts) {
  const o = opts || {};
  const ahoraMs = o.ahora ? Date.parse(o.ahora) : Date.now();
  const res = { nuevo: false, actualizado: false };
  if (isNaN(ahoraMs)) return res;

  // NUEVO: habilitada hace <= 7 dias y aun no vista por este alumno
  const habMs = parseMs(cl && cl.fh);
  if (!isNaN(habMs) && habMs <= ahoraMs && ahoraMs - habMs <= DIAS_NUEVO_MS) {
    res.nuevo = true;
  }

  // la ultima vista de este alumno apaga NUEVO
  const vistaMs = parseMs(o.vista);
  if (!isNaN(vistaMs)) res.nuevo = false;

  // ACTUALIZADO: ya la vio y hay un archivo modificado DESPUES de esa vista
  if (!isNaN(vistaMs) && Array.isArray(cl && cl.archivos)) {
    for (const f of cl.archivos) {
      const m = parseMs(f && f.modificado);
      if (!isNaN(m) && m > vistaMs) { res.actualizado = true; break; }
    }
  }
  return res;
}

module.exports = { calcular };
