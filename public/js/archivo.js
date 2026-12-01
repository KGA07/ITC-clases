'use strict';
/*
 * archivo.js — Visor de materiales HTML del aula.
 *
 * Levanta el archivo real de Drive via el proxy /api/media/:id y lo renderiza
 * en el iframe. El material vive en Drive; la vista nativa de Drive no
 * renderiza HTML, de ahi el proxy. El token viaja en el query porque un
 * iframe no puede mandar cabecera Authorization.
 */
(function () {
  const q = new URLSearchParams(location.search);
  const id = q.get('id') || '';
  const nombre = q.get('n') || 'Archivo';

  document.getElementById('titulo').textContent = nombre;
  document.title = `${nombre} - ITC Aula Virtual`;

  // Sesion: si no hay token manda al login, igual que el resto del sitio.
  const token = localStorage.getItem('itc_clases_token') || '';
  if (!token) {
    location.href = '/';
    return;
  }

  // El proxy manda el archivo con Content-Type del nombre. Para DESCARGAR
  // fuerza Content-Disposition attachment (?dl=1); para VER lo deja inline.
  const media = `/api/media/${encodeURIComponent(id)}` +
    `?n=${encodeURIComponent(nombre)}&t=${encodeURIComponent(token)}`;

  document.getElementById('visor').src = media;
  const nueva = document.getElementById('btnPestania');
  nueva.addEventListener('click', () => window.open(media, '_blank', 'noopener'));
  document.getElementById('btnDescargar').href = media + '&dl=1';
})();
