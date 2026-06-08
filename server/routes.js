'use strict';
const express = require('express');
const router  = express.Router();
const db      = require('./db');
const { requireRole } = require('./auth');

function ok(res, data)       { res.json({ ok:true, data }); }
function err(res, msg, code=400) { res.status(code).json({ ok:false, error:msg }); }

// ═══════════════════════════════════════════════════════
// PRODUCTOS
// ═══════════════════════════════════════════════════════
router.get('/productos', (req, res) => {
  const prods = db.prepare(`SELECT * FROM productos WHERE activo=1 ORDER BY creado_en DESC`).all();
  const metrics = db.prepare(`
    SELECT p.id,
      COUNT(v.id)                         AS total_ventas,
      COALESCE(SUM(v.cantidad),0)         AS total_piezas,
      COALESCE(SUM(v.total),0)            AS facturado,
      COALESCE(SUM(v.cobrado),0)          AS cobrado,
      COALESCE(SUM(v.total-v.cobrado),0)  AS pendiente
    FROM productos p LEFT JOIN ventas v ON v.producto_id=p.id
    GROUP BY p.id
  `).all().reduce((a,r)=>{ a[r.id]=r; return a; },{});
  ok(res, prods.map(p=>({...p,...(metrics[p.id]||{})})));
});

router.get('/productos/:id', (req, res) => {
  const p = db.prepare(`SELECT * FROM productos WHERE id=?`).get(req.params.id);
  if (!p) return err(res,'Producto no encontrado',404);
  const ventas  = db.prepare(`SELECT v.*,u.nombre AS vendedor_nombre FROM ventas v LEFT JOIN usuarios u ON u.id=v.vendedor_id WHERE v.producto_id=? ORDER BY v.fecha_venta DESC`).all(p.id);
  const mensual = db.prepare(`SELECT strftime('%m',fecha_venta) AS mes,COUNT(*) AS ventas,SUM(total) AS facturado,SUM(cobrado) AS cobrado FROM ventas WHERE producto_id=? GROUP BY mes ORDER BY mes`).all(p.id);
  ok(res,{...p,ventas,mensual});
});

router.post('/productos', requireRole('admin','vendedor'), (req, res) => {
  const { nombre, precio, categoria, emoji='💀', sku='', descripcion='', stock=0 } = req.body;
  if (!nombre||!precio||!categoria) return err(res,'nombre, precio y categoría son requeridos');
  const count = db.prepare(`SELECT COUNT(*) as c FROM productos`).get().c;
  const id = `REL-${String(count+1).padStart(3,'0')}`;
  db.prepare(`INSERT INTO productos (id,nombre,precio,categoria,emoji,sku,descripcion,stock,creado_por) VALUES (?,?,?,?,?,?,?,?,?)`)
    .run(id,nombre,+precio,categoria,emoji,sku,descripcion,+stock,req.user.id);
  ok(res, db.prepare(`SELECT * FROM productos WHERE id=?`).get(id));
});

router.put('/productos/:id', requireRole('admin','vendedor'), (req, res) => {
  const p = db.prepare(`SELECT * FROM productos WHERE id=?`).get(req.params.id);
  if (!p) return err(res,'Producto no encontrado',404);
  const f = req.body;
  db.prepare(`UPDATE productos SET nombre=?,precio=?,categoria=?,emoji=?,sku=?,descripcion=?,stock=? WHERE id=?`)
    .run(f.nombre||p.nombre,+(f.precio||p.precio),f.categoria||p.categoria,f.emoji||p.emoji,f.sku||p.sku,f.descripcion||p.descripcion,+(f.stock??p.stock),p.id);
  ok(res, db.prepare(`SELECT * FROM productos WHERE id=?`).get(p.id));
});

router.delete('/productos/:id', requireRole('admin'), (req, res) => {
  const p = db.prepare(`SELECT id FROM productos WHERE id=?`).get(req.params.id);
  if (!p) return err(res,'Producto no encontrado',404);
  db.prepare(`UPDATE productos SET activo=0 WHERE id=?`).run(p.id);
  ok(res,{id:p.id});
});

// ═══════════════════════════════════════════════════════
// VENTAS
// ═══════════════════════════════════════════════════════
router.get('/ventas', (req, res) => {
  const { q='', producto='', estado='', mes='' } = req.query;
  let sql = `
    SELECT v.*, p.nombre AS producto_nombre, p.emoji AS producto_emoji, p.categoria, u.nombre AS vendedor_nombre
    FROM ventas v
    JOIN productos p ON p.id=v.producto_id
    LEFT JOIN usuarios u ON u.id=v.vendedor_id
    WHERE 1=1
  `;
  const params=[];
  if(q)        { sql+=` AND (v.id LIKE ? OR v.cliente LIKE ? OR p.nombre LIKE ?)`; const w=`%${q}%`; params.push(w,w,w); }
  if(producto) { sql+=` AND v.producto_id=?`; params.push(producto); }
  if(estado)   { sql+=` AND v.estado_pago=?`; params.push(estado); }
  if(mes)      { sql+=` AND strftime('%m',v.fecha_venta)=?`; params.push(mes.padStart(2,'0')); }
  sql+=` ORDER BY v.fecha_venta DESC, v.creado_en DESC`;
  ok(res, db.prepare(sql).all(...params));
});

router.get('/ventas/:id', (req, res) => {
  const v = db.prepare(`SELECT v.*,p.nombre AS producto_nombre,p.emoji,p.precio AS precio_base FROM ventas v JOIN productos p ON p.id=v.producto_id WHERE v.id=?`).get(req.params.id);
  if (!v) return err(res,'Venta no encontrada',404);
  const cobros = db.prepare(`SELECT c.*,u.nombre AS registrado_por_nombre FROM cobros c LEFT JOIN usuarios u ON u.id=c.registrado_por WHERE c.venta_id=? ORDER BY c.fecha_cobro DESC`).all(v.id);
  ok(res,{...v,cobros});
});

router.post('/ventas', requireRole('admin','vendedor'), (req, res) => {
  const { producto_id, cliente, contacto='', cantidad=1, precio_unit, fecha_venta, fecha_vence='', estado_pago='Pendiente', cobrado=0, canal='', notas='', es_plan=0, num_pagos=0 } = req.body;
  if (!producto_id||!cliente||!precio_unit||!fecha_venta) return err(res,'Campos requeridos: producto_id, cliente, precio_unit, fecha_venta');
  const prod = db.prepare(`SELECT * FROM productos WHERE id=? AND activo=1`).get(producto_id);
  if (!prod) return err(res,'Producto no existe',404);
  const total = +(cantidad*precio_unit).toFixed(2);
  const cob   = Math.min(+cobrado,total);
  const count = db.prepare(`SELECT COUNT(*) as c FROM ventas`).get().c;
  const id    = `VNT-${String(count+1).padStart(4,'0')}`;
  const tx = db.transaction(()=>{
    db.prepare(`INSERT INTO ventas (id,producto_id,cliente,contacto,cantidad,precio_unit,total,fecha_venta,fecha_vence,estado_pago,cobrado,es_plan,num_pagos,canal,notas,vendedor_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(id,producto_id,cliente,contacto,+cantidad,+precio_unit,total,fecha_venta,fecha_vence,estado_pago,cob,es_plan?1:0,+num_pagos||0,canal,notas,req.user.id);
    if(cob>0){
      const cc=db.prepare(`SELECT COUNT(*) as c FROM cobros`).get().c;
      db.prepare(`INSERT INTO cobros (id,venta_id,monto,fecha_cobro,metodo,referencia,estado,registrado_por) VALUES (?,?,?,?,?,?,?,?)`)
        .run(`COB-${String(cc+1).padStart(4,'0')}`,id,cob,fecha_venta,'Transferencia SPEI',`AUTO-${Date.now()}`,estado_pago,req.user.id);
    }
  });
  tx();
  ok(res, db.prepare(`SELECT v.*,p.nombre AS producto_nombre,p.emoji FROM ventas v JOIN productos p ON p.id=v.producto_id WHERE v.id=?`).get(id));
});

router.put('/ventas/:id', requireRole('admin','vendedor'), (req, res) => {
  const v = db.prepare(`SELECT * FROM ventas WHERE id=?`).get(req.params.id);
  if (!v) return err(res,'Venta no encontrada',404);
  const f=req.body;
  const cantidad    = f.cantidad    !== undefined ? +f.cantidad    : v.cantidad;
  const precio_unit = f.precio_unit !== undefined ? +f.precio_unit : v.precio_unit;
  const total       = +(cantidad*precio_unit).toFixed(2);
  const cobrado     = f.cobrado     !== undefined ? Math.min(+f.cobrado,total) : v.cobrado;
  const es_plan     = f.es_plan     !== undefined ? (f.es_plan?1:0) : v.es_plan;
  const num_pagos   = f.num_pagos   !== undefined ? (+f.num_pagos||0) : v.num_pagos;
  db.prepare(`UPDATE ventas SET producto_id=?,cliente=?,contacto=?,cantidad=?,precio_unit=?,total=?,fecha_venta=?,fecha_vence=?,estado_pago=?,cobrado=?,es_plan=?,num_pagos=?,canal=?,notas=? WHERE id=?`)
    .run(f.producto_id||v.producto_id,f.cliente||v.cliente,f.contacto||v.contacto,cantidad,precio_unit,total,f.fecha_venta||v.fecha_venta,f.fecha_vence||v.fecha_vence,f.estado_pago||v.estado_pago,cobrado,es_plan,num_pagos,f.canal||v.canal,f.notas||v.notas,v.id);
  ok(res, db.prepare(`SELECT v.*,p.nombre AS producto_nombre,p.emoji FROM ventas v JOIN productos p ON p.id=v.producto_id WHERE v.id=?`).get(v.id));
});

router.delete('/ventas/:id', requireRole('admin'), (req, res) => {
  const v = db.prepare(`SELECT id FROM ventas WHERE id=?`).get(req.params.id);
  if (!v) return err(res,'Venta no encontrada',404);
  db.transaction(()=>{
    db.prepare(`DELETE FROM cobros WHERE venta_id=?`).run(v.id);
    db.prepare(`DELETE FROM ventas WHERE id=?`).run(v.id);
  })();
  ok(res,{id:v.id});
});

// ═══════════════════════════════════════════════════════
// COBROS
// ═══════════════════════════════════════════════════════
router.get('/cobros', (req, res) => {
  const { q='', producto='', estado='' } = req.query;
  let sql=`
    SELECT c.*,v.cliente,v.total AS venta_total,v.fecha_vence,p.nombre AS producto_nombre,p.emoji,v.producto_id,u.nombre AS registrado_nombre
    FROM cobros c JOIN ventas v ON v.id=c.venta_id JOIN productos p ON p.id=v.producto_id LEFT JOIN usuarios u ON u.id=c.registrado_por
    WHERE 1=1
  `;
  const params=[];
  if(q)        { sql+=` AND (c.id LIKE ? OR v.cliente LIKE ? OR c.referencia LIKE ?)`; const w=`%${q}%`; params.push(w,w,w); }
  if(producto) { sql+=` AND v.producto_id=?`; params.push(producto); }
  if(estado)   { sql+=` AND c.estado=?`; params.push(estado); }
  sql+=` ORDER BY c.creado_en DESC`;
  ok(res, db.prepare(sql).all(...params).map(c=>({...c,pendiente:+(c.venta_total-c.monto).toFixed(2)})));
});

router.post('/cobros', requireRole('admin','vendedor'), (req, res) => {
  const { venta_id, monto, fecha_cobro, metodo='Transferencia SPEI', referencia='', estado='Pagado', notas='' } = req.body;
  if (!venta_id||!monto||!fecha_cobro) return err(res,'venta_id, monto y fecha_cobro son requeridos');
  const v = db.prepare(`SELECT * FROM ventas WHERE id=?`).get(venta_id);
  if (!v) return err(res,'Venta no encontrada',404);
  const count  = db.prepare(`SELECT COUNT(*) as c FROM cobros`).get().c;
  const cobId  = `COB-${String(count+1).padStart(4,'0')}`;
  const newCob = Math.min(+(v.cobrado+(+monto)).toFixed(2),v.total);
  db.transaction(()=>{
    db.prepare(`INSERT INTO cobros (id,venta_id,monto,fecha_cobro,metodo,referencia,estado,notas,registrado_por) VALUES (?,?,?,?,?,?,?,?,?)`)
      .run(cobId,venta_id,+monto,fecha_cobro,metodo,referencia||`CLAVE-${Date.now()}`,estado,notas,req.user.id);
    db.prepare(`UPDATE ventas SET cobrado=?,estado_pago=? WHERE id=?`).run(newCob,estado,venta_id);
  })();
  ok(res, db.prepare(`SELECT c.*,v.cliente,v.total AS venta_total,v.fecha_vence,p.nombre AS producto_nombre,p.emoji FROM cobros c JOIN ventas v ON v.id=c.venta_id JOIN productos p ON p.id=v.producto_id WHERE c.id=?`).get(cobId));
});

router.delete('/cobros/:id', requireRole('admin'), (req, res) => {
  const c = db.prepare(`SELECT * FROM cobros WHERE id=?`).get(req.params.id);
  if (!c) return err(res,'Cobro no encontrado',404);
  db.transaction(()=>{
    const v = db.prepare(`SELECT * FROM ventas WHERE id=?`).get(c.venta_id);
    if(v){ const nc=Math.max(0,+(v.cobrado-c.monto).toFixed(2)); db.prepare(`UPDATE ventas SET cobrado=?,estado_pago=? WHERE id=?`).run(nc,nc<v.total?'Pendiente':'Pagado',v.id); }
    db.prepare(`DELETE FROM cobros WHERE id=?`).run(c.id);
  })();
  ok(res,{id:c.id});
});

// ═══════════════════════════════════════════════════════
// DASHBOARD
// ═══════════════════════════════════════════════════════
router.get('/dashboard', (req, res) => {
  const kpis = db.prepare(`
    SELECT COUNT(*) AS total_ventas,
      COALESCE(SUM(total),0)   AS facturado,
      COALESCE(SUM(cobrado),0) AS cobrado,
      COALESCE(SUM(total-cobrado),0) AS pendiente,
      COALESCE(SUM(CASE WHEN estado_pago='Vencido'   THEN 1 ELSE 0 END),0) AS vencidos,
      COALESCE(SUM(CASE WHEN estado_pago='Pendiente' THEN 1 ELSE 0 END),0) AS pendientes_count,
      COALESCE(SUM(CASE WHEN estado_pago='Pagado'    THEN 1 ELSE 0 END),0) AS pagados_count,
      COALESCE(SUM(cantidad),0) AS total_piezas
    FROM ventas`).get();
  const por_producto = db.prepare(`
    SELECT p.id,p.nombre,p.emoji,p.categoria,p.precio,p.stock,
      COUNT(v.id) AS ventas, COALESCE(SUM(v.cantidad),0) AS piezas,
      COALESCE(SUM(v.total),0) AS facturado, COALESCE(SUM(v.cobrado),0) AS cobrado,
      COALESCE(SUM(v.total-v.cobrado),0) AS pendiente,
      SUM(CASE WHEN v.estado_pago='Vencido' THEN 1 ELSE 0 END) AS vencidos
    FROM productos p LEFT JOIN ventas v ON v.producto_id=p.id WHERE p.activo=1 GROUP BY p.id ORDER BY facturado DESC`).all();
  const mensual = db.prepare(`SELECT strftime('%m',fecha_venta) AS mes,COUNT(*) AS ventas,SUM(total) AS facturado,SUM(cobrado) AS cobrado,SUM(total-cobrado) AS pendiente FROM ventas GROUP BY mes ORDER BY mes`).all();
  const por_canal = db.prepare(`SELECT canal,COUNT(*) AS ventas,SUM(total) AS facturado,SUM(cobrado) AS cobrado FROM ventas WHERE canal!='' GROUP BY canal ORDER BY facturado DESC LIMIT 8`).all();
  ok(res,{kpis,por_producto,mensual,por_canal});
});

// EXPORT CSV
router.get('/export/csv', (req, res) => {
  const ventas = db.prepare(`
    SELECT v.id,p.nombre AS producto,v.cliente,v.cantidad,v.precio_unit,v.total,v.cobrado,
           v.total-v.cobrado AS pendiente,v.fecha_venta,v.fecha_vence,v.estado_pago,v.canal,v.notas,u.nombre AS vendedor
    FROM ventas v JOIN productos p ON p.id=v.producto_id LEFT JOIN usuarios u ON u.id=v.vendedor_id ORDER BY v.fecha_venta DESC`).all();
  const header=['Folio','Producto','Cliente','Piezas','Precio Unit.','Total','Cobrado','Pendiente','Fecha Venta','Vencimiento','Estado Pago','Canal','Notas','Vendedor'];
  const rows=ventas.map(v=>[v.id,v.producto,v.cliente,v.cantidad,v.precio_unit,v.total,v.cobrado,v.pendiente,v.fecha_venta,v.fecha_vence,v.estado_pago,v.canal,v.notas,v.vendedor].map(x=>`"${x??''}"`).join(','));
  res.setHeader('Content-Type','text/csv; charset=utf-8');
  res.setHeader('Content-Disposition','attachment; filename="obscvra_ventas.csv"');
  res.send('\uFEFF'+[header.join(','),...rows].join('\n'));
});

module.exports = router;
