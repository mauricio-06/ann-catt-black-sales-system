'use strict';
const express      = require('express');
const cors         = require('cors');
const cookieParser = require('cookie-parser');
const path         = require('path');

const { requireAuth, login, logout, me, changePassword } = require('./auth');

const app  = express();
const PORT = process.env.PORT || 3000;

// ── Middleware ───────────────────────────────────────
app.use(cors({ origin: true, credentials: true }));
app.use(express.json());
app.use(express.urlencoded({ extended:true }));
app.use(cookieParser());

// ── Auth routes (públicas) ───────────────────────────
app.post('/api/auth/login',  login);
app.post('/api/auth/logout', requireAuth, logout);
app.get( '/api/auth/me',     requireAuth, me);
app.put( '/api/auth/password', requireAuth, changePassword);

// ── Rutas protegidas ─────────────────────────────────
app.use('/api/usuarios', requireAuth, require('./users'));
app.use('/api',          requireAuth, require('./routes'));

// ── Static frontend ──────────────────────────────────
app.use(express.static(path.join(__dirname, '../public')));

// SPA fallback
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/index.html'));
});

// ── Global error handler ─────────────────────────────
app.use((err, req, res, next) => {
  console.error('💀', err.message);
  res.status(500).json({ ok:false, error: err.message });
});

app.listen(PORT, () => {
  console.log(`\n⛧  OBSCVRA corriendo en http://localhost:${PORT}`);
  console.log(`🕯  Ambiente: ${process.env.NODE_ENV||'desarrollo'}`);
  console.log(`\n   Admin:   admin@obscvra.mx  /  Admin123!`);
  console.log(`   Vendedor: luna@obscvra.mx   /  Vend123!`);
  console.log(`   Lector:   lector@obscvra.mx /  Lector123!\n`);
});
