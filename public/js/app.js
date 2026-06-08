'use strict';
// ═══════════════════════════════════════════════════════
//  OBSCVRA — Frontend con autenticación JWT
// ═══════════════════════════════════════════════════════

const API = '/api';
const MESES = ['','Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
const MESES_C = ['','Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];

let TOKEN = localStorage.getItem('obscvra_token') || null;
let CURRENT_USER = null;
let allProducts = [];
let curView = 'overview';
let vPage=1, cPage=1;
const PG = 10;

// ── Debounce ─────────────────────────────────────────
const _dbt = {};
function debounce(fn, ms) {
  return (...args) => { clearTimeout(_dbt[fn]); _dbt[fn] = setTimeout(()=>fn(...args), ms); };
}

// ── Format MXN ───────────────────────────────────────
function mxn(n) {
  return '$'+Number(n||0).toLocaleString('es-MX',{minimumFractionDigits:2,maximumFractionDigits:2});
}

// ── HTTP helpers ──────────────────────────────────────
async function apiFetch(path, opts={}) {
  const headers = { 'Content-Type':'application/json' };
  if (TOKEN) headers['Authorization'] = `Bearer ${TOKEN}`;
  const res = await fetch(API+path, {
    ...opts,
    headers: { ...headers, ...(opts.headers||{}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined
  });
  const j = await res.json();
  if (res.status === 401) { handleAuthError(j); throw new Error(j.error); }
  if (!j.ok) throw new Error(j.error||'Error desconocido');
  return j.data;
}
const apiGet    = p       => apiFetch(p);
const apiPost   = (p,b)   => apiFetch(p,{method:'POST',body:b});
const apiPut    = (p,b)   => apiFetch(p,{method:'PUT',body:b});
const apiDelete = p       => apiFetch(p,{method:'DELETE'});

function handleAuthError(j) {
  TOKEN = null; localStorage.removeItem('obscvra_token');
  showLogin();
  document.getElementById('loginError').textContent = j.error||'Sesión expirada.';
}

// ═══════════════════════════════════════════════════════
//  AUTH — LOGIN / LOGOUT
// ═══════════════════════════════════════════════════════
async function doLogin(e) {
  e.preventDefault();
  const btn = document.getElementById('loginBtn');
  const txt = document.getElementById('loginBtnTxt');
  const errEl = document.getElementById('loginError');
  errEl.textContent = '';
  btn.disabled = true;
  txt.innerHTML = '<span class="spinner"></span> Invocando…';

  try {
    const data = await apiFetch('/auth/login', {
      method:'POST',
      body: { email: document.getElementById('lEmail').value, password: document.getElementById('lPass').value }
    });
    TOKEN = data.token;
    CURRENT_USER = data.user;
    localStorage.setItem('obscvra_token', TOKEN);
    await initApp();
  } catch(err) {
    errEl.textContent = err.message;
  } finally {
    btn.disabled = false;
    txt.textContent = 'Entrar';
  }
}

async function doLogout() {
  try { await apiPost('/auth/logout', {}); } catch(e) {}
  TOKEN = null; CURRENT_USER = null;
  localStorage.removeItem('obscvra_token');
  showLogin();
  toast('Sesión cerrada. Hasta la próxima noche.');
}

function showLogin() {
  document.getElementById('loginScreen').classList.remove('hidden');
  document.getElementById('appShell').classList.add('hidden');
}
function showApp() {
  document.getElementById('loginScreen').classList.add('hidden');
  document.getElementById('appShell').classList.remove('hidden');
}
function togglePass() {
  const inp = document.getElementById('lPass');
  inp.type = inp.type==='password' ? 'text' : 'password';
}

// ── Tema claro / oscuro ───────────────────────────────
function applyTheme(t) {
  document.documentElement.setAttribute('data-theme', t);
  localStorage.setItem('obscvra_theme', t);
  document.querySelectorAll('.theme-toggle').forEach(btn => {
    btn.innerHTML = t === 'light' ? '<i class="fa-solid fa-moon"></i>' : '<i class="fa-solid fa-sun"></i>';
    btn.title = t === 'light' ? 'Cambiar a tema oscuro' : 'Cambiar a tema claro';
  });
}
function toggleTheme() {
  const cur = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  applyTheme(cur === 'light' ? 'dark' : 'light');
}
// Sincroniza el ícono del botón con el tema ya aplicado en <head>
applyTheme(document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark');

// ── Sidebar móvil ─────────────────────────────────────
function toggleSidebar() {
  const open = document.getElementById('sidebar').classList.toggle('open');
  document.getElementById('sidebarBackdrop').classList.toggle('show', open);
}
function closeSidebar() {
  document.getElementById('sidebar').classList.remove('open');
  document.getElementById('sidebarBackdrop').classList.remove('show');
}

// ═══════════════════════════════════════════════════════
//  INIT
// ═══════════════════════════════════════════════════════
async function initApp() {
  try {
    CURRENT_USER = await apiGet('/auth/me');
  } catch(e) { showLogin(); return; }

  showApp();
  applyRoleUI();
  updateUserCard();
  allProducts = await apiGet('/productos').catch(()=>[]);
  await renderOverview();
  refreshBadges();
}

function applyRoleUI() {
  const rol = CURRENT_USER?.rol;
  // Ocultar elementos de escritura si es lector
  document.querySelectorAll('.write-only').forEach(el => {
    el.style.display = (rol==='lector') ? 'none' : '';
  });
  // Mostrar/ocultar menú admin
  document.querySelectorAll('.admin-only').forEach(el => {
    el.style.display = (rol==='admin') ? '' : 'none';
  });
}

function updateUserCard() {
  if (!CURRENT_USER) return;
  const initials = CURRENT_USER.nombre.split(' ').map(w=>w[0]).join('').toUpperCase().slice(0,2);
  document.getElementById('userAvatar').textContent = initials;
  document.getElementById('userName').textContent   = CURRENT_USER.nombre;
  const rolLabels = { admin:'Administrador', vendedor:'Vendedor', lector:'Solo Lectura' };
  document.getElementById('userRoleBadge').textContent = rolLabels[CURRENT_USER.rol]||CURRENT_USER.rol;
  document.getElementById('userName').onclick = () => goto('perfil');
  document.getElementById('userAvatar').onclick = () => goto('perfil');
}

async function refreshBadges() {
  try {
    const [dash, cobros] = await Promise.all([apiGet('/dashboard'), apiGet('/cobros')]);
    document.getElementById('nbV').textContent  = dash.kpis.total_ventas;
    document.getElementById('nbC').textContent  = cobros.length;
    document.getElementById('nbP').textContent  = dash.por_producto.length;
  } catch(e) {}
}

// ═══════════════════════════════════════════════════════
//  ROUTER
// ═══════════════════════════════════════════════════════
const PAGE_TITLES = {overview:'<i class="fa-solid fa-gauge-high"></i> Altar Mayor',detalle:'<i class="fa-solid fa-circle-info"></i> Detalle',ventas:'<i class="fa-solid fa-cart-shopping"></i> Ventas',cobros:'<i class="fa-solid fa-hand-holding-dollar"></i> Cobros',productos:'<i class="fa-solid fa-book-skull"></i> Grimorio',reporte:'<i class="fa-solid fa-scroll"></i> Resumen',usuarios:'<i class="fa-solid fa-users"></i> Usuarios',perfil:'<i class="fa-solid fa-key"></i> Mi Perfil'};
const NAV_VIEWS   = ['overview','ventas','cobros','productos','reporte','usuarios'];

function goto(v) {
  curView = v;
  document.querySelectorAll('.nav-item').forEach((el,i) => el.classList.toggle('active', NAV_VIEWS[i]===v));
  document.querySelectorAll('.view').forEach(x => x.classList.remove('active'));
  document.getElementById('view-'+v)?.classList.add('active');
  document.getElementById('pageH').innerHTML = PAGE_TITLES[v]||v;

  const cta = document.getElementById('mainCTA');
  cta.style.display = (CURRENT_USER?.rol==='lector') ? 'none' : '';
  if(v==='cobros')   { cta.innerHTML='<i class="fa-solid fa-plus"></i> Registrar Cobro'; cta.onclick=openCobroModal; }
  else if(v==='productos'){ cta.innerHTML='<i class="fa-solid fa-plus"></i> Nuevo Producto'; cta.onclick=openProdModal; }
  else if(v==='usuarios') { cta.innerHTML='<i class="fa-solid fa-plus"></i> Nuevo Usuario'; cta.onclick=openUserModal; }
  else { cta.innerHTML='<i class="fa-solid fa-plus"></i> Nueva Venta'; cta.onclick=openSaleModal; }

  if(v==='overview')  renderOverview();
  if(v==='ventas')    { vPage=1; renderVentas(); }
  if(v==='cobros')    { cPage=1; renderCobros(); }
  if(v==='productos') renderProdTbl();
  if(v==='reporte')   renderReport();
  if(v==='usuarios')  renderUsers();
  if(v==='perfil')    renderPerfil();
}

// ── UI helpers ────────────────────────────────────────
function sbadge(s) {
  const m={Pagado:'sb-paid',Pendiente:'sb-pend',Vencido:'sb-over',Cancelado:'sb-canc'};
  return `<span class="sbadge ${m[s]||'sb-canc'}">${s}</span>`;
}
function rolbadge(r) {
  const m={admin:'sb-admin',vendedor:'sb-vendedor',lector:'sb-lector'};
  const l={admin:'Admin',vendedor:'Vendedor',lector:'Lector'};
  return `<span class="sbadge ${m[r]||'sb-lector'}">${l[r]||r}</span>`;
}
function scard(lbl,val,color,sub='') {
  return `<div class="stat-card c-${color}"><div class="stat-lbl">${lbl}</div><div class="stat-val">${val}</div><div class="stat-sub">${sub}</div></div>`;
}
function amtCls(s){ return s==='Pagado'?'paid':s==='Pendiente'?'pend':'over'; }
function emptyRow(cols,g,msg){ return `<tr><td colspan="${cols}"><div class="empty-st"><div class="empty-glyph">${g}</div><div class="empty-txt">${msg}</div></div></td></tr>`; }

function renderPag(cid,pg,total,cb){
  const pages=Math.max(1,Math.ceil(total/PG));
  const c=document.getElementById(cid); c.innerHTML='';
  const mk=(txt,active,fn)=>{ const b=document.createElement('button'); b.className='pBtn'+(active?' active':''); b.textContent=txt; b.onclick=fn; c.appendChild(b); };
  mk('‹',false,()=>{if(pg>1)cb(pg-1);});
  for(let i=1;i<=Math.min(pages,7);i++) mk(i,i===pg,()=>cb(i));
  const pi=document.createElement('span'); pi.className='pInfo'; pi.textContent=`pág.${pg}/${pages}`; c.appendChild(pi);
  mk('›',false,()=>{if(pg<pages)cb(pg+1);});
}

// ═══════════════════════════════════════════════════════
//  OVERVIEW
// ═══════════════════════════════════════════════════════
async function renderOverview() {
  try {
    const d = await apiGet('/dashboard');
    const k = d.kpis;
    const rate = k.facturado>0 ? Math.round(k.cobrado/k.facturado*100) : 0;
    document.getElementById('overviewStats').innerHTML =
      scard('Total Facturado',mxn(k.facturado),'gold',`<span class="chip chip-up">↑ ${k.total_ventas} ventas</span>`)+
      scard('Total Cobrado',mxn(k.cobrado),'violet',`<span class="chip chip-up">${rate}% cobrado</span>`)+
      scard('Por Cobrar',mxn(k.pendiente),'crimson',`<span class="chip chip-neu">${k.pendientes_count} pendientes</span>`)+
      scard('Ventas Vencidas',k.vencidos,'bone',`<span class="chip chip-dn"><i class="fa-solid fa-triangle-exclamation"></i> atención</span>`);

    allProducts = d.por_producto;
    document.getElementById('prodGrid').innerHTML = allProducts.map(p=>{
      const r=p.facturado>0?Math.round(p.cobrado/p.facturado*100):0;
      return `<div class="prod-card" onclick="showDetail('${p.id}')">
        <div class="prod-card-top">
          <div class="prod-glyph">${p.emoji}</div>
          <div class="prod-names"><div class="prod-name">${p.nombre}</div><div class="prod-cat-tag">${p.categoria}</div></div>
          <div><div class="prod-price">${mxn(p.precio)}</div><div class="prod-price-lbl">precio base</div></div>
        </div>
        <div class="prod-card-body">
          <div><div class="pm-lbl">Ventas</div><div class="pm-val violet">${p.ventas} <span style="font-size:10px;font-weight:400;color:var(--silver)">(${p.piezas}pzs)</span></div></div>
          <div><div class="pm-lbl">Facturado</div><div class="pm-val bone">${mxn(p.facturado)}</div></div>
          <div><div class="pm-lbl">Cobrado</div><div class="pm-val green">${mxn(p.cobrado)}</div></div>
          <div><div class="pm-lbl">Pendiente</div><div class="pm-val ${p.pendiente>0?'red':'green'}">${mxn(p.pendiente)}</div></div>
        </div>
        <div class="prod-card-foot">
          <div class="prog-wrap"><div class="prog-fill" style="width:${r}%"></div></div>
          <span class="prog-txt">${r}% cobrado</span>
        </div>
      </div>`;
    }).join('') || `<div style="grid-column:1/-1"><div class="empty-st"><div class="empty-glyph"><i class="fa-solid fa-book-skull"></i></div><div class="empty-txt">No hay productos en el grimorio</div></div></div>`;
  } catch(e){ toast(e.message,'err'); }
}

// ═══════════════════════════════════════════════════════
//  DETALLE PRODUCTO
// ═══════════════════════════════════════════════════════
async function showDetail(pid) {
  document.getElementById('detailContent').innerHTML='<div class="loading-row" style="padding:40px;text-align:center">Invocando detalles…</div>';
  goto('detalle');
  document.getElementById('backLink').onclick=()=>goto('overview');
  try {
    const p=await apiGet(`/productos/${pid}`);
    const vs=p.ventas||[]; const rev=vs.reduce((s,x)=>s+x.total,0); const cob=vs.reduce((s,x)=>s+x.cobrado,0);
    const rate=rev>0?Math.round(cob/rev*100):0;
    const mmap={}; for(let i=1;i<=6;i++) mmap[i]=0;
    (p.mensual||[]).forEach(m=>{if(mmap[+m.mes]!==undefined)mmap[+m.mes]=m.facturado;});
    const mvals=Object.values(mmap); const mmax=Math.max(...mvals,1);
    const bars=mvals.map((v,i)=>`<div class="mbar" style="height:${Math.max(2,Math.round(v/mmax*50))}px;background:linear-gradient(to top,var(--blood),var(--amethyst));opacity:${v>0?1:.14};" title="${MESES_C[i+1]}: ${mxn(v)}"></div>`).join('');
    const lbls=[1,2,3,4,5,6].map(i=>`<div class="mlbl">${MESES_C[i]}</div>`).join('');
    const rows=vs.slice(0,10).map(s=>`<tr>
      <td><div class="tmono">${s.id}</div></td><td>${s.cliente}</td>
      <td class="tmono">${s.cantidad}×${mxn(s.precio_unit)}</td>
      <td><span class="tamount">${mxn(s.total)}</span></td>
      <td><span class="tamount ${amtCls(s.estado_pago)}">${mxn(s.cobrado)}</span></td>
      <td>${sbadge(s.estado_pago)}</td><td class="tmono">${s.fecha_venta}</td>
    </tr>`).join('');
    document.getElementById('detailContent').innerHTML=`
      <div class="detail-left">
        <div class="detail-card">
          <div class="dprod-head"><div class="dprod-glyph">${p.emoji}</div><div><div class="dprod-name">${p.nombre}</div><div class="dprod-id">${p.id}·${p.sku||''}</div></div></div>
          <div style="font-size:12px;color:var(--silver);font-style:italic;margin-bottom:14px;">${p.descripcion||''}</div>
          <div class="dstat"><span class="dstat-lbl">Precio Base</span><span class="dstat-val" style="color:var(--candle)">${mxn(p.precio)}</span></div>
          <div class="dstat"><span class="dstat-lbl">Categoría</span><span class="dstat-val">${p.categoria}</span></div>
          <div class="dstat"><span class="dstat-lbl">Stock</span><span class="dstat-val">${p.stock??0} pzs</span></div>
          <div class="dstat"><span class="dstat-lbl">Ventas</span><span class="dstat-val" style="color:var(--lavender)">${vs.length} ventas · ${vs.reduce((s,x)=>s+x.cantidad,0)} pzs</span></div>
          <div class="dstat"><span class="dstat-lbl">Facturado</span><span class="dstat-val">${mxn(rev)}</span></div>
          <div class="dstat"><span class="dstat-lbl">Cobrado</span><span class="dstat-val" style="color:var(--green)">${mxn(cob)}</span></div>
          <div class="dstat"><span class="dstat-lbl">Por Cobrar</span><span class="dstat-val" style="color:${rev-cob>0?'var(--ichor)':'var(--green)'}">${mxn(rev-cob)}</span></div>
          <div class="dstat" style="border-bottom:none"><span class="dstat-lbl">Tasa de Cobro</span><span class="dstat-val">${rate}%</span></div>
          <div style="margin-top:14px;"><div style="font-family:'Cinzel',serif;font-size:8px;letter-spacing:2px;color:rgba(155,111,212,.45);margin-bottom:6px;">INGRESOS MENSUALES</div>
          <div class="mini-ch">${bars}</div><div class="mlabels">${lbls}</div></div>
        </div>
        ${CURRENT_USER?.rol!=='lector'?`<button class="btn btn-crimson" style="width:100%;" onclick="openSaleModalForProd('${p.id}')"><i class="fa-solid fa-cart-shopping"></i> Registrar Venta</button>`:''}
      </div>
      <div>
        <div class="sec-h"><div><div class="sec-title">${p.emoji} Historial</div><div class="sec-sub">${p.nombre}</div></div></div>
        <div class="divider"></div>
        <div class="tbl-wrap"><table>
          <thead><tr><th>Folio</th><th>Cliente</th><th>Detalle</th><th>Total</th><th>Cobrado</th><th>Estado</th><th>Fecha</th></tr></thead>
          <tbody>${rows||emptyRow(7,'💀','Sin ventas para esta reliquia')}</tbody>
        </table></div>
      </div>`;
  } catch(e){ toast(e.message,'err'); }
}

// ═══════════════════════════════════════════════════════
//  VENTAS
// ═══════════════════════════════════════════════════════
async function renderVentas() {
  refreshProdSel('vProd');
  const params=new URLSearchParams();
  const q=document.getElementById('vQ').value; if(q) params.set('q',q);
  const pr=document.getElementById('vProd').value; if(pr) params.set('producto',pr);
  const est=document.getElementById('vEst').value; if(est) params.set('estado',est);
  const mes=document.getElementById('vMes').value; if(mes) params.set('mes',mes);
  document.getElementById('ventasTbl').innerHTML=`<tr><td colspan="12" class="loading-row">Invocando registros…</td></tr>`;
  try {
    const data=await apiGet(`/ventas?${params}`);
    const tot=data.reduce((s,x)=>s+x.total,0), cob=data.reduce((s,x)=>s+x.cobrado,0);
    document.getElementById('ventasStats').innerHTML=
      scard('Ventas',data.length,'violet',`${data.reduce((s,x)=>s+x.cantidad,0)} piezas`)+
      scard('Facturado',mxn(tot),'gold','suma filtrada')+
      scard('Cobrado',mxn(cob),'violet',`tasa ${tot>0?Math.round(cob/tot*100):0}%`)+
      scard('Pendientes',data.filter(x=>x.estado_pago==='Pendiente').length,'crimson','sin cobrar');
    document.getElementById('nbV').textContent=data.length;
    const pages=Math.max(1,Math.ceil(data.length/PG));
    if(vPage>pages) vPage=pages;
    const sl=data.slice((vPage-1)*PG,vPage*PG);
    const canWrite=CURRENT_USER?.rol!=='lector';
    document.getElementById('ventasTbl').innerHTML=sl.length?sl.map(s=>`<tr>
      <td><div class="tmono">${s.id}</div></td>
      <td><div class="tpname">${s.producto_emoji||'💀'} ${s.producto_nombre}</div><div class="tpsub">${s.producto_id}</div></td>
      <td>${s.cliente}</td>
      <td style="text-align:center;font-family:'Cinzel',serif;font-weight:700">${s.cantidad}</td>
      <td>${mxn(s.precio_unit)}</td>
      <td><span class="tamount">${mxn(s.total)}</span></td>
      <td class="tmono">${s.fecha_venta}</td>
      <td>${sbadge(s.estado_pago)}${s.es_plan?` <span class="sbadge sb-vendedor" title="Venta a pagos"><i class="fa-solid fa-credit-card"></i> Plan</span>`:''}</td>
      <td>
        <span class="tamount ${amtCls(s.estado_pago)}">${mxn(s.cobrado)}</span>
        ${planProgress(s)}
      </td>
      <td class="tmono" style="font-size:11px">${s.canal||'—'}</td>
      <td style="font-size:11px">${s.vendedor_nombre||'—'}</td>
      <td><div class="act-btns">
        ${canWrite&&s.estado_pago!=='Cancelado'?`<button class="iBtn" onclick="openPlan('${s.id}')" title="Abonos / plan de pagos"><i class="fa-solid fa-coins"></i></button>`:''}
        ${canWrite?`<button class="iBtn" onclick="editSale('${s.id}')" title="Editar"><i class="fa-solid fa-pen"></i></button>`:''}
        ${CURRENT_USER?.rol==='admin'?`<button class="iBtn del" onclick="confirmDelete('venta','${s.id}','${s.cliente}')" title="Eliminar"><i class="fa-solid fa-xmark"></i></button>`:''}
      </div></td>
    </tr>`).join(''):emptyRow(12,'<i class="fa-solid fa-cart-shopping"></i>','Ninguna venta con esos filtros');
    renderPag('vPaging',vPage,data.length,n=>{vPage=n;renderVentas();});
  } catch(e){ toast(e.message,'err'); }
}

// ═══════════════════════════════════════════════════════
//  COBROS
// ═══════════════════════════════════════════════════════
async function renderCobros() {
  refreshProdSel('cProd');
  const params=new URLSearchParams();
  const q=document.getElementById('cQ').value; if(q) params.set('q',q);
  const pr=document.getElementById('cProd').value; if(pr) params.set('producto',pr);
  const est=document.getElementById('cEst').value; if(est) params.set('estado',est);
  document.getElementById('cobrosTbl').innerHTML=`<tr><td colspan="12" class="loading-row">Invocando cobros…</td></tr>`;
  try {
    const data=await apiGet(`/cobros?${params}`);
    document.getElementById('cobrosStats').innerHTML=
      scard('Cobros',data.length,'violet','registros')+
      scard('Total Cobrado',mxn(data.reduce((s,x)=>s+x.monto,0)),'violet','suma')+
      scard('Pendiente',mxn(data.reduce((s,x)=>s+Math.max(0,x.pendiente),0)),'gold','por cobrar')+
      scard('Vencidos',data.filter(x=>x.estado==='Vencido').length,'crimson','<i class="fa-solid fa-triangle-exclamation"></i> urgente');
    document.getElementById('nbC').textContent=data.length;
    const pages=Math.max(1,Math.ceil(data.length/PG)); if(cPage>pages) cPage=pages;
    const sl=data.slice((cPage-1)*PG,cPage*PG);
    document.getElementById('cobrosTbl').innerHTML=sl.length?sl.map(c=>`<tr>
      <td><div class="tmono">${c.id}</div><div class="tpsub">${c.referencia||''}</div></td>
      <td><div class="tmono" style="font-size:11px;color:var(--silver)">${c.venta_id}</div></td>
      <td><div class="tpname" style="font-size:11px">${c.emoji||''} ${c.producto_nombre}</div></td>
      <td>${c.cliente}</td>
      <td>${mxn(c.venta_total)}</td>
      <td><span class="tamount paid">${mxn(c.monto)}</span></td>
      <td><span class="tamount ${c.pendiente>0?'over':'paid'}">${mxn(Math.max(0,c.pendiente))}</span></td>
      <td class="tmono">${c.fecha_cobro}</td>
      <td style="font-size:11px">${c.metodo}</td>
      <td>${sbadge(c.estado)}</td>
      <td style="font-size:11px">${c.registrado_nombre||'—'}</td>
      <td><div class="act-btns">
        ${CURRENT_USER?.rol==='admin'?`<button class="iBtn del" onclick="confirmDelete('cobro','${c.id}','cobro ${c.id}')" title="Eliminar"><i class="fa-solid fa-xmark"></i></button>`:''}
      </div></td>
    </tr>`).join(''):emptyRow(12,'<i class="fa-solid fa-hand-holding-dollar"></i>','Ningún cobro con esos filtros');
    renderPag('cPaging',cPage,data.length,n=>{cPage=n;renderCobros();});
  } catch(e){ toast(e.message,'err'); }
}

// ═══════════════════════════════════════════════════════
//  PRODUCTOS TABLE
// ═══════════════════════════════════════════════════════
async function renderProdTbl() {
  document.getElementById('prodTbl').innerHTML=`<tr><td colspan="9" class="loading-row">Cargando grimorio…</td></tr>`;
  try {
    const data=await apiGet('/productos'); allProducts=data;
    document.getElementById('nbP').textContent=data.length;
    const canWrite=CURRENT_USER?.rol!=='lector';
    document.getElementById('prodTbl').innerHTML=data.length?data.map(p=>`<tr>
      <td><div class="tpname">${p.emoji} ${p.nombre}</div><div class="tpsub">${p.id}·${p.sku||''}</div></td>
      <td><span class="sbadge sb-pend" style="font-size:8px">${p.categoria}</span></td>
      <td style="font-family:'Cinzel',serif;font-weight:700;color:var(--candle)">${mxn(p.precio)}</td>
      <td style="font-family:'Cinzel',serif">${p.stock??0}</td>
      <td style="font-family:'Cinzel',serif">${p.total_ventas||0}</td>
      <td>${mxn(p.facturado)}</td>
      <td><span class="tamount paid">${mxn(p.cobrado)}</span></td>
      <td><span class="tamount ${(p.pendiente||0)>0?'pend':'paid'}">${mxn(p.pendiente)}</span></td>
      <td><div class="act-btns">
        ${canWrite?`<button class="iBtn" onclick="editProd('${p.id}')"><i class="fa-solid fa-pen"></i></button>`:''}
        ${CURRENT_USER?.rol==='admin'?`<button class="iBtn del" onclick="confirmDelete('producto','${p.id}','${p.nombre}')"><i class="fa-solid fa-xmark"></i></button>`:''}
      </div></td>
    </tr>`).join(''):emptyRow(9,'<i class="fa-solid fa-book-skull"></i>','El grimorio está vacío');
  } catch(e){ toast(e.message,'err'); }
}

// ═══════════════════════════════════════════════════════
//  REPORTE
// ═══════════════════════════════════════════════════════
async function renderReport() {
  try {
    const d=await apiGet('/dashboard'); const k=d.kpis;
    const rate=k.facturado>0?Math.round(k.cobrado/k.facturado*100):0;
    document.getElementById('repStats').innerHTML=
      scard('Total Facturado',mxn(k.facturado),'gold',`${k.total_ventas} ventas`)+
      scard('Tasa de Cobro',rate+'%','violet','del total')+
      scard('Por Cobrar',mxn(k.pendiente),'gold','pendiente')+
      scard('Productos',d.por_producto.length,'bone',`${k.total_piezas} piezas`);
    document.getElementById('repCards').innerHTML=d.por_producto.map(p=>{
      const r=p.facturado>0?Math.round(p.cobrado/p.facturado*100):0;
      return `<div class="rep-card">
        <div class="rep-prod">${p.emoji} ${p.nombre}</div><div class="rep-id">${p.id}</div>
        <div class="rep-bar"><div class="rep-fill" style="width:${r}%"></div></div>
        <div class="rep-row"><span>Ventas</span><span>${p.ventas}(${p.piezas}pzs)</span></div>
        <div class="rep-row"><span>Facturado</span><span>${mxn(p.facturado)}</span></div>
        <div class="rep-row"><span>Cobrado</span><span style="color:var(--green)">${mxn(p.cobrado)}</span></div>
        <div class="rep-row"><span>Pendiente</span><span style="color:${p.pendiente>0?'var(--ichor)':'var(--green)'}">${mxn(p.pendiente)}</span></div>
        <div class="rep-row"><span>Tasa</span><span style="font-size:14px;font-family:'Cinzel',serif">${r}%</span></div>
      </div>`;
    }).join('');
    document.getElementById('repMes').innerHTML=(d.mensual||[]).map(m=>{
      const r=m.facturado>0?Math.round(m.cobrado/m.facturado*100):0;
      return `<tr>
        <td style="font-family:'Cinzel',serif;font-weight:700">${MESES[+m.mes]||m.mes} 2025</td>
        <td style="font-family:'Cinzel',serif">${m.ventas}</td>
        <td>${mxn(m.facturado)}</td>
        <td><span class="tamount paid">${mxn(m.cobrado)}</span></td>
        <td><span class="tamount pend">${mxn(m.pendiente)}</span></td>
        <td><div style="display:flex;align-items:center;gap:8px;">
          <div style="width:80px;height:4px;background:rgba(107,63,160,.13);border-radius:2px;overflow:hidden;">
            <div style="width:${r}%;height:100%;background:linear-gradient(90deg,var(--blood),var(--amethyst));border-radius:2px;"></div>
          </div>
          <span style="font-family:'Cinzel',serif;font-size:11px;font-weight:700">${r}%</span>
        </div></td>
      </tr>`;
    }).join('');
    document.getElementById('repCanal').innerHTML=(d.por_canal||[]).map(c=>
      `<tr><td style="font-family:'Cinzel',serif;font-weight:600">${c.canal}</td><td>${c.ventas}</td><td>${mxn(c.facturado)}</td><td><span class="tamount paid">${mxn(c.cobrado)}</span></td></tr>`
    ).join('');
  } catch(e){ toast(e.message,'err'); }
}

// ═══════════════════════════════════════════════════════
//  USUARIOS (solo admin)
// ═══════════════════════════════════════════════════════
async function renderUsers() {
  document.getElementById('userTbl').innerHTML=`<tr><td colspan="8" class="loading-row">Cargando usuarios…</td></tr>`;
  try {
    const data=await apiGet('/usuarios');
    document.getElementById('userTbl').innerHTML=data.map(u=>`<tr>
      <td class="tmono">${u.id}</td>
      <td><div class="tpname">${u.nombre}</div></td>
      <td class="tmono" style="font-size:11px">${u.email}</td>
      <td>${rolbadge(u.rol)}</td>
      <td><span class="sbadge ${u.activo?'sb-paid':'sb-canc'}">${u.activo?'Activo':'Inactivo'}</span></td>
      <td class="tmono" style="font-size:11px">${u.creado_en?.slice(0,10)||'—'}</td>
      <td class="tmono" style="font-size:11px">${u.ultimo_acceso?.slice(0,16)||'Nunca'}</td>
      <td><div class="act-btns">
        <button class="iBtn" onclick="editUser(${u.id})" title="Editar"><i class="fa-solid fa-pen"></i></button>
        ${u.id!==CURRENT_USER?.id?`<button class="iBtn del" onclick="confirmDelete('usuario',${u.id},'${u.nombre}')" title="Eliminar"><i class="fa-solid fa-xmark"></i></button>`:''}
      </div></td>
    </tr>`).join('');
  } catch(e){ toast(e.message,'err'); }
}

// ── Modal usuarios ────────────────────────────────────
let userEditId=null;
function openUserModal(){
  userEditId=null;
  document.getElementById('umTitle').innerHTML='<i class="fa-solid fa-user-plus"></i> Nuevo Usuario';
  document.getElementById('ueId').value='';
  document.getElementById('uNom').value='';
  document.getElementById('uEmail').value='';
  document.getElementById('uRol').value='vendedor';
  document.getElementById('uPass').value='';
  document.getElementById('uActivo').value='1';
  document.getElementById('uPassLbl').textContent='(requerida)';
  document.getElementById('userModal').classList.add('open');
}
async function editUser(id){
  try {
    const users=await apiGet('/usuarios');
    const u=users.find(x=>x.id===id);
    userEditId=id;
    document.getElementById('umTitle').innerHTML='<i class="fa-solid fa-pen"></i> Editar Usuario';
    document.getElementById('ueId').value=u.id;
    document.getElementById('uNom').value=u.nombre;
    document.getElementById('uEmail').value=u.email;
    document.getElementById('uRol').value=u.rol;
    document.getElementById('uPass').value='';
    document.getElementById('uActivo').value=u.activo?'1':'0';
    document.getElementById('uPassLbl').textContent='(dejar vacío = no cambiar)';
    document.getElementById('userModal').classList.add('open');
  } catch(e){ toast(e.message,'err'); }
}
async function saveUser(){
  const btn=document.getElementById('umSave'); btn.disabled=true; btn.innerHTML='<span class="spinner"></span>';
  try {
    const body={
      nombre:  document.getElementById('uNom').value.trim(),
      email:   document.getElementById('uEmail').value.trim(),
      rol:     document.getElementById('uRol').value,
      activo:  +document.getElementById('uActivo').value,
    };
    const pass=document.getElementById('uPass').value;
    if(pass) body.password=pass;
    if(!body.nombre||!body.email) throw new Error('Nombre y email son requeridos');
    if(userEditId) await apiPut(`/usuarios/${userEditId}`,body);
    else { if(!pass) throw new Error('La contraseña es requerida para nuevos usuarios'); await apiPost('/usuarios',body); }
    closeMod('userModal');
    toast(userEditId?'Usuario actualizado en el covén':'Nuevo miembro invocado al covén');
    renderUsers();
  } catch(e){ toast(e.message,'err'); }
  finally { btn.disabled=false; btn.innerHTML='<i class="fa-solid fa-floppy-disk"></i> Guardar'; }
}

// ═══════════════════════════════════════════════════════
//  PERFIL
// ═══════════════════════════════════════════════════════
async function renderPerfil(){
  try {
    const u=await apiGet('/auth/me');
    document.getElementById('pNombre').textContent=u.nombre;
    document.getElementById('pEmail').textContent=u.email;
    document.getElementById('pRol').textContent=u.rol;
    document.getElementById('pCreado').textContent=u.creado_en?.slice(0,10)||'—';
    document.getElementById('pAcceso').textContent=u.ultimo_acceso?.slice(0,16)||'—';
    document.getElementById('ppActual').value='';
    document.getElementById('ppNueva').value='';
    document.getElementById('ppConfirm').value='';
  } catch(e){}
}
async function changePassword(){
  const actual=document.getElementById('ppActual').value;
  const nueva=document.getElementById('ppNueva').value;
  const confirm=document.getElementById('ppConfirm').value;
  if(!actual||!nueva) { toast('Completa todos los campos','err'); return; }
  if(nueva!==confirm) { toast('Las contraseñas nuevas no coinciden','err'); return; }
  try {
    await apiPut('/auth/password',{actual,nueva});
    toast('Contraseña actualizada. Otras sesiones cerradas.');
    document.getElementById('ppActual').value='';
    document.getElementById('ppNueva').value='';
    document.getElementById('ppConfirm').value='';
  } catch(e){ toast(e.message,'err'); }
}

// ═══════════════════════════════════════════════════════
//  MODAL VENTA
// ═══════════════════════════════════════════════════════
let sEditId=null;
async function openSaleModal(){
  sEditId=null;
  document.getElementById('smTitle').innerHTML='<i class="fa-solid fa-plus"></i> Nueva Venta';
  document.getElementById('smSub').textContent='Conjura una nueva venta';
  await refreshProdSel2();
  ['sClnt','sContact','sNotas'].forEach(id=>document.getElementById(id).value='');
  document.getElementById('seId').value='';
  document.getElementById('sQty').value='1';
  document.getElementById('sPrice').value='';
  document.getElementById('sTotal').value='';
  document.getElementById('sDate').value=todayStr();
  document.getElementById('sDue').value=addDaysStr(todayStr(),30);
  document.getElementById('sPaySt').value='Pendiente';
  document.getElementById('sPaid').value='0';
  document.getElementById('sCanal').value='';
  document.getElementById('sPlan').checked=false;
  document.getElementById('sNumPagos').value='3';
  onPlanCh();
  onProdCh();
  document.getElementById('saleModal').classList.add('open');
}
function onPlanCh(){
  const on=document.getElementById('sPlan').checked;
  document.getElementById('sNumPagosWrap').style.display=on?'':'none';
  // Una venta a pagos arranca pendiente salvo que ya esté liquidada
  if(on && document.getElementById('sPaySt').value==='Pagado'){
    document.getElementById('sPaySt').value='Pendiente';
  }
}
function openSaleModalForProd(pid){ openSaleModal().then(()=>{ document.getElementById('sProd').value=pid; onProdCh(); }); }
async function editSale(id){
  sEditId=id; await refreshProdSel2();
  try {
    const v=await apiGet(`/ventas/${id}`);
    document.getElementById('smTitle').innerHTML='<i class="fa-solid fa-pen"></i> Editar Venta';
    document.getElementById('smSub').textContent='Folio: '+id;
    document.getElementById('seId').value=v.id;
    document.getElementById('sProd').value=v.producto_id;
    document.getElementById('sClnt').value=v.cliente;
    document.getElementById('sContact').value=v.contacto||'';
    document.getElementById('sQty').value=v.cantidad;
    document.getElementById('sPrice').value=v.precio_unit;
    document.getElementById('sTotal').value=v.total;
    document.getElementById('sDate').value=v.fecha_venta;
    document.getElementById('sDue').value=v.fecha_vence||'';
    document.getElementById('sPaySt').value=v.estado_pago;
    document.getElementById('sPaid').value=v.cobrado;
    document.getElementById('sCanal').value=v.canal||'';
    document.getElementById('sNotas').value=v.notas||'';
    document.getElementById('sPlan').checked=!!v.es_plan;
    document.getElementById('sNumPagos').value=v.num_pagos||3;
    onPlanCh();
    document.getElementById('saleModal').classList.add('open');
  } catch(e){ toast(e.message,'err'); }
}
function onProdCh(){ const p=allProducts.find(x=>x.id===document.getElementById('sProd').value); if(p){document.getElementById('sPrice').value=p.precio;calcTot();} }
function calcTot(){ const q=parseFloat(document.getElementById('sQty').value)||0; const pr=parseFloat(document.getElementById('sPrice').value)||0; document.getElementById('sTotal').value=(q*pr).toFixed(2); }
function onPayStCh(){ const st=document.getElementById('sPaySt').value; if(st==='Pagado') document.getElementById('sPaid').value=document.getElementById('sTotal').value; else if(st==='Pendiente'||st==='Cancelado') document.getElementById('sPaid').value='0'; }
async function saveSale(){
  const btn=document.getElementById('smSave'); btn.disabled=true; btn.innerHTML='<span class="spinner"></span>';
  try {
    const body={
      producto_id:document.getElementById('sProd').value,
      cliente:document.getElementById('sClnt').value.trim(),
      contacto:document.getElementById('sContact').value.trim(),
      cantidad:parseInt(document.getElementById('sQty').value)||1,
      precio_unit:parseFloat(document.getElementById('sPrice').value)||0,
      fecha_venta:document.getElementById('sDate').value,
      fecha_vence:document.getElementById('sDue').value,
      estado_pago:document.getElementById('sPaySt').value,
      cobrado:parseFloat(document.getElementById('sPaid').value)||0,
      canal:document.getElementById('sCanal').value,
      notas:document.getElementById('sNotas').value.trim(),
      es_plan:document.getElementById('sPlan').checked?1:0,
      num_pagos:document.getElementById('sPlan').checked?(parseInt(document.getElementById('sNumPagos').value)||0):0
    };
    if(!body.producto_id||!body.cliente||!body.precio_unit||!body.fecha_venta) throw new Error('Completa los campos del ritual');
    if(sEditId) await apiPut(`/ventas/${sEditId}`,body);
    else await apiPost('/ventas',body);
    closeMod('saleModal');
    toast(sEditId?'Venta actualizada':'Venta conjurada exitosamente');
    refreshBadges();
    if(curView==='ventas') renderVentas();
    if(curView==='overview') renderOverview();
  } catch(e){ toast(e.message,'err'); }
  finally { btn.disabled=false; btn.innerHTML='<i class="fa-solid fa-floppy-disk"></i> Guardar Venta'; }
}

// ═══════════════════════════════════════════════════════
//  MODAL COBRO
// ═══════════════════════════════════════════════════════
async function openCobroModal(){
  try {
    const ventas=await apiGet('/ventas?estado=Pendiente');
    const sel=document.getElementById('cvVenta');
    sel.innerHTML=ventas.length
      ?ventas.map(v=>`<option value="${v.id}">${v.id} — ${v.cliente} — ${mxn(v.total-v.cobrado)} pend.</option>`).join('')
      :'<option value="">Sin ventas pendientes</option>';
    document.getElementById('cvFecha').value=todayStr();
    document.getElementById('cvEstado').value='Pagado';
    document.getElementById('cvRef').value='';
    onCobVentaCh();
    document.getElementById('cobroModal').classList.add('open');
  } catch(e){ toast(e.message,'err'); }
}
async function onCobVentaCh(){
  const id=document.getElementById('cvVenta').value; if(!id) return;
  try { const v=await apiGet(`/ventas/${id}`); document.getElementById('cvMonto').value=(v.total-v.cobrado).toFixed(2); } catch(e){}
}
async function savePayment(){
  const btn=document.getElementById('cmSave'); btn.disabled=true; btn.innerHTML='<span class="spinner"></span>';
  try {
    const body={ venta_id:document.getElementById('cvVenta').value, monto:parseFloat(document.getElementById('cvMonto').value)||0, fecha_cobro:document.getElementById('cvFecha').value, metodo:document.getElementById('cvMetodo').value, estado:document.getElementById('cvEstado').value, referencia:document.getElementById('cvRef').value.trim() };
    if(!body.venta_id||!body.monto||!body.fecha_cobro) throw new Error('Completa los datos del cobro');
    await apiPost('/cobros',body);
    closeMod('cobroModal');
    toast('Cobro registrado en las criptas');
    refreshBadges();
    if(curView==='cobros') renderCobros();
    if(curView==='ventas') renderVentas();
    if(curView==='overview') renderOverview();
  } catch(e){ toast(e.message,'err'); }
  finally { btn.disabled=false; btn.innerHTML='<i class="fa-solid fa-floppy-disk"></i> Registrar Cobro'; }
}

// ═══════════════════════════════════════════════════════
//  PLAN DE PAGOS / ABONOS
// ═══════════════════════════════════════════════════════
// Mini barra de avance para la tabla de ventas (solo ventas a pagos)
function planProgress(s){
  if(!s.es_plan) return '';
  const r = s.total>0 ? Math.min(100,Math.round(s.cobrado/s.total*100)) : 0;
  return `<div class="prog-wrap" style="margin-top:5px;max-width:130px;height:5px;">
    <div class="prog-fill" style="width:${r}%"></div></div>`;
}

let planVentaId=null;
async function openPlan(id){
  planVentaId=id;
  document.getElementById('planBody').innerHTML='<div class="loading-row" style="padding:30px">Cargando…</div>';
  document.getElementById('planModal').classList.add('open');
  await renderPlan();
}
async function renderPlan(){
  try{
    const v=await apiGet(`/ventas/${planVentaId}`);
    const cobros=(v.cobros||[]).filter(c=>+c.monto>0);
    const saldo=Math.max(0,+(v.total-v.cobrado).toFixed(2));
    const r=v.total>0?Math.min(100,Math.round(v.cobrado/v.total*100)):0;
    const liquidado=saldo<=0.005;
    const canWrite=CURRENT_USER?.rol!=='lector';
    document.getElementById('planSub').textContent=`${v.id} · ${v.producto_nombre||''} · ${v.cliente}`;
    const filas=cobros.length?cobros.slice().reverse().map((c,i)=>`<tr>
        <td class="tmono">#${i+1}</td>
        <td class="tmono">${c.fecha_cobro}</td>
        <td><span class="tamount paid">${mxn(c.monto)}</span></td>
        <td style="font-size:12px">${c.metodo||'—'}</td>
        <td class="tmono" style="font-size:11px">${c.referencia||'—'}</td>
        <td>${CURRENT_USER?.rol==='admin'?`<button class="iBtn del" onclick="delAbono('${c.id}')" title="Eliminar abono"><i class="fa-solid fa-xmark"></i></button>`:''}</td>
      </tr>`).join(''):emptyRow(6,'<i class="fa-solid fa-coins"></i>','Aún sin abonos registrados');
    document.getElementById('planBody').innerHTML=`
      <div class="detail-card" style="box-shadow:none;margin-bottom:16px;">
        <div class="dstat"><span class="dstat-lbl">Total de la venta</span><span class="dstat-val">${mxn(v.total)}</span></div>
        <div class="dstat"><span class="dstat-lbl">Abonado</span><span class="dstat-val" style="color:var(--success-d)">${mxn(v.cobrado)}</span></div>
        <div class="dstat"><span class="dstat-lbl">Saldo pendiente</span><span class="dstat-val" style="color:${saldo>0?'var(--danger)':'var(--success-d)'}">${mxn(saldo)}</span></div>
        ${v.num_pagos?`<div class="dstat"><span class="dstat-lbl">Abonos registrados</span><span class="dstat-val">${cobros.length} de ${v.num_pagos}</span></div>`:`<div class="dstat"><span class="dstat-lbl">Abonos registrados</span><span class="dstat-val">${cobros.length}</span></div>`}
        <div style="margin-top:14px;display:flex;align-items:center;gap:10px;">
          <div class="prog-wrap" style="flex:1;height:9px;"><div class="prog-fill" style="width:${r}%"></div></div>
          <span class="prog-txt">${r}%</span>
        </div>
      </div>
      ${canWrite&&!liquidado?`
        <div class="sec-title" style="font-size:.95rem;margin-bottom:10px;">Registrar abono</div>
        <div class="form-grid">
          <div class="fg"><label>Monto ($MXN)</label><input class="fi2" id="abMonto" type="number" step="0.01" max="${saldo}" value="${saldo.toFixed(2)}"></div>
          <div class="fg"><label>Fecha</label><input class="fi2" id="abFecha" type="date" value="${todayStr()}"></div>
          <div class="fg"><label>Método</label>
            <select class="fi2" id="abMetodo">
              <option>Transferencia SPEI</option><option>Efectivo</option><option>Tarjeta Débito</option>
              <option>Tarjeta Crédito</option><option>Mercado Pago</option><option>CoDi</option><option>PayPal</option>
            </select>
          </div>
          <div class="fg"><label>Referencia</label><input class="fi2" id="abRef" placeholder="opcional"></div>
          <div class="fg full"><button class="btn btn-violet" id="abSave" onclick="registerAbono()" style="width:100%;justify-content:center;"><i class="fa-solid fa-plus"></i> Agregar abono</button></div>
        </div>`
      :liquidado?`<div class="sbadge sb-paid" style="font-size:.82rem;padding:7px 14px;"><i class="fa-solid fa-check"></i> Liquidado por completo</div>`:''}
      <div class="sec-title" style="font-size:.95rem;margin:18px 0 10px;">Historial de abonos</div>
      <div class="tbl-wrap" style="box-shadow:none;">
        <table style="min-width:0">
          <thead><tr><th>#</th><th>Fecha</th><th>Monto</th><th>Método</th><th>Ref.</th><th></th></tr></thead>
          <tbody>${filas}</tbody>
        </table>
      </div>`;
  }catch(e){ toast(e.message,'err'); }
}
async function registerAbono(){
  const btn=document.getElementById('abSave'); if(btn){ btn.disabled=true; btn.innerHTML='<span class="spinner"></span>'; }
  try{
    const monto=parseFloat(document.getElementById('abMonto').value)||0;
    if(monto<=0) throw new Error('El monto debe ser mayor a 0');
    const v=await apiGet(`/ventas/${planVentaId}`);
    const saldoRest=+(v.total-v.cobrado-monto).toFixed(2);
    const estado=saldoRest<=0.005?'Pagado':'Pendiente';   // liquida la venta si se cubre el total
    await apiPost('/cobros',{
      venta_id:planVentaId, monto,
      fecha_cobro:document.getElementById('abFecha').value||todayStr(),
      metodo:document.getElementById('abMetodo').value,
      estado,
      referencia:document.getElementById('abRef').value.trim()
    });
    toast('Abono registrado');
    await renderPlan();
    refreshBadges();
    if(curView==='ventas')   renderVentas();
    if(curView==='cobros')   renderCobros();
    if(curView==='overview') renderOverview();
  }catch(e){
    toast(e.message,'err');
    if(btn){ btn.disabled=false; btn.innerHTML='<i class="fa-solid fa-plus"></i> Agregar abono'; }
  }
}
async function delAbono(id){
  try{
    await apiDelete(`/cobros/${id}`);
    toast('Abono eliminado');
    await renderPlan();
    refreshBadges();
    if(curView==='ventas')   renderVentas();
    if(curView==='cobros')   renderCobros();
    if(curView==='overview') renderOverview();
  }catch(e){ toast(e.message,'err'); }
}

// ═══════════════════════════════════════════════════════
//  MODAL PRODUCTO
// ═══════════════════════════════════════════════════════
let pEditId=null;
function openProdModal(){ pEditId=null; document.getElementById('pmTitle').innerHTML='<i class="fa-solid fa-book-skull"></i> Nuevo Producto'; document.getElementById('peId').value=''; ['pNom','pSku','pDesc'].forEach(id=>document.getElementById(id).value=''); document.getElementById('pPrecio').value=''; document.getElementById('pCat').value='Accesorios'; document.getElementById('pEmoji').value='💀'; document.getElementById('pStock').value='0'; document.getElementById('prodModal').classList.add('open'); }
async function editProd(id){
  try {
    const p=await apiGet(`/productos/${id}`); pEditId=id;
    document.getElementById('pmTitle').innerHTML='<i class="fa-solid fa-pen"></i> Editar Producto';
    document.getElementById('peId').value=p.id;
    document.getElementById('pNom').value=p.nombre;
    document.getElementById('pPrecio').value=p.precio;
    document.getElementById('pCat').value=p.categoria;
    document.getElementById('pEmoji').value=p.emoji;
    document.getElementById('pSku').value=p.sku||'';
    document.getElementById('pStock').value=p.stock??0;
    document.getElementById('pDesc').value=p.descripcion||'';
    document.getElementById('prodModal').classList.add('open');
  } catch(e){ toast(e.message,'err'); }
}
async function saveProd(){
  const btn=document.getElementById('pmSave'); btn.disabled=true; btn.innerHTML='<span class="spinner"></span>';
  try {
    const body={nombre:document.getElementById('pNom').value.trim(),precio:parseFloat(document.getElementById('pPrecio').value)||0,categoria:document.getElementById('pCat').value,emoji:document.getElementById('pEmoji').value.trim()||'💀',sku:document.getElementById('pSku').value.trim(),stock:parseInt(document.getElementById('pStock').value)||0,descripcion:document.getElementById('pDesc').value.trim()};
    if(!body.nombre||body.precio<=0) throw new Error('Nombre y precio son sagrados');
    if(pEditId) await apiPut(`/productos/${pEditId}`,body);
    else await apiPost('/productos',body);
    closeMod('prodModal');
    toast(pEditId?'Producto actualizado':'Producto creado');
    allProducts=await apiGet('/productos');
    refreshBadges();
    if(curView==='productos') renderProdTbl();
    if(curView==='overview') renderOverview();
  } catch(e){ toast(e.message,'err'); }
  finally { btn.disabled=false; btn.innerHTML='<i class="fa-solid fa-floppy-disk"></i> Guardar'; }
}

// ═══════════════════════════════════════════════════════
//  DELETE CONFIRM
// ═══════════════════════════════════════════════════════
function confirmDelete(type,id,name){
  const titles={venta:'¿Eliminar esta venta?',cobro:'¿Eliminar este cobro?',producto:'¿Eliminar este producto?',usuario:'¿Eliminar este usuario?'};
  document.getElementById('confirmTitle').textContent=titles[type]||'¿Confirmar?';
  document.getElementById('confirmMsg').textContent=`"${name}" será eliminado del grimorio.`;
  document.getElementById('confirmYes').onclick=async()=>{
    closeMod('confirmModal');
    try {
      if(type==='venta')    await apiDelete(`/ventas/${id}`);
      if(type==='cobro')    await apiDelete(`/cobros/${id}`);
      if(type==='producto') await apiDelete(`/productos/${id}`);
      if(type==='usuario')  await apiDelete(`/usuarios/${id}`);
      toast('Eliminado del grimorio','err');
      refreshBadges(); allProducts=await apiGet('/productos');
      if(curView==='ventas') renderVentas();
      if(curView==='cobros') renderCobros();
      if(curView==='productos') renderProdTbl();
      if(curView==='overview') renderOverview();
      if(curView==='usuarios') renderUsers();
    } catch(e){ toast(e.message,'err'); }
  };
  document.getElementById('confirmModal').classList.add('open');
}

// ═══════════════════════════════════════════════════════
//  UTILS
// ═══════════════════════════════════════════════════════
function closeMod(id){ document.getElementById(id).classList.remove('open'); }
function todayStr(){ return new Date().toISOString().slice(0,10); }
function addDaysStr(base,n){ const d=new Date(base);d.setDate(d.getDate()+n);return d.toISOString().slice(0,10); }
async function refreshProdSel2(){
  if(!allProducts.length) allProducts=await apiGet('/productos').catch(()=>[]);
  document.getElementById('sProd').innerHTML=allProducts.map(p=>`<option value="${p.id}">${p.emoji} ${p.nombre} — ${mxn(p.precio)}</option>`).join('');
}
function refreshProdSel(selId){
  const el=document.getElementById(selId); if(!el) return;
  const cur=el.value;
  el.innerHTML='<option value="">Todos los productos</option>'+allProducts.map(p=>`<option value="${p.id}">${p.emoji} ${p.nombre}</option>`).join('');
  el.value=cur;
}
function exportCSV(){ window.location.href='/api/export/csv'; toast('Pergamino CSV invocado…'); }
function toast(msg,type='ok'){
  const a=document.getElementById('toasts');
  const el=document.createElement('div'); el.className=`toast ${type}`; el.textContent=msg;
  a.appendChild(el); setTimeout(()=>el.remove(),3500);
}

// ── Event wiring ──────────────────────────────────────
['saleModal','cobroModal','planModal','prodModal','userModal','confirmModal'].forEach(id=>{
  document.getElementById(id).addEventListener('click',e=>{ if(e.target===document.getElementById(id)) closeMod(id); });
});
document.querySelectorAll('.nav-item').forEach(el=>{
  el.addEventListener('click',()=>{ if(el.dataset.view){ goto(el.dataset.view); closeSidebar(); } });
});

// ── BOOT ─────────────────────────────────────────────
(async()=>{
  if(TOKEN){
    try { await initApp(); }
    catch(e){ showLogin(); }
  } else {
    showLogin();
  }
})();
