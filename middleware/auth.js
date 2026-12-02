'use strict';
const jwt = require('jsonwebtoken');
const config = require('../config');
const db = require('../data/db');

// Marca el ultimo ingreso al aula (M2 semaforo). Con acelerador: solo escribe
// si pasaron mas de 12 h del ultimo registro (una fila last:<userId>,
// una escritura diaria por usuario — sin costo para la base). Sin await:
// si falla o la lambda muere antes, no afecta la request y solo se pierde
// un registro de 12 h.
function registrarIngreso(userId) {
  if (!userId) return;
  Promise.resolve()
    .then(async () => {
      const last = await db.getLastIngreso(userId);
      if (last && Date.now() - new Date(last).getTime() < 12 * 3600 * 1000) return;
      await db.setLastIngreso(userId);
    })
    .catch(() => { /* el semaforo tolera perder un registro de ingreso */ });
}

function verifyAccess(token) {
  try {
    return jwt.verify(token, config.jwtSecret);
  } catch {
    return null;
  }
}

function verifyRefresh(token) {
  try {
    return jwt.verify(token, config.refreshSecret);
  } catch {
    return null;
  }
}

function signAccess(user) {
  return jwt.sign(
    {
      id: user.id,
      nombre: user.nombre,
      tipo: user.tipo,
      nombre_completo: user.nombre_completo
    },
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn }
  );
}

function signRefresh(user, tokenId) {
  return jwt.sign({ id: user.id, tokenId }, config.refreshSecret, { expiresIn: config.refreshExpiresIn });
}

// Middleware que exige token de acceso válido
function auth(req, res, next) {
  // Los archivos (practicas del docente, materiales del visor) se abren en
  // iframe o pestaña nueva, y ahí no se puede mandar Authorization: el token
  // viaja en el query (?t= valido, mismo secreto, misma expiracion).
  const token =
    (req.headers.authorization && req.headers.authorization.replace('Bearer ', '')) ||
    (typeof req.query.t === 'string' ? req.query.t : '') ||
    '';
  if (!token) return res.status(401).json({ error: 'Token requerido' });
  const payload = verifyAccess(token);
  if (!payload) return res.status(401).json({ error: 'Token invalido o expirado' });
  req.user = payload;
  registrarIngreso(payload.id);
  next();
}

function profAuth(req, res, next) {
  // El administrador también puede operar el panel de profesor
  if (!req.user || (req.user.tipo !== 'profesor' && req.user.tipo !== 'admin')) {
    return res.status(403).json({ error: 'Acceso denegado' });
  }
  next();
}

function adminAuth(req, res, next) {
  if (!req.user || req.user.tipo !== 'admin') {
    return res.status(403).json({ error: 'Solo administradores' });
  }
  next();
}

module.exports = {
  auth,
  profAuth,
  adminAuth,
  signAccess,
  signRefresh,
  verifyRefresh
};