# ☠ Ann Catt Black — Sistema de Ventas Gótico Dark v2.0

Sistema **full-stack completo** con autenticación JWT, roles de usuario, control de acceso por rol, y seguimiento de ventas y pagos para productos góticos y de decoración oscura.

---

## 🔑 Cuentas de ejemplo

| Rol | Email | Contraseña | Permisos |
|-----|-------|-----------|----------|
| **Admin** | admin@obscvra.mx | Admin123! | Todo: crear, editar, eliminar, gestionar usuarios |
| **Vendedor** | luna@obscvra.mx | Vend123! | Crear/editar ventas y cobros, ver reportes |
| **Lector** | lector@obscvra.mx | Lector123! | Solo lectura, sin botones de escritura |

---

## 🛠 Stack tecnológico

| Capa | Tecnología |
|------|-----------|
| Backend | Node.js + Express |
| Base de Datos | SQLite (better-sqlite3) |
| Autenticación | JWT + bcrypt + cookies httpOnly |
| Frontend | HTML + CSS + JS Vanilla (SPA) |
| Moneda | Pesos Mexicanos ($MXN) |

---

## 🖥 Ejecutar en local

### Requisitos
- [Node.js](https://nodejs.org) v18 o superior

```bash
# 1. Instalar dependencias
npm install

# 2. Iniciar servidor
npm start
```

Abre → **http://localhost:3000**

La base de datos se crea sola en `/data/obscvra.db` con usuarios y 65 ventas de ejemplo.

### Modo desarrollo (auto-recarga)
```bash
npm run dev
```

### Variables de entorno opcionales
```env
PORT=3000
JWT_SECRET=tu_secreto_super_seguro_aqui
JWT_EXPIRES=8h
NODE_ENV=production
DB_DIR=/ruta/a/carpeta/data
```

---

## 🌐 Desplegar gratis en Railway

1. Sube a GitHub:
```bash
git init
git add .
git commit -m "⛧ OBSCVRA v2 with auth"
git branch -M main
git remote add origin https://github.com/TU_USUARIO/obscvra.git
git push -u origin main
```

2. En [railway.app](https://railway.app):
   - **New Project → Deploy from GitHub repo**
   - Selecciona tu repositorio
   - Agrega variables de entorno:
     ```
     NODE_ENV=production
     JWT_SECRET=cambia_esto_por_algo_muy_seguro_123!
     PORT=3000
     ```
   - Railway detecta Node.js y despliega automáticamente ✅

---

## 🔌 API Endpoints

### Auth (públicos)
| Método | Ruta | Descripción |
|--------|------|-------------|
| POST | `/api/auth/login` | Login → devuelve JWT |
| POST | `/api/auth/logout` | Cerrar sesión |
| GET | `/api/auth/me` | Usuario actual |
| PUT | `/api/auth/password` | Cambiar contraseña |

### Usuarios (solo admin)
| Método | Ruta |
|--------|------|
| GET | `/api/usuarios` |
| POST | `/api/usuarios` |
| PUT | `/api/usuarios/:id` |
| DELETE | `/api/usuarios/:id` |

### Recursos (requieren autenticación)
| Recurso | GET | POST | PUT | DELETE |
|---------|-----|------|-----|--------|
| `/api/productos` | ✅ todos | ✅ admin/vendedor | ✅ admin/vendedor | ✅ solo admin |
| `/api/ventas` | ✅ todos | ✅ admin/vendedor | ✅ admin/vendedor | ✅ solo admin |
| `/api/cobros` | ✅ todos | ✅ admin/vendedor | — | ✅ solo admin |
| `/api/dashboard` | ✅ todos | — | — | — |
| `/api/export/csv` | ✅ todos | — | — | — |

---

## 🛡 Seguridad implementada

- **Contraseñas hasheadas** con bcrypt (salt rounds: 12)
- **JWT firmado** con secreto configurable por variable de entorno
- **Tokens almacenados en BD** — logout invalida el token server-side
- **Cookie httpOnly** para proteger el token en producción
- **Control de roles** a nivel API y a nivel UI
- **Sesiones con expiración** de 8 horas
- **Limpieza automática** de sesiones expiradas al hacer login
- **Soft delete** en productos para preservar historial de ventas

---

## 📁 Estructura

```
obscvra/
├── server/
│   ├── index.js     ← Express + middlewares
│   ├── db.js        ← SQLite schema + seed
│   ├── auth.js      ← JWT, login, logout, middleware
│   ├── users.js     ← CRUD usuarios (admin)
│   └── routes.js    ← API de productos, ventas, cobros, reportes
├── public/
│   ├── index.html   ← Login + SPA
│   ├── css/
│   │   └── styles.css
│   └── js/
│       └── app.js
├── data/            ← Creada automáticamente
├── package.json
├── railway.toml
└── .gitignore
```

---

*⛧ OBSCVRA v2.0 — Sistema gótico dark para el comercio oscuro mexicano*
