'use strict';
const express = require('express');
const { Router } = express;
const appCtrl = require('../controllers/appController');
const catalogCtrl = require('../controllers/catalogController');
const { auth, profAuth, adminAuth } = require('../middleware/auth');
const { serveFile } = require('../controllers/mediaController');
const { apiLimiter, authLimiter } = require('../middleware/rateLimit');
const { loginRateLimiter } = require('../middleware/security');
const gestorCtrl = require('../controllers/gestorController');
const alumnosCtrl = require('../controllers/alumnoController');
const docentesCtrl = require('../controllers/docenteController');
const aulaCtrl = require('../controllers/aulaController');
const practicasCtrl = require('../controllers/practicasController');
const entregasCtrl = require('../controllers/entregasController');
const recupCtrl = require('../controllers/recuperacionesController');
const cronCtrl = require('../controllers/cronController');

const router = Router();

// â”€â”€ Autenticacion â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
router.post('/login', authLimiter, loginRateLimiter, appCtrl.login);
router.post('/refresh', authLimiter, appCtrl.refresh);
router.post('/logout', appCtrl.logout);

// â”€â”€ Catalogo de clases (restringido a profesor/admin) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
router.get('/catalogo', apiLimiter, auth, profAuth, catalogCtrl.readCatalog);
router.get('/curso/:id', apiLimiter, auth, profAuth, catalogCtrl.readCurso);
router.get('/clase/:id', apiLimiter, auth, profAuth, catalogCtrl.readClase);
router.get('/buscar', apiLimiter, auth, profAuth, catalogCtrl.search);

// â”€â”€ Alumnos: gestion docente + aula del alumno â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
router.get('/alumnos', apiLimiter, auth, profAuth, alumnosCtrl.listar);
router.post('/alumnos', apiLimiter, auth, profAuth, alumnosCtrl.crear);
router.put('/alumnos/:id', apiLimiter, auth, profAuth, alumnosCtrl.actualizar);
router.delete('/alumnos/:id', apiLimiter, auth, profAuth, alumnosCtrl.borrar);
router.post('/alumnos/:id/password', apiLimiter, auth, profAuth, alumnosCtrl.cambiarPassword);

// â”€â”€ Docentes: ABM solo para administrador â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
router.get('/docentes', apiLimiter, auth, adminAuth, docentesCtrl.listar);
router.post('/docentes', apiLimiter, auth, adminAuth, docentesCtrl.crear);
router.put('/docentes/:id', apiLimiter, auth, adminAuth, docentesCtrl.actualizar);
router.delete('/docentes/:id', apiLimiter, auth, adminAuth, docentesCtrl.borrar);
router.post('/docentes/:id/password', apiLimiter, auth, adminAuth, docentesCtrl.cambiarPassword);
// vista previa del panel del docente (solo admin): token temporal por URL
router.post('/docentes/:id/impersonar', apiLimiter, auth, adminAuth, docentesCtrl.impersonar);

// â”€â”€ Aula del profesor: habilitaciÃ³n de clases + asistencia â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
router.get('/prof/panel', apiLimiter, auth, profAuth, aulaCtrl.panel);
router.get('/prof/clase/:id', apiLimiter, auth, profAuth, aulaCtrl.claseDocente);
router.put('/prof/habilitacion', apiLimiter, auth, profAuth, aulaCtrl.habilitar);
router.put('/prof/asistencia', apiLimiter, auth, profAuth, aulaCtrl.asistencia);

// â”€â”€ Practicas del docente: subo/listo/borro en MIS clases â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// El archivo baja por la ruta abierta a docente y alumno (dual-auth adentro):
// GET /api/practicas/:id/file â€” con ?dl=1 fuerza la descarga (attachment).
router.post('/prof/practicas', apiLimiter, auth, profAuth, practicasCtrl.subir);
router.get('/prof/practicas', apiLimiter, auth, profAuth, practicasCtrl.listar);
router.delete('/prof/practicas/:id', apiLimiter, auth, profAuth, practicasCtrl.borrar);
router.put('/prof/practicas/:id/clave', apiLimiter, auth, profAuth, practicasCtrl.marcarClave);

// ─── Semaforo de estado y alertas tempranas (M2) ─────────────────────────────
const semCtrl = require('../controllers/semaforoController');
router.get('/prof/semaforo', apiLimiter, auth, profAuth, semCtrl.listar);
router.get('/practicas/:id/file', apiLimiter, auth, practicasCtrl.archivo);

// ── Entregas de trabajos: el alumno entrega, el docente corrige ─────────────
router.post('/alumno/entregas', apiLimiter, auth, alumnoAuth, entregasCtrl.entregar);
router.get('/alumno/entregas', apiLimiter, auth, alumnoAuth, entregasCtrl.mias);
router.get('/prof/entregas', apiLimiter, auth, profAuth, entregasCtrl.listarDocente);
router.put('/prof/entregas/:id', apiLimiter, auth, profAuth, entregasCtrl.corregir);
router.delete('/prof/entregas/:id', apiLimiter, auth, profAuth, entregasCtrl.borrar);
router.get('/entregas/:id/file', apiLimiter, auth, entregasCtrl.archivo);

// ── Recuperaciones con cupos: el alumno pide, el docente resuelve ───────────
router.post('/alumno/recuperaciones', apiLimiter, auth, alumnoAuth, recupCtrl.pedir);
router.get('/alumno/recuperaciones', apiLimiter, auth, alumnoAuth, recupCtrl.mias);
router.get('/prof/recuperaciones', apiLimiter, auth, profAuth, recupCtrl.listarDocente);
router.put('/prof/recuperaciones', apiLimiter, auth, profAuth, recupCtrl.resolver);
router.post('/prof/alumnos/:id/cupos', apiLimiter, auth, profAuth, recupCtrl.renovar);

function alumnoAuth(req, res, next) {
  if (!req.user || req.user.tipo !== 'alumno') return res.status(403).json({ error: 'Solo alumnos' });
  next();
}
router.get('/alumno/catalogo', apiLimiter, auth, alumnoAuth, alumnosCtrl.catalogoAlumno);
router.get('/alumno/clase/:id', apiLimiter, auth, alumnoAuth, alumnosCtrl.claseAlumno);
// Progreso del alumno: clases marcadas como vistas (persistido en la base)
router.get('/alumno/progreso', apiLimiter, auth, alumnoAuth, alumnosCtrl.progresoVer);
router.put('/alumno/progreso', apiLimiter, auth, alumnoAuth, alumnosCtrl.progresoMarcar);

// Gestor docente (estado + acciones locales de regeneraciÃ³n)
router.get('/gestor', apiLimiter, auth, profAuth, gestorCtrl.estado);
router.get('/gestor/accion', apiLimiter, auth, profAuth, gestorCtrl.estadoAccion);
router.post('/gestor/accion', apiLimiter, auth, profAuth, gestorCtrl.accion);

// â”€â”€ Visor de materiales de Drive (inline en el sitio) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// Sirve el archivo con el Content-Type correcto para renderizar HTML dentro
// del aula (la vista de Drive solo muestra el codigo fuente).
router.get('/cron/recordatorios', cronCtrl.recordatoriosDiarios);

// ─── Calendario de cursada (M3): eventos, feriados y vista mensual ───────────
const calCtrl = require('../controllers/calendarioController');
router.get('/prof/calendario', apiLimiter, auth, profAuth, calCtrl.listarDocente);
router.post('/prof/eventos', apiLimiter, auth, profAuth, calCtrl.crearEvento);
router.delete('/prof/eventos/:id', apiLimiter, auth, profAuth, calCtrl.borrarEvento);
router.put('/prof/feriados', apiLimiter, auth, profAuth, calCtrl.guardarFeriado);
router.delete('/prof/feriados/:fecha', apiLimiter, auth, profAuth, calCtrl.borrarFeriado);
router.get('/alumno/calendario', apiLimiter, auth, alumnoAuth, calCtrl.calendarioAlumno);

// —— Aviso por WhatsApp (plan 6.4.3 etapa 1) + correo confirmable del docente ——
const waCtrl = require('../controllers/waController');
router.get('/prof/wa', apiLimiter, auth, profAuth, waCtrl.ver);
router.put('/prof/wa', apiLimiter, auth, profAuth, waCtrl.guardar);
router.post('/prof/email', apiLimiter, auth, profAuth, waCtrl.pedirCodigo);
router.post('/prof/email/confirmar', apiLimiter, auth, profAuth, waCtrl.confirmarCodigo);

router.get('/media/:fileId', apiLimiter, auth, serveFile);

module.exports = router;