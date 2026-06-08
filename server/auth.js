'use strict';
const jwt    = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const db     = require('./db');

const JWT_SECRET  = process.env.JWT_SECRET  || 'obscvra_gothic_secret_2025_change_in_prod';
const JWT_EXPIRES = process.env.JWT_EXPIRES || '8h';

// ── Token helpers ────────────────────────────────────────────────────────────
function signToken(payload) {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: JWT_EXPIRES });
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

// ── Middleware: verificar JWT ────────────────────────────────────────────────
function requireAuth(req, res, next) {
  const authHeader = req.headers['authorization'];
  const cookieToken = req.cookies?.obscvra_token;
  const token = (authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null) || cookieToken;

  if (!token) return res.status(401).json({ ok:false, error:'No autenticado. Inicia sesión.' });

  let payload;
  try {
    payload = jwt.verify(token, JWT_SECRET);
  } catch(e) {
    const msg = e.name === 'TokenExpiredError' ? 'Sesión expirada. Inicia sesión de nuevo.' : 'Token inválido.';
    return res.status(401).json({ ok:false, error:msg, expired: e.name==='TokenExpiredError' });
  }

  // Verificar que la sesión aún existe en BD
  const th = hashToken(token);
  const sesion = db.prepare(`SELECT s.*, u.activo FROM sesiones s JOIN usuarios u ON u.id=s.usuario_id WHERE s.token_hash=? AND s.expira_en > datetime('now','localtime')`).get(th);
  if (!sesion || !sesion.activo) {
    return res.status(401).json({ ok:false, error:'Sesión inválida o usuario desactivado.', expired:true });
  }

  req.user = payload;
  req.token = token;
  next();
}

// ── Middleware: verificar rol ────────────────────────────────────────────────
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ ok:false, error:'No autenticado.' });
    if (!roles.includes(req.user.rol)) {
      return res.status(403).json({ ok:false, error:`Acceso denegado. Se requiere rol: ${roles.join(' o ')}.` });
    }
    next();
  };
}

// ── Login ─────────────────────────────────────────────────────────────────────
function login(req, res) {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ ok:false, error:'Email y contraseña requeridos.' });

  const user = db.prepare(`SELECT * FROM usuarios WHERE email=? AND activo=1`).get(email.trim().toLowerCase());
  if (!user || !bcrypt.compareSync(password, user.password)) {
    return res.status(401).json({ ok:false, error:'Credenciales incorrectas.' });
  }

  const payload = { id:user.id, nombre:user.nombre, email:user.email, rol:user.rol };
  const token   = signToken(payload);
  const th      = hashToken(token);

  // Guardar sesión en BD
  const expDate = new Date(); expDate.setHours(expDate.getHours()+8);
  db.prepare(`INSERT INTO sesiones (usuario_id,token_hash,ip,user_agent,expira_en) VALUES (?,?,?,?,?)`)
    .run(user.id, th, req.ip, req.headers['user-agent']||'', expDate.toISOString().slice(0,19).replace('T',' '));

  // Actualizar último acceso
  db.prepare(`UPDATE usuarios SET ultimo_acceso=datetime('now','localtime') WHERE id=?`).run(user.id);

  // Limpiar sesiones expiradas del mismo usuario
  db.prepare(`DELETE FROM sesiones WHERE usuario_id=? AND expira_en <= datetime('now','localtime')`).run(user.id);

  res.cookie('obscvra_token', token, {
    httpOnly: true,
    secure:   process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge:   8 * 60 * 60 * 1000
  });

  res.json({ ok:true, data:{ token, user:payload } });
}

// ── Logout ────────────────────────────────────────────────────────────────────
function logout(req, res) {
  if (req.token) {
    const th = hashToken(req.token);
    db.prepare(`DELETE FROM sesiones WHERE token_hash=?`).run(th);
  }
  res.clearCookie('obscvra_token');
  res.json({ ok:true, data:{ message:'Sesión cerrada.' } });
}

// ── Me ────────────────────────────────────────────────────────────────────────
function me(req, res) {
  const user = db.prepare(`SELECT id,nombre,email,rol,creado_en,ultimo_acceso FROM usuarios WHERE id=?`).get(req.user.id);
  if (!user) return res.status(404).json({ ok:false, error:'Usuario no encontrado.' });
  res.json({ ok:true, data:user });
}

// ── Cambiar contraseña ────────────────────────────────────────────────────────
function changePassword(req, res) {
  const { actual, nueva } = req.body;
  if (!actual || !nueva) return res.status(400).json({ ok:false, error:'Contraseña actual y nueva requeridas.' });
  if (nueva.length < 8) return res.status(400).json({ ok:false, error:'La nueva contraseña debe tener al menos 8 caracteres.' });

  const user = db.prepare(`SELECT * FROM usuarios WHERE id=?`).get(req.user.id);
  if (!bcrypt.compareSync(actual, user.password)) {
    return res.status(401).json({ ok:false, error:'Contraseña actual incorrecta.' });
  }

  const hash = bcrypt.hashSync(nueva, 12);
  db.prepare(`UPDATE usuarios SET password=? WHERE id=?`).run(hash, user.id);
  // Cerrar todas las demás sesiones
  if (req.token) {
    const th = hashToken(req.token);
    db.prepare(`DELETE FROM sesiones WHERE usuario_id=? AND token_hash!=?`).run(user.id, th);
  }
  res.json({ ok:true, data:{ message:'Contraseña actualizada. Otras sesiones cerradas.' } });
}

module.exports = { requireAuth, requireRole, login, logout, me, changePassword, signToken, hashToken };
