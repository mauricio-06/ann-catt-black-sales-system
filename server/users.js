'use strict';
const express = require('express');
const bcrypt  = require('bcryptjs');
const router  = express.Router();
const db      = require('./db');
const { requireRole } = require('./auth');

const ROLES = ['admin','vendedor','lector'];

// GET /api/usuarios — solo admin
router.get('/', requireRole('admin'), (req, res) => {
  const users = db.prepare(`
    SELECT id,nombre,email,rol,activo,creado_en,ultimo_acceso FROM usuarios ORDER BY id
  `).all();
  res.json({ ok:true, data:users });
});

// POST /api/usuarios — solo admin
router.post('/', requireRole('admin'), (req, res) => {
  const { nombre, email, password, rol='vendedor' } = req.body;
  if (!nombre || !email || !password) return res.status(400).json({ ok:false, error:'nombre, email y password requeridos.' });
  if (!ROLES.includes(rol)) return res.status(400).json({ ok:false, error:`Rol inválido. Usa: ${ROLES.join(', ')}` });
  if (password.length < 8) return res.status(400).json({ ok:false, error:'La contraseña debe tener al menos 8 caracteres.' });

  const exists = db.prepare(`SELECT id FROM usuarios WHERE email=?`).get(email.trim().toLowerCase());
  if (exists) return res.status(409).json({ ok:false, error:'Ya existe un usuario con ese email.' });

  const hash = bcrypt.hashSync(password, 12);
  const r = db.prepare(`INSERT INTO usuarios (nombre,email,password,rol) VALUES (?,?,?,?)`).run(nombre.trim(), email.trim().toLowerCase(), hash, rol);
  const user = db.prepare(`SELECT id,nombre,email,rol,activo,creado_en FROM usuarios WHERE id=?`).get(r.lastInsertRowid);
  res.status(201).json({ ok:true, data:user });
});

// PUT /api/usuarios/:id — solo admin
router.put('/:id', requireRole('admin'), (req, res) => {
  const u = db.prepare(`SELECT * FROM usuarios WHERE id=?`).get(req.params.id);
  if (!u) return res.status(404).json({ ok:false, error:'Usuario no encontrado.' });

  const { nombre, email, rol, activo, password } = req.body;
  // No permitir que admin se degrade a sí mismo
  if (+req.params.id === req.user.id && rol && rol !== 'admin') {
    return res.status(400).json({ ok:false, error:'No puedes cambiar tu propio rol de administrador.' });
  }

  let newPass = u.password;
  if (password) {
    if (password.length < 8) return res.status(400).json({ ok:false, error:'La contraseña debe tener al menos 8 caracteres.' });
    newPass = bcrypt.hashSync(password, 12);
  }

  db.prepare(`UPDATE usuarios SET nombre=?,email=?,rol=?,activo=?,password=? WHERE id=?`)
    .run(nombre||u.nombre, (email||u.email).trim().toLowerCase(), rol||u.rol, activo!==undefined?+activo:u.activo, newPass, u.id);

  // Si se desactiva, cerrar sesiones
  if (activo === 0 || activo === false) {
    db.prepare(`DELETE FROM sesiones WHERE usuario_id=?`).run(u.id);
  }

  const updated = db.prepare(`SELECT id,nombre,email,rol,activo,creado_en,ultimo_acceso FROM usuarios WHERE id=?`).get(u.id);
  res.json({ ok:true, data:updated });
});

// DELETE /api/usuarios/:id — solo admin, no puede borrarse a sí mismo
router.delete('/:id', requireRole('admin'), (req, res) => {
  if (+req.params.id === req.user.id) return res.status(400).json({ ok:false, error:'No puedes eliminarte a ti mismo.' });
  const u = db.prepare(`SELECT id FROM usuarios WHERE id=?`).get(req.params.id);
  if (!u) return res.status(404).json({ ok:false, error:'Usuario no encontrado.' });
  db.prepare(`DELETE FROM sesiones WHERE usuario_id=?`).run(u.id);
  db.prepare(`DELETE FROM usuarios WHERE id=?`).run(u.id);
  res.json({ ok:true, data:{ id:u.id } });
});

module.exports = router;
