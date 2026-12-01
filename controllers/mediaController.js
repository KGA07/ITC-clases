'use strict';
/*
 * mediaController.js — Sirve archivos de Drive "inline" dentro del aula.
 *
 * El problema: los materiales HTML vinculados a Drive se abren en la vista
 * de Drive, que NO renderiza HTML (muestra el codigo fuente) y solo queda
 * "Nueva pestania / Descargar". Drive entrega el archivo sin problema por
 * descarga directa, asi que este proxy lo baja y lo sirve con el
 * Content-Type correcto para que el <iframe> del visor lo renderice.
 *
 * Solo los mime conocidos se sirven inline; para todo lo demas se deja el
 * link original de Drive.
 *
 * Cabeceras: el iframe no puede mandar Authorization, por eso el token de
 * acceso viaja en el query (?t=) — aceptado por middleware/auth.
 */

const kbGuard = 32 * 1024 * 1024; // tope de descarga (32 MB) para material del visor

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8'
};

const ID_OK = /^[A-Za-z0-9_-]{10,60}$/;

function mimePara(nombre) {
  const x = String(nombre || '').split('?')[0].split('#')[0];
  const punto = x.lastIndexOf('.');
  const ext = punto >= 0 ? x.slice(punto).toLowerCase() : '';
  return MIME[ext] || null;
}

function nombreSeguro(nombre) {
  const limpio = String(nombre || '').replace(/[\r\n\\/:*?"<>|]/g, '_').slice(0, 180);
  return limpio || 'material';
}

async function serveFile(req, res) {
  const id = String(req.params.fileId || '');
  if (!ID_OK.test(id)) return res.status(400).json({ error: 'Id de archivo invalido.' });

  const nombre = nombreSeguro(req.query.n);
  const mime = mimePara(nombre);
  // Sin mimetype conocido no se arriesga a servir inline: se va a Drive.
  if (!mime) return res.redirect(302, `https://drive.google.com/uc?export=download&id=${id}`);

  // drive.usercontent.google.com es el endpoint de descarga directa y no
  // trae la pantalla intermedia de "virus scan" para archivos grandes.
  const url = `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`;

  try {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 25000);
    const r = await fetch(url, { redirect: 'follow', signal: ac.signal });
    clearTimeout(timer);

    if (!r.ok) {
      return res.status(502).json({ error: `Drive respondio ${r.status} para ese archivo.` });
    }

    // Si Drive devuelve HTML de login/cuota cuando pedimos un binario, el
    // contenido no es el archivo: se avisa en vez de servir basura.
    if (!mime.startsWith('text/html')) {
      const ct = (r.headers.get('content-type') || '').toLowerCase();
      if (ct.startsWith('text/html')) {
        return res.status(502).json({ error: 'Drive pidio autorizacion extra para ese archivo.' });
      }
    }

    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > kbGuard) {
      return res.status(413).json({ error: 'El archivo supera el limite del visor (32 MB).' });
    }

    // Los HTML autocontenidos (los generados) llegan con las imagenes en
    // base64 y se renderizan completos; los que dependen de archivos
    // externos quedan con la imagen rota pero el texto visible.
    const dl = req.query.dl === '1';
    res.set('Content-Type', mime);
    res.set('Cache-Control', 'private, no-store');
    res.set('X-Content-Type-Options', 'nosniff');
    if (dl) {
      res.set('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(nombre)}`);
    }
    return res.status(200).send(buf);
  } catch (e) {
    const causo = e && e.name === 'AbortError' ? 'timeout' : e.message;
    return res.status(502).json({ error: `No se pudo traer el archivo de Drive (${causo}).` });
  }
}

module.exports = { serveFile };
