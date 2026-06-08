'use strict';
const Database = require('better-sqlite3');
const bcrypt   = require('bcryptjs');
const path     = require('path');
const fs       = require('fs');

const DB_DIR = process.env.DB_DIR || path.join(__dirname, '../data');
if (!fs.existsSync(DB_DIR)) fs.mkdirSync(DB_DIR, { recursive: true });

const db = new Database(path.join(DB_DIR, 'obscvra.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// ── SCHEMA ──────────────────────────────────────────────────────────────────
db.exec(`
  CREATE TABLE IF NOT EXISTS usuarios (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    nombre     TEXT NOT NULL,
    email      TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password   TEXT NOT NULL,
    rol        TEXT NOT NULL DEFAULT 'vendedor',  -- admin | vendedor | lector
    activo     INTEGER NOT NULL DEFAULT 1,
    creado_en  TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    ultimo_acceso TEXT
  );

  CREATE TABLE IF NOT EXISTS sesiones (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    usuario_id INTEGER NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    ip         TEXT,
    user_agent TEXT,
    expira_en  TEXT NOT NULL,
    creado_en  TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    FOREIGN KEY (usuario_id) REFERENCES usuarios(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS productos (
    id          TEXT PRIMARY KEY,
    nombre      TEXT NOT NULL,
    precio      REAL NOT NULL,
    categoria   TEXT NOT NULL,
    emoji       TEXT DEFAULT '💀',
    sku         TEXT,
    descripcion TEXT,
    stock       INTEGER DEFAULT 0,
    activo      INTEGER DEFAULT 1,
    creado_por  INTEGER,
    creado_en   TEXT DEFAULT (datetime('now','localtime')),
    FOREIGN KEY (creado_por) REFERENCES usuarios(id)
  );

  CREATE TABLE IF NOT EXISTS ventas (
    id           TEXT PRIMARY KEY,
    producto_id  TEXT NOT NULL,
    cliente      TEXT NOT NULL,
    contacto     TEXT,
    cantidad     INTEGER NOT NULL DEFAULT 1,
    precio_unit  REAL NOT NULL,
    total        REAL NOT NULL,
    fecha_venta  TEXT NOT NULL,
    fecha_vence  TEXT,
    estado_pago  TEXT DEFAULT 'Pendiente',
    cobrado      REAL DEFAULT 0,
    es_plan      INTEGER DEFAULT 0,   -- venta a pagos / abonos
    num_pagos    INTEGER DEFAULT 0,   -- nº de pagos acordados (informativo)
    canal        TEXT,
    notas        TEXT,
    vendedor_id  INTEGER,
    creado_en    TEXT DEFAULT (datetime('now','localtime')),
    FOREIGN KEY (producto_id) REFERENCES productos(id),
    FOREIGN KEY (vendedor_id) REFERENCES usuarios(id)
  );

  CREATE TABLE IF NOT EXISTS cobros (
    id          TEXT PRIMARY KEY,
    venta_id    TEXT NOT NULL,
    monto       REAL NOT NULL,
    fecha_cobro TEXT NOT NULL,
    metodo      TEXT DEFAULT 'Transferencia SPEI',
    referencia  TEXT,
    estado      TEXT DEFAULT 'Pagado',
    notas       TEXT,
    registrado_por INTEGER,
    creado_en   TEXT DEFAULT (datetime('now','localtime')),
    FOREIGN KEY (venta_id)        REFERENCES ventas(id),
    FOREIGN KEY (registrado_por)  REFERENCES usuarios(id)
  );

  CREATE INDEX IF NOT EXISTS idx_ventas_producto  ON ventas(producto_id);
  CREATE INDEX IF NOT EXISTS idx_ventas_estado    ON ventas(estado_pago);
  CREATE INDEX IF NOT EXISTS idx_cobros_venta     ON cobros(venta_id);
  CREATE INDEX IF NOT EXISTS idx_sesiones_token   ON sesiones(token_hash);
  CREATE INDEX IF NOT EXISTS idx_sesiones_usuario ON sesiones(usuario_id);
`);

// ── MIGRACIONES (para bases de datos ya existentes) ─────────────────────────
const ventaCols = db.prepare(`PRAGMA table_info(ventas)`).all().map(c => c.name);
if (!ventaCols.includes('es_plan'))   db.exec(`ALTER TABLE ventas ADD COLUMN es_plan INTEGER DEFAULT 0`);
if (!ventaCols.includes('num_pagos')) db.exec(`ALTER TABLE ventas ADD COLUMN num_pagos INTEGER DEFAULT 0`);

// ── SEED ────────────────────────────────────────────────────────────────────
const userCount = db.prepare('SELECT COUNT(*) as n FROM usuarios').get().n;
if (userCount === 0) {
  console.log('🕯  Invocando datos iniciales…');

  const hashAdmin   = bcrypt.hashSync('Admin123!', 12);
  const hashVend    = bcrypt.hashSync('Vend123!',  12);
  const hashLector  = bcrypt.hashSync('Lector123!',12);

  const insertUser = db.prepare(`
    INSERT INTO usuarios (nombre, email, password, rol)
    VALUES (@nombre, @email, @password, @rol)
  `);

  insertUser.run({ nombre:'Administrador', email:'admin@obscvra.mx',   password:hashAdmin,  rol:'admin'    });
  insertUser.run({ nombre:'Vendedora Luna', email:'luna@obscvra.mx',   password:hashVend,   rol:'vendedor' });
  insertUser.run({ nombre:'Solo Lectura',   email:'lector@obscvra.mx', password:hashLector, rol:'lector'   });

  const insertProd = db.prepare(`
    INSERT INTO productos (id,nombre,precio,categoria,emoji,sku,descripcion,stock,creado_por)
    VALUES (@id,@nombre,@precio,@categoria,@emoji,@sku,@descripcion,@stock,1)
  `);

  const productos = [
    { id:'REL-001', nombre:'Cráneo de Obsidiana Decorativo',    precio:580,  categoria:'Decoración del Hogar', emoji:'💀', sku:'OBS-CRN-01', descripcion:'Cráneo tallado a mano en obsidiana volcánica negra', stock:15 },
    { id:'REL-002', nombre:'Candelabro Gótico de Hierro',       precio:1290, categoria:'Decoración del Hogar', emoji:'🕯', sku:'CAND-GOT-02', descripcion:'Candelabro forjado 7 brazos con rosas negras', stock:8 },
    { id:'REL-003', nombre:'Collar Pentáculo Plateado',         precio:320,  categoria:'Joyería Oscura',       emoji:'⛧', sku:'JOY-PEN-03', descripcion:'Plata 925 con grabado de pentáculo invertido', stock:22 },
    { id:'REL-004', nombre:'Aretes Colgantes Calavera',         precio:185,  categoria:'Accesorios',           emoji:'💍', sku:'ACC-ART-04', descripcion:'Aretes artesanales con micro-calaveras en resina negra', stock:30 },
    { id:'REL-005', nombre:'Espejo Biselado Marco Victoriano',  precio:2150, categoria:'Decoración del Hogar', emoji:'🪞', sku:'DEC-ESP-05', descripcion:'Espejo con marco de madera tallada estilo victoriano negro', stock:5 },
    { id:'REL-006', nombre:'Set de Velas Negras Rituales',      precio:220,  categoria:'Velas & Rituales',     emoji:'🖤', sku:'VEL-SET-06', descripcion:'Pack 13 velas negras de cera virgen con esencias', stock:40 },
    { id:'REL-007', nombre:'Tapiz Dragón Nocturno',             precio:890,  categoria:'Textiles Góticos',     emoji:'🐉', sku:'TEX-TAP-07', descripcion:'Tapiz de terciopelo bordado con dragón oscuro', stock:12 },
    { id:'REL-008', nombre:'Figura Ángel Caído Resina',         precio:750,  categoria:'Figuras & Estatuas',   emoji:'🦇', sku:'FIG-ANG-08', descripcion:'Estatua ángel caído en resina pintada a mano 25cm', stock:9 },
    { id:'REL-009', nombre:'Pulsera Calaveras Cuero Negro',     precio:145,  categoria:'Accesorios',           emoji:'🖤', sku:'ACC-PUL-09', descripcion:'Pulsera artesanal cuero genuino con calaveras de metal', stock:35 },
    { id:'REL-010', nombre:'Incensario Dragón de Bronce',       precio:380,  categoria:'Velas & Rituales',     emoji:'🔥', sku:'INC-DRG-10', descripcion:'Incensario de bronce en forma de dragón enroscado', stock:18 },
  ];

  const insertVenta = db.prepare(`
    INSERT INTO ventas (id,producto_id,cliente,contacto,cantidad,precio_unit,total,fecha_venta,fecha_vence,estado_pago,cobrado,canal,notas,vendedor_id)
    VALUES (@id,@producto_id,@cliente,@contacto,@cantidad,@precio_unit,@total,@fecha_venta,@fecha_vence,@estado_pago,@cobrado,@canal,@notas,@vendedor_id)
  `);

  const insertCobro = db.prepare(`
    INSERT INTO cobros (id,venta_id,monto,fecha_cobro,metodo,referencia,estado,registrado_por)
    VALUES (@id,@venta_id,@monto,@fecha_cobro,@metodo,@referencia,@estado,@registrado_por)
  `);

  const clientes  = ['Valentina Sombra','Rodrigo de la Cruz','Isabela Noche','Dante Alcántara','Lilith Mendoza','Edgar Poe Garza','Morgana Villanueva','Lucifer Ibarra','Carmilla Reyes','Dorian Montoya','Seraphina Vega','Malakai Torres'];
  const canales   = ['Instagram','TikTok Shop','Mercado Libre','Feria Gótica','WhatsApp','Facebook Marketplace','Etsy MX'];
  const metodos   = ['Transferencia SPEI','Efectivo','Mercado Pago','CoDi','Tarjeta Débito'];
  const estados   = ['Pagado','Pagado','Pagado','Pendiente','Pendiente','Vencido','Cancelado'];
  const rnd       = a => a[Math.floor(Math.random()*a.length)];

  function fechaStr(moOffset) {
    const d = new Date(2025, moOffset, Math.floor(Math.random()*27)+1);
    return d.toISOString().slice(0,10);
  }
  function addD(f,n){ const d=new Date(f); d.setDate(d.getDate()+n); return d.toISOString().slice(0,10); }

  const seedTx = db.transaction(() => {
    productos.forEach(p => insertProd.run(p));
    let sN=1, cN=1;
    for (let i=0;i<65;i++) {
      const prod = rnd(productos);
      const mo   = Math.floor(Math.random()*6);
      const fv   = fechaStr(mo);
      const qty  = Math.ceil(Math.random()*3);
      const pu   = +(prod.precio*(0.88+Math.random()*0.24)).toFixed(2);
      const tot  = +(pu*qty).toFixed(2);
      const st   = rnd(estados);
      const cob  = st==='Pagado'?tot:st==='Pendiente'?+(tot*Math.random()*0.55).toFixed(2):0;
      const vid  = `VNT-${String(sN++).padStart(4,'0')}`;
      insertVenta.run({
        id:vid, producto_id:prod.id, cliente:rnd(clientes), contacto:'',
        cantidad:qty, precio_unit:pu, total:tot,
        fecha_venta:fv, fecha_vence:addD(fv,rnd([15,30,45])),
        estado_pago:st, cobrado:+cob.toFixed(2),
        canal:rnd(canales), notas:'', vendedor_id:rnd([1,2])
      });
      if(cob>0){
        insertCobro.run({
          id:`COB-${String(cN++).padStart(4,'0')}`,
          venta_id:vid, monto:+cob.toFixed(2),
          fecha_cobro:addD(fv,Math.floor(Math.random()*4)),
          metodo:rnd(metodos),
          referencia:`CLAVE-${Math.floor(Math.random()*900000+100000)}`,
          estado:st, registrado_por:rnd([1,2])
        });
      }
    }
  });
  seedTx();
  console.log('✦ Base de datos inicializada correctamente');
}

module.exports = db;
