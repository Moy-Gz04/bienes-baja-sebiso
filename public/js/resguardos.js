let PERSONAS = [];
const estado = { area: "", abiertos: new Set() };
const $ = (id) => document.getElementById(id);
const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const norm = (t) => String(t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
const iniciales = (n) => n.split(/\s+/).filter(w => /^\p{L}/u.test(w) && w.length > 2).slice(0, 2).map(w => w[0]).join("").toUpperCase() || "?";
const confirmada = (p) => p.bienes.length > 0 && p.bienes.every(b => b.ok);
const conteo = (ps) => { const c = ps.filter(p => p.bienes.length), ok = c.filter(confirmada).length; return { ok, falta: c.length - ok, bOk: c.reduce((a, p) => a + p.bienes.filter(b => b.ok).length, 0), bFalta: c.reduce((a, p) => a + p.bienes.filter(b => !b.ok).length, 0) }; };
const textoConteo = (k) => `<b class="rg-c-ok"><i class="bi bi-check-circle-fill"></i> ${k.ok} confirmados</b> · <b class="rg-c-falta"><i class="bi bi-hourglass-split"></i> ${k.falta} por confirmar</b> <small>(bienes: ${k.bOk} correctos · ${k.bFalta} por confirmar)</small>`;
// Color de cada bien: el elegido a mano (x.color) manda; si no, el automático según su origen
const COLOR_AUTO = { b: (b) => (b.nuevo ? "cafe" : b.ok ? "verde" : "gris"), c: () => "azul", t: () => "amarillo", m: () => "cafe" };
const colorDe = (tipo, x) => x.color || COLOR_AUTO[tipo](x);
const CLASE_COLOR = { verde: "ok", azul: "pc", amarillo: "tel", cafe: "mud", gris: "" };
const COLORES = [["verde", "Verde"], ["azul", "Azul"], ["amarillo", "Amarillo"], ["cafe", "Café"], ["gris", "Sin color"]];
const FILTRO_COLOR = { verde: "verde", pc: "azul", tel: "amarillo", mud: "cafe" };
const itemsDe = (p) => [...p.bienes.map(x => ["b", x]), ...(p.computadoras || []).map(x => ["c", x]), ...(p.telefonos || []).map(x => ["t", x]), ...(p.mudanza || []).map(x => ["m", x])];
const nColor = (p, c) => itemsDe(p).filter(([k, x]) => colorDe(k, x) === c).length;
const nCafe = (p) => nColor(p, "cafe");
const nPc = (p) => nColor(p, "azul");
const nTel = (p) => nColor(p, "amarillo");
const nTelLista = (p) => (p.telefonos || []).length;
const telTxt = (t) => [t.desc, t.marca, t.modelo, t.serie && "Serie " + t.serie, t.agrupado && "Agrupado " + t.agrupado, t.resguardo && "Resguardo " + t.resguardo].filter(Boolean).join(" · ");
const VISIBLES = 6;   // bienes que se ven sin abrir la tarjeta

function filtrados() {
  const q = norm($("rgBuscar").value).split(/\s+/).filter(Boolean), foto = $("rgFoto").value, tipo = $("rgTipo").value, conf = $("rgEstado").value, bien = $("rgBien").value;
  return PERSONAS.filter(p => (!bien || nColor(p, FILTRO_COLOR[bien])) && (!estado.area || p.area === estado.area) && (!conf || (conf === "ok" ? confirmada(p) : p.bienes.length > 0 && !confirmada(p))) && (!foto || (foto === "si") === !!p.foto) && (!tipo || (tipo === "v") === p.vacante) && q.every(t => p.indice.includes(t)));
}

function tarjeta(p) {
  const abierta = estado.abiertos.has(p.id), n = p.bienes.length, npc = (p.computadoras || []).length + (p.mudanza || []).length + nTelLista(p), fl = $("rgBien").value, total = fl ? nColor(p, FILTRO_COLOR[fl]) : n + npc;
  const avatar = p.foto ? `<img src="${esc(p.foto)}" alt="Foto de ${esc(p.nombre)}" loading="lazy">` : `<span class="rg-ini${p.vacante ? " vac" : ""}">${p.vacante ? '<i class="bi bi-person-dash"></i>' : esc(iniciales(p.nombre))}</span>`;
  const detalle = (b) => [b.desc, b.carac].filter(Boolean).join(" — ");
  const filtro = $("rgBien").value, pasa = (k, x) => !filtro || colorDe(k, x) === FILTRO_COLOR[filtro], cls = (k, x) => CLASE_COLOR[colorDe(k, x)];
  const chips = p.bienes.filter(b => pasa("b", b)).map(b => `<li data-inv="${esc(b.inv)}" data-k="b:${esc(b.inv)}"${cls("b", b) ? ` class="${cls("b", b)}"` : ""}${detalle(b) ? ` title="${esc(detalle(b))}"` : ""}>${b.nuevo ? '<i class="bi bi-stars"></i> ' : ""}${esc(b.inv)}${b.fotos?.length ? ` <a class="rg-chip-foto" href="${esc(b.fotos[0])}" target="_blank" rel="noopener" title="Ver foto" aria-label="Ver foto de ${esc(b.inv)}"><i class="bi bi-camera-fill"></i></a>` : ""}${b.desc ? `<small>${esc(b.desc)}</small>` : ""}</li>`).join("");
  const tels = (p.telefonos || []).filter(t => pasa("t", t)).map(t => `<li class="${cls("t", t)}" data-k="t:${esc(t.inv)}" title="${esc(telTxt(t))}"><i class="bi bi-telephone-fill"></i> ${esc(t.inv)}<small>${esc(t.desc || "Teléfono")}</small></li>`).join("");
  const pcs = (p.computadoras || []).filter(c => pasa("c", c)).map(c => `<li class="${cls("c", c)}" data-k="c:${esc(c.inv)}" title="${esc([c.desc, c.marca, c.modelo, c.serie && "Serie " + c.serie].filter(x => x && x !== "-").join(" · "))}"><i class="bi bi-pc-display"></i> ${esc(c.inv)}<small>${esc(c.desc || "COMPUTADORA")}</small></li>`).join("");
  const mud = (p.mudanza || []).filter(m => pasa("m", m)).map(m => `<li class="${cls("m", m)}" data-k="m:${esc(m.id)}" title="${esc(["Inventario · Mudanza", m.desc, m.serie && m.serie !== "S/S" && "Serie " + m.serie].filter(Boolean).join(" · "))}"><i class="bi bi-truck"></i> ${esc(m.inv)}<small>${esc(m.desc || "")}</small></li>`).join("");
  const todos = (chips + pcs + tels + mud).split("</li>").filter(Boolean).map(x => x + "</li>"), vis = abierta ? todos : todos.slice(0, VISIBLES);
  const mas = total > VISIBLES ? `<button type="button" class="rg-mas" data-id="${p.id}" aria-expanded="${abierta}"><i class="bi bi-arrows-${abierta ? "collapse" : "expand"}"></i> ${abierta ? "Ver menos" : `Ver todos (${total})`}</button>` : "";
  return `<article class="rg-card${p.vacante ? " vacante" : ""}${abierta ? " abierta" : ""}" data-persona="${p.id}">
    <div class="rg-foto">${avatar}</div>
    <div class="rg-datos"><h3>${esc(p.nombre)}</h3>
      <p class="rg-cargo">${esc(p.cargo || (p.vacante ? "Plaza vacante" : "Sin cargo registrado"))}</p>
      ${p.jefe ? `<p class="rg-jefe"><i class="bi bi-diagram-2"></i> ${esc(p.jefe)}</p>` : ""}</div>
    <div class="rg-total"><b>${n}</b><span>${n === 1 ? "bien" : "bienes"}</span>${p.computadoras?.length ? `<em class="rg-total-pc"><i class="bi bi-pc-display"></i> ${p.computadoras.length}</em>` : ""}${nTelLista(p) ? `<em class="rg-total-tel" title="Teléfonos"><i class="bi bi-telephone-fill"></i> ${nTelLista(p)}</em>` : ""}${p.mudanza?.length ? `<em class="rg-total-mud" title="Capturados en Inventario · Mudanza"><i class="bi bi-truck"></i> ${p.mudanza.length}</em>` : ""}</div>
    <ul class="rg-bienes">${vis.join("")}</ul>
    <div class="rg-pie">${mas}${p.vacante && !n ? `<button type="button" class="tv-btn rg-borrar" data-borrar="${p.id}" title="Eliminar vacante" aria-label="Eliminar ${esc(p.nombre)}"><i class="bi bi-trash3"></i></button>` : ""}<button type="button" class="tv-btn rg-admin" data-admin="${p.id}"><i class="bi bi-pencil-square"></i> ${p.vacante ? "Editar / registrar" : "Editar / mover / foto"}</button>${p.resguardo ? `<a class="tv-btn rg-pdf${p.por_actualizar ? " pendiente" : ""}" href="${esc(p.resguardo)}" target="_blank" rel="noopener"${p.por_actualizar ? ' title="PDF por actualizar: se movieron bienes o se registró a la persona después de generarlo"' : ""}><i class="bi bi-file-earmark-pdf"></i> Ver resguardo${p.por_actualizar ? '<span class="rg-pend-chip"><i class="bi bi-arrow-repeat"></i> Por actualizar</span>' : ""}</a>` : ""}${p.resguardo_pc ? `<a class="tv-btn rg-pdf rg-pdf-pc" href="${esc(p.resguardo_pc)}" target="_blank" rel="noopener"><i class="bi bi-pc-display"></i> Resguardo cómputo</a>` : ""}</div></article>`;
}

function pintar() {
  const lista = filtrados(), porArea = new Map();
  for (const p of lista) { if (!porArea.has(p.area)) porArea.set(p.area, new Map()); const s = porArea.get(p.area); if (!s.has(p.seccion)) s.set(p.seccion, []); s.get(p.seccion).push(p); }
  const bienes = lista.reduce((a, p) => a + p.bienes.length, 0);
  const kt = conteo(lista);
  $("rgResumen").innerHTML = `<div><b>${lista.length}</b>personas</div><div><b>${bienes.toLocaleString("es-MX")}</b>bienes</div><div><b>${porArea.size}</b>${porArea.size === 1 ? "área" : "áreas"}</div><div class="rg-c-ok"><b>${kt.ok}</b>confirmados</div><div class="rg-c-falta"><b>${kt.falta}</b>por confirmar</div><button type="button" class="rg-k-ok${$("rgBien").value === "verde" ? " on" : ""}" data-bien="verde" aria-pressed="${$("rgBien").value === "verde"}"><b>${lista.reduce((a, p) => a + nColor(p, "verde"), 0)}</b>verdes</button><button type="button" class="rg-k-pc${$("rgBien").value === "pc" ? " on" : ""}" data-bien="pc" aria-pressed="${$("rgBien").value === "pc"}"><b>${lista.reduce((a, p) => a + nPc(p), 0)}</b>azules</button><button type="button" class="rg-k-tel${$("rgBien").value === "tel" ? " on" : ""}" data-bien="tel" aria-pressed="${$("rgBien").value === "tel"}"><b>${lista.reduce((a, p) => a + nTel(p), 0)}</b>amarillos</button><button type="button" class="rg-k-mud${$("rgBien").value === "mud" ? " on" : ""}" data-bien="mud" aria-pressed="${$("rgBien").value === "mud"}"><b>${lista.reduce((a, p) => a + nCafe(p), 0)}</b>cafés</button>`;
  $("rgLista").innerHTML = lista.length ? [...porArea].map(([area, secs]) => {
    const total = [...secs.values()].flat();
    // Cada sección: primero su personal y al final sus vacantes; "Agregar vacante" va al cierre del área
    const bloques = [...secs].map(([sec, ps]) => [sec, [...ps.filter(p => !p.vacante), ...ps.filter(p => p.vacante)], false]).filter(([, ps]) => ps.length);
    if (bloques.length) bloques[bloques.length - 1][2] = true; else bloques.push([area, [], true]);
    return `<section class="rg-area"><header><h2>${esc(area)}</h2></header>
      ${bloques.map(([sec, ps, esVac]) => `<div class="rg-seccion">${bloques.length > 1 || sec.toUpperCase() !== area.toUpperCase() ? `<h3 class="rg-sec-t">${esc(sec)}</h3>` : ""}
        <div class="rg-grid">${ps.map(tarjeta).join("")}${esVac ? `<button type="button" class="rg-agregar" data-agregar="${esc(area)}"><i class="bi bi-plus-lg"></i><span>Agregar vacante</span></button>` : ""}</div></div>`).join("")}</section>`;
  }).join("") : `<p class="rg-vacio">No hay personas que coincidan con la búsqueda.</p>`;
}

function pintarAreas() {
  const areas = [...new Map(PERSONAS.map(p => [p.area, p.area_orden])).entries()].sort((a, b) => a[1] - b[1]).map(([a]) => a);
  const cuenta = (a) => PERSONAS.filter(p => !a || p.area === a);
  $("rgAreas").innerHTML = [["", "Todas las áreas"], ...areas.map(a => [a, a])].map(([a, t]) => {
    const c = cuenta(a);
    const falta = c.filter(p => p.bienes.length && !confirmada(p)).length;
    return `<button type="button" role="tab" class="rg-area-btn" aria-selected="${estado.area === a}" data-area="${esc(a)}">${falta ? `<i class="rg-punto" title="Faltan ${falta} por confirmar" aria-label="Faltan ${falta} por confirmar"></i>` : ""}<span>${esc(t)}</span><b>${c.length}</b><small>${c.reduce((s, p) => s + p.bienes.length, 0)} bienes</small></button>`;
  }).join("");
  const sel = cuenta(estado.area);
  $("rgAreaSel").textContent = estado.area || "Todas las áreas";
  $("rgAreaCta").textContent = "";
}

// ── Trabajo sin internet ─────────────────────────────────────────────────────────────────────────
// Cada cambio se guarda primero en IndexedDB (cola) y recién después se aplica en pantalla; la cola se envía en orden
// en cuanto hay internet y un cambio solo sale de la cola cuando el servidor lo confirmó. Si el servidor lo rechaza
// pasa a "rechazadas" (queda visible, no se borra). La lista de personas se guarda también para poder abrir sin red.
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
navigator.storage?.persist?.().catch(() => {});
const abrirBD = () => new Promise((ok, mal) => {
  const r = indexedDB.open("resguardos-offline", 1);
  r.onupgradeneeded = () => { const d = r.result; d.createObjectStore("cola", { keyPath: "id", autoIncrement: true }); d.createObjectStore("rechazadas", { keyPath: "id" }); d.createObjectStore("datos"); };
  r.onsuccess = () => ok(r.result); r.onerror = () => mal(r.error);
});
let _bd; const bd = () => (_bd ||= abrirBD());
async function tx(tabla, modo, fn) {
  const d = await bd();
  return new Promise((ok, mal) => {
    const t = d.transaction(tabla, modo); let res; const q = fn(t.objectStore(tabla));
    if (q) q.onsuccess = () => { res = q.result; };
    t.oncomplete = () => ok(res); t.onerror = t.onabort = () => mal(t.error);
  });
}
const guardarCopia = () => tx("datos", "readwrite", s => s.put(PERSONAS, "personas")).catch(() => {});
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const sync = { sinRed: false, sesion: false, copia: false, enviando: false, hubo: false, pend: 0, rech: [] };
const sinRed = () => !navigator.onLine || sync.sinRed;

function pintarSync() {
  const el = $("rgSync"), off = sinRed(), n = sync.pend, r = sync.rech;
  let cls = "", html = "";
  if (r.length) { cls = "mal"; html = `<div><b><i class="bi bi-exclamation-triangle"></i> ${r.length} ${r.length === 1 ? "cambio no se pudo aplicar" : "cambios no se pudieron aplicar"}</b> (siguen guardados aquí)<ul>${r.map(x => `<li>${esc(x.texto)} — ${esc(x.mensaje)}</li>`).join("")}</ul></div><button type="button" class="tv-btn" id="rgSyncReintentar"><i class="bi bi-arrow-repeat"></i> Reintentar</button>`; }
  else if (sync.sesion && n) { cls = "mal"; html = `<div><b><i class="bi bi-person-lock"></i> Tu sesión venció.</b> Tus ${n} cambios siguen guardados en este equipo; inicia sesión de nuevo y se enviarán solos.</div><a class="tv-btn" href="index.html">Iniciar sesión</a>`; }
  else if (off) { cls = "off"; html = `<div><b><i class="bi bi-wifi-off"></i> Sin internet.</b> Puedes seguir trabajando${n ? `; hay ${n} ${n === 1 ? "cambio guardado" : "cambios guardados"} en este equipo` : ""} y se enviarán solos cuando vuelva.</div>`; }
  else if (n) { cls = "env"; html = `<div><b><i class="bi bi-cloud-arrow-up"></i> Enviando ${n} ${n === 1 ? "cambio" : "cambios"}…</b> Están guardados en este equipo.</div>`; }
  else if (sync.copia) { cls = "off"; html = `<div><b><i class="bi bi-hdd"></i> Mostrando la última copia guardada.</b> No se pudo conectar con el servidor; se actualizará sola.</div>`; }
  el.hidden = !html; el.className = "rg-sync " + cls; el.innerHTML = html;
}
async function refrescarSync() {
  try { sync.pend = await tx("cola", "readonly", s => s.count()); sync.rech = await tx("rechazadas", "readonly", s => s.getAll()); } catch (e) {}
  pintarSync();
}
const permanente = (s) => s >= 400 && s < 500 && ![401, 408, 425, 429].includes(s);

async function enviarCola() {
  if (sync.enviando) return; sync.enviando = true; sync.sesion = false;
  try {
    for (;;) {
      const op = (await tx("cola", "readonly", s => s.getAll()))[0]; if (!op) break;
      const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 45000);
      let r;
      try { r = await fetch(op.ruta, { method: "POST", signal: ctl.signal, headers: { Authorization: "Bearer " + localStorage.getItem("token"), "Content-Type": "application/json" }, body: JSON.stringify({ ...op.cuerpo, opId: op.opId }) }); }
      catch (e) { sync.sinRed = true; break; } finally { clearTimeout(t); }
      if (r.status === 401) { sync.sesion = true; break; }
      if (r.status >= 500 || !(r.ok || permanente(r.status))) { sync.sinRed = true; break; }   // servidor dormido o saturado: se reintenta
      sync.sinRed = false;
      const d = await r.json().catch(() => null);
      if (d?.ok) {
        await tx("cola", "readwrite", s => s.delete(op.id));
        const p = op.tipo === "foto" && d.foto ? porId(op.persona) : null;
        if (p && String(p.foto).startsWith("data:")) { p.foto = d.foto; pintar(); if ($("rgDlg").open) pintarDlg(); guardarCopia(); }
      } else {
        await tx("rechazadas", "readwrite", s => s.put({ ...op, mensaje: d?.mensaje || "El servidor lo rechazó.", cuando: Date.now() }));   // primero se guarda, luego sale de la cola
        await tx("cola", "readwrite", s => s.delete(op.id)); sync.hubo = true;
      }
      await refrescarSync();
    }
  } catch (e) { sync.sinRed = true; }
  sync.enviando = false; await refrescarSync();
  if (sync.hubo && !sync.pend) { sync.hubo = false; cargar(); }   // hubo rechazos: se vuelve a leer lo real del servidor
}

// Guarda el cambio en la cola; solo si quedó guardado se aplica en pantalla.
async function cambiar(op, aplicar) {
  try { await tx("cola", "readwrite", s => s.add({ ...op, opId: uid(), creada: Date.now() })); } catch (e) { return false; }
  aplicar(); await guardarCopia(); await refrescarSync(); enviarCola();
  return true;
}
const sufijoRed = () => sinRed() ? " Sin internet: se guardó en este equipo y se enviará solo." : "";

async function cargar() {
  await enviarCola();
  let d = null;
  try {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 15000);
    const r = await fetch("/api/resguardos", { signal: ctl.signal, headers: { Authorization: "Bearer " + localStorage.getItem("token") } }).finally(() => clearTimeout(t));
    if (r.status === 401) { sync.sesion = true; if (!sync.pend) { localStorage.removeItem("token"); location.href = "index.html"; return; } }
    else d = await r.json();
  } catch (e) { sync.sinRed = true; }
  await refrescarSync();
  const copia = await tx("datos", "readonly", s => s.get("personas")).catch(() => null);
  if (d?.ok && !sync.pend) { PERSONAS = d.personas; sync.copia = false; sync.sinRed = false; guardarCopia(); }
  else if (PERSONAS.length) { sync.copia = !d?.ok; }
  else if (copia?.length) { PERSONAS = copia; sync.copia = !d?.ok; }
  else if (d?.ok) { PERSONAS = d.personas; }
  else { $("rgLista").innerHTML = `<p class="rg-vacio">${esc(d?.mensaje || "Sin internet y todavía no hay datos guardados en este equipo. Abre esta página una vez con internet.")}</p>`; pintarSync(); return; }
  PERSONAS.forEach(indexar);
  pintarAreas(); pintar(); pintarSync();
  if ($("rgDlg").open) pintarDlg();
}
{ const b = document.createElement("div"); b.id = "rgSync"; b.className = "rg-sync"; b.hidden = true; b.setAttribute("role", "status"); b.setAttribute("aria-live", "polite"); $("rgAreas").before(b);
  b.addEventListener("click", async (e) => {
    if (!e.target.closest("#rgSyncReintentar")) return;
    for (const x of sync.rech) { const { id, mensaje, cuando, ...op } = x; await tx("cola", "readwrite", s => s.add(op)); await tx("rechazadas", "readwrite", s => s.delete(id)); }
    await refrescarSync(); enviarCola();
  }); }
window.addEventListener("online", () => { sync.sinRed = false; pintarSync(); enviarCola().then(() => { if (sync.copia && !sync.pend) cargar(); }); });
window.addEventListener("offline", pintarSync);
document.addEventListener("visibilitychange", () => { if (!document.hidden) enviarCola(); });
setInterval(() => { if (sync.pend || sync.sesion === false && sync.sinRed) enviarCola(); if (sync.copia && !sync.pend && !sync.enviando) cargar(); }, 15000);

$("rgAreas").addEventListener("click", (e) => { const b = e.target.closest("[data-area]"); if (!b) return; estado.area = b.dataset.area; $("rgDesp").open = false; pintarAreas(); pintar(); });
$("rgLista").addEventListener("click", (e) => {
  const ag = e.target.closest("[data-agregar]"); if (ag) return agregarVacante(ag.dataset.agregar);
  const bo = e.target.closest("[data-borrar]"); if (bo) { abrirPersona(Number(bo.dataset.borrar), null); dlg.borrar = true; pintarDlg(); return; }
  const b = e.target.closest(".rg-mas");
  if (b) { const id = Number(b.dataset.id); estado.abiertos.has(id) ? estado.abiertos.delete(id) : estado.abiertos.add(id); pintar(); return; }
  if (e.target.closest("a")) return;
  const card = e.target.closest(".rg-card"); if (!card) return;
  const chip = e.target.closest("[data-k]");
  abrirPersona(Number(card.dataset.persona), chip?.dataset.inv || null, chip?.dataset.k || null);
});
// Si lo escrito es un No. de inventario exacto, abre esa tarjeta, la centra y marca el bien; con Enter abre su ventana
function buscarInventario() {
  const q = norm($("rgBuscar").value).trim(); if (!q || /\s/.test(q)) return null;
  for (const p of PERSONAS) {
    const hit = [...p.bienes.map(b => [b.inv, "b:" + b.inv]), ...(p.computadoras || []).map(c => [c.inv, "c:" + c.inv]), ...(p.telefonos || []).map(t => [t.inv, "t:" + t.inv]), ...(p.mudanza || []).map(m => [m.inv, "m:" + m.id])].find(([inv]) => norm(inv) === q);
    if (hit) return { p, k: hit[1] };
  }
  return null;
}
let saltoT = 0;
function saltar() {
  const r = buscarInventario(); if (!r) return;
  if (!estado.abiertos.has(r.p.id)) { estado.abiertos.add(r.p.id); pintar(); }
  const card = $("rgLista").querySelector(`.rg-card[data-persona="${r.p.id}"]`); if (!card) return;
  card.scrollIntoView({ behavior: "smooth", block: "center" });
  card.classList.remove("rg-salto"); void card.offsetWidth; card.classList.add("rg-salto");
  card.querySelectorAll(".rg-bienes li").forEach(li => li.classList.toggle("foco", li.dataset.k === r.k));
}
$("rgBuscar").addEventListener("input", () => { clearTimeout(saltoT); saltoT = setTimeout(saltar, 350); });
$("rgBuscar").addEventListener("keydown", (e) => { if (e.key !== "Enter") return; const r = buscarInventario(); if (!r) return; e.preventDefault(); clearTimeout(saltoT); abrirPersona(r.p.id, null, r.k); });
["rgBuscar", "rgFoto", "rgTipo", "rgEstado", "rgBien"].forEach(id => $(id).addEventListener("input", (e) => { if (e.target.tagName === "SELECT") e.target.classList.toggle("activo", !!e.target.value); pintar(); }));

// ── Ventana de la persona: mover un No. de inventario a otra persona, cambiar la foto y registrar a alguien en una vacante
const dlg = { id: 0, color: null, editar: false, borrar: false, mover: null, quitar: null, foco: null, inv: null, area: "", msg: "", ok: true, ocupado: false };
const porId = (id) => PERSONAS.find(p => p.id === id);
function indexar(p) { p.indice = norm([p.nombre, p.cargo, p.jefe, p.seccion, p.area, ...p.bienes.flatMap(b => [b.inv, b.desc, b.tipo, b.serie]), ...(p.computadoras || []).flatMap(c => [c.inv, c.serie, "computadora"]), ...(p.telefonos || []).flatMap(t => [t.inv, t.serie, t.agrupado, t.modelo, t.resguardo, "telefono"]), ...(p.mudanza || []).flatMap(m => [m.inv, m.desc, m.serie, "mudanza"])].join(" ")); }
function reducir(archivo) {
  return new Promise((ok, mal) => {
    const url = URL.createObjectURL(archivo), img = new Image();
    img.onload = () => {
      const k = Math.min(1, 900 / Math.max(img.naturalWidth, img.naturalHeight));
      const cv = document.createElement("canvas"); cv.width = Math.round(img.naturalWidth * k); cv.height = Math.round(img.naturalHeight * k);
      cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height); URL.revokeObjectURL(url);
      ok(cv.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => { URL.revokeObjectURL(url); mal(new Error("No se pudo leer la foto")); };
    img.src = url;
  });
}
const areasOrden = () => [...new Map(PERSONAS.map(p => [p.area, p.area_orden])).entries()].sort((a, b) => a[1] - b[1]).map(([a]) => a);
const etiqueta = (q) => q.vacante ? `${q.nombre} (plaza vacante)` : `${q.nombre}${q.cargo ? " — " + q.cargo : ""}`;

function opcionesPersonas(area, excluir) {
  const secs = new Map();
  for (const q of PERSONAS) if (q.area === area && q.id !== excluir) { if (!secs.has(q.seccion)) secs.set(q.seccion, []); secs.get(q.seccion).push(q); }
  return `<option value="">Elige a la persona…</option>` + [...secs].map(([s, qs]) => `<optgroup label="${esc(s)}">${qs.map(q => `<option value="${q.id}">${esc(etiqueta(q))} · ${q.bienes.length}</option>`).join("")}</optgroup>`).join("");
}

// Botón de eliminar y su confirmación, iguales para bienes, teléfonos y cafés (clave "b:", "t:" o "m:")
const btnQuitar = (k, inv) => `<button type="button" class="tv-btn rg-b-quitar${dlg.quitar === k ? " on" : ""}" data-quitar="${esc(k)}" aria-expanded="${dlg.quitar === k}" title="Eliminar del resguardo" aria-label="Eliminar ${esc(inv)} del resguardo"><i class="bi bi-trash3"></i></button>`;
const confQuitar = (k, inv, p) => dlg.quitar !== k ? "" : `<div class="rg-confirmar rg-b-conf" role="alert"><p><i class="bi bi-exclamation-triangle"></i> ¿Eliminar el <b>${esc(inv)}</b> del resguardo de ${esc(p.nombre)}?</p><div><button type="button" class="tv-btn" data-quitar="${esc(k)}">Cancelar</button><button type="button" class="tv-btn rg-btn-borrar on" id="rgQuitarSi" ${dlg.ocupado ? "disabled" : ""}><i class="bi bi-trash3"></i> Sí, eliminar</button></div></div>`;
// Lápiz para corregir el No. de inventario y su formulario
const btnInv = (k, inv) => `<button type="button" class="tv-btn rg-b-inv${dlg.inv === k ? " on" : ""}" data-inv-ed="${esc(k)}" aria-expanded="${dlg.inv === k}" title="Editar No. de inventario" aria-label="Editar el No. de inventario ${esc(inv)}"><i class="bi bi-pencil"></i></button>`;
const formInv = (k, inv) => dlg.inv !== k ? "" : `<form class="rg-inv" id="rgInvForm" novalidate><label>Nuevo No. de inventario<input name="nuevo" maxlength="40" autocomplete="off" value="${esc(inv)}"></label><button type="button" class="tv-btn" data-inv-ed="${esc(k)}">Cancelar</button><button type="submit" class="tv-btn tv-btn-principal" ${dlg.ocupado ? "disabled" : ""}><i class="bi bi-check-lg"></i> Guardar</button></form>`;
// Botón "Color" y su paleta (Automático regresa al color según su origen)
const btnColor = (k, x) => `<button type="button" class="tv-btn rg-b-color${dlg.color === k ? " on" : ""}" data-color-ed="${esc(k)}" aria-expanded="${dlg.color === k}" title="Cambiar color" aria-label="Cambiar color de ${esc(x.inv)}"><i class="rg-punto c-${colorDe(k[0], x)}"></i> Color</button>`;
const paleta = (k, x) => dlg.color !== k ? "" : `<div class="rg-paleta" role="group" aria-label="Color de ${esc(x.inv)}">${[["", "Automático · " + COLORES.find(c => c[0] === COLOR_AUTO[k[0]](x))[1]], ...COLORES].map(([c, t]) => `<button type="button" class="tv-btn${(x.color || "") === c ? " on" : ""}" data-color="${c}" data-k-color="${esc(k)}" ${dlg.ocupado ? "disabled" : ""}><i class="rg-punto c-${c || COLOR_AUTO[k[0]](x)}"></i> ${esc(t)}</button>`).join("")}</div>`;
// Botón "Mover" y su formulario (área → persona), iguales para bienes, computadoras y teléfonos (clave "b:", "c:" o "t:")
const btnMover = (k) => `<button type="button" class="tv-btn rg-b-mover" data-mover="${esc(k)}" aria-expanded="${dlg.mover === k}"><i class="bi bi-arrow-left-right"></i> ${dlg.mover === k ? "Cancelar" : "Mover"}</button>`;
const formMover = (k, p) => dlg.mover !== k ? "" : `<div class="rg-mover">
        <label>Área<select id="rgMovArea">${areasOrden().map(a => `<option${a === dlg.area ? " selected" : ""}>${esc(a)}</option>`).join("")}</select></label>
        <label>Persona que lo recibe<select id="rgMovPersona">${opcionesPersonas(dlg.area, p.id)}</select></label>
        <button type="button" class="tv-btn tv-btn-principal" id="rgMovOk" ${dlg.ocupado ? "disabled" : ""}><i class="bi bi-check-lg"></i> Mover aquí</button></div>`;
const filaExtra = (k, x, ico, txt, p, quitar = true, mueve = false) => `<li class="${CLASE_COLOR[colorDe(k[0], x)]}${dlg.quitar === k || dlg.inv === k || dlg.color === k || dlg.mover === k ? " abierto" : ""}${dlg.foco === k ? " foco" : ""}" data-k="${esc(k)}"><div class="rg-b-fila"><i class="bi ${ico}"></i><div class="rg-b-txt"><b>${esc(x.inv)}</b><small>${esc(txt)}</small></div>${mueve ? btnMover(k) : ""}${btnColor(k, x)}${quitar ? btnInv(k, x.inv) + btnQuitar(k, x.inv) : ""}</div>${paleta(k, x)}${mueve ? formMover(k, p) : ""}${quitar ? formInv(k, x.inv) + confQuitar(k, x.inv, p) : ""}</li>`;

function pintarDlg() {
  const p = porId(dlg.id); if (!p) return;
  const foto = p.foto ? `<img src="${esc(p.foto)}" alt="Foto de ${esc(p.nombre)}">` : `<span class="rg-ini${p.vacante ? " vac" : ""}">${p.vacante ? '<i class="bi bi-person-dash"></i>' : esc(iniciales(p.nombre))}</span>`;
  const registro = p.vacante ? `<form class="rg-reg" id="rgReg" novalidate>
      <h3><i class="bi bi-person-plus"></i> Registrar persona en esta vacante</h3>
      <div class="rg-reg-campos">
        <label>Nombre completo<input name="nombre" required maxlength="120" autocomplete="off" placeholder="Nombre y apellidos"></label>
        <label>Cargo<input name="cargo" required maxlength="120" autocomplete="off"></label>
        <label>Jefe inmediato<input name="jefe" maxlength="120" autocomplete="off" value="${esc(p.jefe || "")}"></label>
      </div>
      <div class="tv-dialogo-acc"><button type="submit" class="tv-btn tv-btn-principal" ${dlg.ocupado ? "disabled" : ""}><i class="bi bi-check-lg"></i> Registrar persona</button></div>
    </form>` : "";
  const edicion = dlg.editar ? `<form class="rg-reg" id="rgEd" novalidate>
      <h3><i class="bi bi-pencil"></i> Editar datos</h3>
      <div class="rg-reg-campos">
        <label>Nombre<input name="nombre" required maxlength="120" autocomplete="off" value="${esc(p.nombre)}"></label>
        <label>Cargo<input name="cargo" maxlength="120" autocomplete="off" value="${esc(p.cargo || "")}"></label>
        <label>Jefe inmediato<input name="jefe" maxlength="120" autocomplete="off" value="${esc(p.jefe || "")}"></label>
      </div>
      <div class="tv-dialogo-acc"><button type="submit" class="tv-btn tv-btn-principal" ${dlg.ocupado ? "disabled" : ""}><i class="bi bi-check-lg"></i> Guardar</button></div>
    </form>` : "";
  const bienes = p.bienes.map(b => {
    const sub = [b.desc, [b.marca, b.modelo].filter(v => v && v !== "-").join(" "), b.serie && b.serie !== "-" ? "Serie " + b.serie : ""].filter(Boolean).join(" · ");
    const k = "b:" + b.inv, abierto = dlg.mover === k, quitando = dlg.quitar === k || dlg.inv === k || dlg.color === k;
    return `<li class="${abierto || quitando ? "abierto" : ""} ${CLASE_COLOR[colorDe("b", b)]}${dlg.foco === k ? " foco" : ""}" data-k="${esc(k)}"><div class="rg-b-fila"><div class="rg-b-txt"><b>${esc(b.inv)}</b>${sub ? `<small>${esc(sub)}</small>` : ""}</div>
      <button type="button" class="tv-btn rg-b-ok${b.ok ? " on" : ""}" data-ok="${esc(b.inv)}" aria-pressed="${!!b.ok}" ${dlg.ocupado ? "disabled" : ""}><i class="bi bi-check-circle${b.ok ? "-fill" : ""}"></i> ${b.ok ? "Correcto" : "Marcar correcto"}</button>
      ${btnMover(k)}${btnColor(k, b)}${btnInv(k, b.inv)}${btnQuitar(k, b.inv)}</div>
      ${paleta(k, b)}${formInv(k, b.inv)}${confQuitar(k, b.inv, p)}
      ${formMover(k, p)}</li>`;
  }).join("");
  $("rgDlgCuerpo").innerHTML = `<div class="rg-d-cabeza">
      <div class="rg-d-foto">${foto}</div>
      <div class="rg-d-datos"><p class="tv-eyebrow">${esc(p.area)}${p.seccion && p.seccion.toUpperCase() !== p.area.toUpperCase() ? " · " + esc(p.seccion) : ""}</p>
        <h2 id="rgDlgNombre">${esc(p.nombre)}</h2>
        <p class="rg-cargo">${esc(p.cargo || (p.vacante ? "Plaza vacante" : "Sin cargo registrado"))}</p>
        ${p.jefe ? `<p class="rg-jefe"><i class="bi bi-diagram-2"></i> ${esc(p.jefe)}</p>` : ""}
        <div class="rg-d-acc"><button type="button" class="tv-btn" id="rgEditar" aria-expanded="${dlg.editar}"><i class="bi bi-pencil"></i> ${dlg.editar ? "Cancelar edición" : "Editar datos"}</button><button type="button" class="tv-btn" id="rgCambiarFoto" ${dlg.ocupado ? "disabled" : ""}><i class="bi bi-camera"></i> ${p.foto ? "Cambiar foto" : "Agregar foto"}</button>
          ${p.resguardo ? `<a class="tv-btn" href="${esc(p.resguardo)}" target="_blank" rel="noopener"><i class="bi bi-file-earmark-pdf"></i> Ver resguardo</a>` : ""}
          ${p.resguardo_pc ? `<a class="tv-btn rg-btn-pc" href="${esc(p.resguardo_pc)}" target="_blank" rel="noopener"><i class="bi bi-pc-display"></i> Resguardo cómputo</a>` : ""}
          ${p.vacante ? `<button type="button" class="tv-btn rg-btn-borrar" id="rgBorrar" ${dlg.ocupado || p.bienes.length ? "disabled" : ""} title="${p.bienes.length ? "Mueve sus bienes antes de eliminarla" : "Eliminar esta vacante"}"><i class="bi bi-trash3"></i> Eliminar vacante</button>` : ""}</div></div>
    </div>
    ${dlg.borrar && p.vacante && !p.bienes.length ? `<div class="rg-confirmar" role="alert"><p><i class="bi bi-exclamation-triangle"></i> ¿Eliminar <b>${esc(p.nombre)}</b> de ${esc(p.area)}?</p><div><button type="button" class="tv-btn" id="rgBorrarNo">Cancelar</button><button type="button" class="tv-btn rg-btn-borrar on" id="rgBorrarSi" ${dlg.ocupado ? "disabled" : ""}><i class="bi bi-trash3"></i> Sí, eliminar</button></div></div>` : ""}
    <p class="rg-d-msg${dlg.ok ? "" : " mal"}" role="status">${esc(dlg.msg)}</p>
    ${edicion}${registro}
    <h3 class="rg-d-tit">Bienes en resguardo <small>${p.bienes.length}</small></h3>
    ${p.bienes.length ? `<ul class="rg-d-bienes">${bienes}</ul>` : `<p class="rg-vacio rg-d-vacio">No tiene bienes asignados.</p>`}
    ${p.computadoras?.length ? `<h3 class="rg-d-tit rg-d-tit-pc">Equipo de cómputo <small>${p.computadoras.length}</small></h3>
    <ul class="rg-d-bienes rg-d-pcs">${p.computadoras.map(c => filaExtra("c:" + c.inv, c, "bi-pc-display", [c.desc, c.marca, c.modelo, c.serie && "Serie " + c.serie].filter(x => x && x !== "-").join(" · "), p, false, true)).join("")}</ul>` : ""}
    ${nTelLista(p) ? `<h3 class="rg-d-tit rg-d-tit-tel">Teléfonos <small>${nTelLista(p)}</small></h3>
    <ul class="rg-d-bienes rg-d-tels">${p.telefonos.map(t => filaExtra("t:" + t.inv, t, "bi-telephone-fill", telTxt(t), p, true, true)).join("")}</ul>` : ""}
    ${p.mudanza?.length ? `<h3 class="rg-d-tit rg-d-tit-mud">Bienes nuevos · Mudanza <small>${p.mudanza.length}</small></h3>
    <ul class="rg-d-bienes rg-d-muds">${p.mudanza.map(m => filaExtra("m:" + m.id, m, "bi-truck", [m.desc, m.serie && m.serie !== "S/S" && "Serie " + m.serie].filter(Boolean).join(" · ") || "Capturado en Inventario · Mudanza", p)).join("")}</ul>` : ""}`;
}

function abrirPersona(id, inv, foco) {
  const p = porId(id); if (!p) return;
  Object.assign(dlg, { id, color: null, editar: false, borrar: false, quitar: null, inv: null, foco: foco || (inv ? "b:" + inv : null), mover: inv && p.bienes.some(b => b.inv === inv) ? "b:" + inv : null, area: p.area, msg: "", ok: true, ocupado: false });
  pintarDlg();
  const d = $("rgDlg");
  if (!d.open) { d.showModal(); document.documentElement.classList.add("con-ventana"); }
  if (dlg.mover) $("rgMovPersona")?.focus();
  $("rgDlgCuerpo").querySelector("li.foco")?.scrollIntoView({ block: "center" });
}
const aviso = (msg, ok = true) => { dlg.msg = msg; dlg.ok = ok; };

async function mover() {
  const destino = Number($("rgMovPersona").value), o = porId(dlg.id), d = porId(destino), k = dlg.mover, tipo = k[0], inv = k.slice(2);
  const lista = { b: "bienes", c: "computadoras", t: "telefonos" }[tipo];
  if (!d) { aviso("Elige a la persona que recibirá el bien.", false); return pintarDlg(); }
  dlg.ocupado = true; pintarDlg();
  const ok = await cambiar({ tipo: "mover", ruta: "/api/resguardos/mover", cuerpo: { origen: o.id, destino, inv, tipo }, persona: o.id, texto: `Mover ${inv} de ${o.nombre} a ${d.nombre}` }, () => {
    const i = (o[lista] || []).findIndex(b => b.inv === inv);
    if (i >= 0) { const [b] = o[lista].splice(i, 1); (d[lista] ||= []).push(b); }
    if (tipo === "b") o.por_actualizar = d.por_actualizar = true;
    indexar(o); indexar(d); dlg.mover = null;
    pintarAreas(); pintar();
  });
  dlg.ocupado = false;
  aviso(ok ? `Listo: el ${inv} pasó a ${d.nombre}.${sufijoRed()}` : "No se pudo guardar el cambio en este equipo. Intenta de nuevo.", ok);
  pintarDlg();
}

async function registrar(form) {
  const f = Object.fromEntries(new FormData(form));
  const avisoSolo = (t) => { aviso(t, false); const m = $("rgDlgCuerpo").querySelector(".rg-d-msg"); m.textContent = t; m.classList.add("mal"); };
  if (f.nombre.trim().length < 5 || !f.cargo.trim()) return avisoSolo("Escribe el nombre completo y el cargo.");
  dlg.ocupado = true; form.querySelector("button[type=submit]").disabled = true;
  const t = (v) => String(v ?? "").trim().replace(/\s+/g, " ").slice(0, 120), p = porId(dlg.id), datos = { nombre: t(f.nombre), cargo: t(f.cargo), jefe: t(f.jefe) || null };
  const ok = await cambiar({ tipo: "persona", ruta: `/api/resguardos/${p.id}/persona`, cuerpo: f, persona: p.id, texto: `Registrar a ${datos.nombre} en la vacante «${p.nombre}»` }, () => { Object.assign(p, datos, { vacante: false, por_actualizar: true }); indexar(p); pintar(); });
  dlg.ocupado = false;
  if (ok) { aviso(`Se registró a ${p.nombre}.${sufijoRed()}`); pintarDlg(); }
  else { form.querySelector("button[type=submit]").disabled = false; avisoSolo("No se pudo guardar el cambio en este equipo. Intenta de nuevo."); }
}

async function editar(form) {
  const f = Object.fromEntries(new FormData(form)), t = (v) => String(v ?? "").trim().replace(/\s+/g, " ").slice(0, 120), p = porId(dlg.id), datos = { nombre: t(f.nombre), cargo: t(f.cargo), jefe: t(f.jefe) };
  if (datos.nombre.length < 3) { aviso("Escribe el nombre.", false); return pintarDlg(); }
  dlg.ocupado = true; pintarDlg();
  const ok = await cambiar({ tipo: "editar", ruta: `/api/resguardos/${p.id}/editar`, cuerpo: datos, persona: p.id, texto: `Editar los datos de ${p.nombre}` }, () => { Object.assign(p, { nombre: datos.nombre, cargo: datos.cargo || null, jefe: datos.jefe || null, vacante: /^vacante(s+d+)?$/i.test(datos.nombre), por_actualizar: true }); indexar(p); dlg.editar = false; pintarAreas(); pintar(); });
  dlg.ocupado = false;
  aviso(ok ? `Datos guardados.${sufijoRed()}` : "No se pudo guardar el cambio en este equipo. Intenta de nuevo.", ok);
  pintarDlg();
}

async function agregarVacante(area) {
  const enArea = PERSONAS.filter(q => q.area === area); if (!enArea.length) return;
  const num = Math.max(0, ...enArea.map(q => Number((/^vacante\s*(\d+)$/i.exec(q.nombre) || [])[1]) || 0)) + 1;
  const ref = [...enArea].reverse().find(q => q.vacante) || enArea[0];
  const id = 1000000 + Math.floor(Math.random() * 1999000000), nombre = `Vacante ${num}`;
  const nueva = { id, orden: Math.max(...PERSONAS.map(q => q.orden)) + 1, area, area_orden: ref.area_orden, seccion: ref.seccion, nombre, vacante: true, cargo: null, jefe: null, foto: null, resguardo: null, por_actualizar: false, bienes: [] };
  const ok = await cambiar({ tipo: "vacante", ruta: "/api/resguardos/vacante", cuerpo: { id, area, seccion: ref.seccion, nombre }, persona: id, texto: `Agregar ${nombre} en ${area}` }, () => { indexar(nueva); PERSONAS.push(nueva); pintarAreas(); pintar(); });
  if (!ok) return alert("No se pudo guardar la vacante en este equipo. Intenta de nuevo.");
  abrirPersona(id, null); aviso(`Se agregó ${nombre}. Puedes registrar a la persona aquí abajo.${sufijoRed()}`); pintarDlg();
}

async function eliminarVacante() {
  const p = porId(dlg.id); if (!p || !p.vacante || p.bienes.length) return;
  dlg.ocupado = true; pintarDlg();
  const ok = await cambiar({ tipo: "eliminar", ruta: `/api/resguardos/${p.id}/eliminar`, cuerpo: {}, persona: p.id, texto: `Eliminar ${p.nombre} de ${p.area}` }, () => { PERSONAS.splice(PERSONAS.indexOf(p), 1); pintarAreas(); pintar(); });
  dlg.ocupado = false;
  if (ok) { dlg.borrar = false; $("rgDlg").close(); }
  else { aviso("No se pudo guardar el cambio en este equipo. Intenta de nuevo.", false); pintarDlg(); }
}

async function cambiarInventario(form) {
  const p = porId(dlg.id), k = dlg.inv; if (!p || !k) return;
  const tipo = k[0], clave = k.slice(2), nuevo = String(form.nuevo.value || "").trim().replace(/\s+/g, " ").slice(0, 40);
  const actual = tipo === "m" ? p.mudanza.find(m => String(m.id) === clave)?.inv : clave;
  const mal = (t) => { aviso(t, false); pintarDlg(); $("rgInvForm")?.nuevo.focus(); };
  if (!nuevo) return mal("Escribe el nuevo No. de inventario.");
  if (nuevo === actual) { dlg.inv = null; aviso(""); return pintarDlg(); }
  if (tipo === "b") { const d = PERSONAS.find(q => q.bienes.some(b => b.inv === nuevo)); if (d) return mal(`El ${nuevo} ya está en el resguardo de ${d.nombre}.`); }
  if (tipo === "t" && PERSONAS.some(q => (q.telefonos || []).some(t => t.inv === nuevo))) return mal(`Ya hay un teléfono con el ${nuevo}.`);
  dlg.ocupado = true; pintarDlg();
  const ok = await cambiar({ tipo: "inventario", ruta: "/api/resguardos/inventario", cuerpo: { persona: p.id, tipo, clave, nuevo }, persona: p.id, texto: `Cambiar el No. de inventario ${actual} a ${nuevo} (${p.nombre})` }, () => {
    if (tipo === "t") { const t = p.telefonos.find(x => x.inv === clave); if (t) t.inv = nuevo; dlg.foco = "t:" + nuevo; }
    else if (tipo === "m") { const m = p.mudanza.find(x => String(x.id) === clave); if (m) m.inv = nuevo; }
    else { const b = p.bienes.find(x => x.inv === clave); if (b) b.inv = nuevo; p.por_actualizar = true; dlg.foco = "b:" + nuevo; }
    indexar(p); dlg.inv = null; pintar();
  });
  dlg.ocupado = false;
  aviso(ok ? `Listo: el ${actual} ahora es ${nuevo}.${sufijoRed()}` : "No se pudo guardar el cambio en este equipo. Intenta de nuevo.", ok);
  pintarDlg();
}

async function quitarBien() {
  const p = porId(dlg.id), k = dlg.quitar; if (!p || !k) return;
  const tipo = k[0], clave = k.slice(2), inv = tipo === "m" ? (p.mudanza.find(m => String(m.id) === clave)?.inv || clave) : clave;
  dlg.ocupado = true; pintarDlg();
  const ok = await cambiar({ tipo: "quitar", ruta: "/api/resguardos/quitar", cuerpo: { persona: p.id, tipo, clave }, persona: p.id, texto: `Eliminar ${inv} del resguardo de ${p.nombre}` }, () => {
    if (tipo === "t") p.telefonos = p.telefonos.filter(t => t.inv !== clave);
    else if (tipo === "m") p.mudanza = p.mudanza.filter(m => String(m.id) !== clave);
    else { const i = p.bienes.findIndex(b => b.inv === clave); if (i >= 0) p.bienes.splice(i, 1); p.por_actualizar = true; }
    indexar(p); dlg.quitar = null; pintarAreas(); pintar();
  });
  dlg.ocupado = false;
  aviso(ok ? `Se eliminó el ${inv} del resguardo.${sufijoRed()}` : "No se pudo guardar el cambio en este equipo. Intenta de nuevo.", ok);
  pintarDlg();
}

// Busca el bien de la persona por su clave de tarjeta (b:inv, c:inv, t:inv, m:id)
const bienPorClave = (p, k) => { const [t, v] = [k[0], k.slice(2)]; const l = t === "b" ? p.bienes : t === "c" ? p.computadoras : t === "t" ? p.telefonos : p.mudanza; return (l || []).find(x => String(t === "m" ? x.id : x.inv) === v); };
async function cambiarColor(k, color) {
  const x = bienPorClave(porId(dlg.id), k); if (!x) return;
  if ((x.color || "") === color) { dlg.color = null; pintarDlg(); return; }
  dlg.ocupado = true; pintarDlg();
  const ok = await cambiar({ tipo: "color", ruta: "/api/resguardos/color", cuerpo: { clave: k, color, persona: dlg.id }, persona: dlg.id, texto: `Cambiar color del ${x.inv}` }, () => {
    for (const q of PERSONAS) { const y = bienPorClave(q, k); if (y) { if (color) y.color = color; else delete y.color; } }
    pintar();
  });
  dlg.ocupado = false; if (ok) dlg.color = null;
  const nom = color ? COLORES.find(c => c[0] === color)[1].toLowerCase() : "su color automático";
  aviso(ok ? `El ${x.inv} quedó en ${nom}.` + sufijoRed() : "No se pudo guardar el color en este equipo. Intenta de nuevo.", ok);
  pintarDlg();
}

async function marcarCorrecto(inv) {
  const b = porId(dlg.id).bienes.find(x => x.inv === inv); if (!b) return;
  const nuevo = !b.ok;
  dlg.ocupado = true; pintarDlg();
  const ok = await cambiar({ tipo: "correcto", ruta: "/api/resguardos/correcto", cuerpo: { inv, correcto: nuevo }, persona: dlg.id, texto: `${nuevo ? "Marcar" : "Quitar"} correcto el ${inv}` }, () => {
    for (const q of PERSONAS) for (const x of q.bienes) if (x.inv === inv) x.ok = nuevo;
    pintar();
  });
  dlg.ocupado = false;
  aviso(ok ? (nuevo ? `El ${inv} quedó marcado como correcto.` : `Se quitó la marca de correcto al ${inv}.`) + sufijoRed() : "No se pudo guardar la marca en este equipo. Intenta de nuevo.", ok);
  pintarDlg();
}

$("rgDlgCuerpo").addEventListener("click", (e) => {
  const k = e.target.closest("[data-ok]"); if (k) return marcarCorrecto(k.dataset.ok);
  const ce = e.target.closest("[data-color-ed]"); if (ce) { dlg.color = dlg.color === ce.dataset.colorEd ? null : ce.dataset.colorEd; dlg.quitar = null; dlg.inv = null; dlg.mover = null; aviso(""); pintarDlg(); return; }
  const co = e.target.closest("[data-color]"); if (co) return cambiarColor(co.dataset.kColor, co.dataset.color);
  const m = e.target.closest("[data-mover]");
  if (m) { dlg.quitar = null; dlg.inv = null; dlg.mover = dlg.mover === m.dataset.mover ? null : m.dataset.mover; dlg.area = porId(dlg.id).area; aviso(""); pintarDlg(); if (dlg.mover) $("rgMovPersona").focus(); return; }
  if (e.target.closest("#rgMovOk")) return mover();
  const ie = e.target.closest("[data-inv-ed]");
  if (ie) { dlg.inv = dlg.inv === ie.dataset.invEd ? null : ie.dataset.invEd; dlg.quitar = null; dlg.mover = null; aviso(""); pintarDlg(); const i = $("rgInvForm")?.nuevo; if (i) { i.focus(); i.select(); } return; }
  const q = e.target.closest("[data-quitar]");
  if (q) { dlg.quitar = dlg.quitar === q.dataset.quitar ? null : q.dataset.quitar; dlg.mover = null; dlg.inv = null; aviso(""); pintarDlg(); $("rgQuitarSi")?.focus(); return; }
  if (e.target.closest("#rgQuitarSi")) return quitarBien();
  if (e.target.closest("#rgBorrar")) { dlg.borrar = true; aviso(""); pintarDlg(); $("rgBorrarSi")?.focus(); return; }
  if (e.target.closest("#rgBorrarNo")) { dlg.borrar = false; pintarDlg(); return; }
  if (e.target.closest("#rgBorrarSi")) return eliminarVacante();
  if (e.target.closest("#rgEditar")) { dlg.editar = !dlg.editar; aviso(""); pintarDlg(); if (dlg.editar) $("rgEd").nombre.focus(); return; }
  if (e.target.closest("#rgCambiarFoto")) $("rgFotoArchivo").click();
});
$("rgDlgCuerpo").addEventListener("change", (e) => { if (e.target.id === "rgMovArea") { dlg.area = e.target.value; $("rgMovPersona").innerHTML = opcionesPersonas(dlg.area, dlg.id); } });
$("rgDlgCuerpo").addEventListener("submit", (e) => { if (e.target.id === "rgEd") { e.preventDefault(); editar(e.target); return; }
  if (e.target.id === "rgInvForm") { e.preventDefault(); cambiarInventario(e.target); return; }
  if (e.target.id === "rgReg") { e.preventDefault(); registrar(e.target); } });
$("rgFotoArchivo").addEventListener("change", async (e) => {
  const archivo = e.target.files[0]; e.target.value = ""; if (!archivo) return;
  dlg.ocupado = true; aviso("Guardando foto…"); pintarDlg();
  try {
    const url = await reducir(archivo), p = porId(dlg.id);
    const ok = await cambiar({ tipo: "foto", ruta: `/api/resguardos/${p.id}/foto`, cuerpo: { foto: url }, persona: p.id, texto: `Cambiar la foto de ${p.nombre}` }, () => { p.foto = url; pintar(); });
    aviso(ok ? "Foto actualizada." + sufijoRed() : "No se pudo guardar la foto en este equipo.", ok);
  } catch (err) { aviso("No se pudo leer la foto. Prueba con otra.", false); }
  dlg.ocupado = false; pintarDlg();
});
const dlgEl = $("rgDlg");
dlgEl.addEventListener("click", (e) => { if (e.target === dlgEl || e.target.closest("[data-cerrar]")) dlgEl.close(); });
dlgEl.addEventListener("close", () => document.documentElement.classList.remove("con-ventana"));
cargar();

// La barra de búsqueda se pega justo debajo del encabezado fijo del sistema
(() => { const ajustar = () => { const h = document.querySelector(".hs-encabezado"); document.documentElement.style.setProperty("--rg-tope", (h ? h.getBoundingClientRect().height : 0) + "px"); };
  ajustar(); addEventListener("resize", ajustar); new MutationObserver(ajustar).observe(document.body, { childList: true });
  const h = () => document.querySelector(".hs-encabezado"); const ro = new ResizeObserver(ajustar); const t = setInterval(() => { if (h()) { ro.observe(h()); ajustar(); clearInterval(t); } }, 200); })();

// ── Agregar un bien nuevo: la persona es obligatoria; fotos opcionales (hasta 3)
$("rgResumen").addEventListener("click", (e) => { const b = e.target.closest("[data-bien]"); if (!b) return; const sel = $("rgBien"); sel.value = sel.value === b.dataset.bien ? "" : b.dataset.bien; sel.classList.toggle("activo", !!sel.value); pintar(); });
const nvDlg = $("rgNuevoDlg"), nvForm = $("rgNuevoForm"), nv = { fotos: [] };
const nvPersonas = () => { $("rgNvPersona").innerHTML = opcionesPersonas($("rgNvArea").value); };
const nvPintarFotos = () => {
  $("rgNvFotos").innerHTML = nv.fotos.map((f, i) => `<figure><img src="${f}" alt="Foto ${i + 1}"><button type="button" class="rg-nv-quitar" data-quitar="${i}" aria-label="Quitar foto ${i + 1}"><i class="bi bi-x-lg"></i></button></figure>`).join("")
    + (nv.fotos.length < 3 ? `<button type="button" class="rg-nv-agregar" id="rgNvTomar"><i class="bi bi-camera"></i><span>${nv.fotos.length ? "Otra foto" : "Tomar o subir foto"}</span></button>` : "");
};
$("rgNuevoBtn").addEventListener("click", () => {
  const areas = areasOrden(); if (!areas.length) return;
  nvForm.reset(); nv.fotos = []; nvPintarFotos();
  $("rgNvArea").innerHTML = areas.map(a => `<option>${esc(a)}</option>`).join(""); $("rgNvArea").value = estado.area || areas[0];
  nvPersonas(); $("rgNvMsg").textContent = ""; nvDlg.showModal();
});
$("rgNvArea").addEventListener("change", nvPersonas);
$("rgNvFotos").addEventListener("click", (e) => {
  const q = e.target.closest("[data-quitar]"); if (q) { nv.fotos.splice(Number(q.dataset.quitar), 1); return nvPintarFotos(); }
  if (e.target.closest("#rgNvTomar")) $("rgNvArchivo").click();
});
$("rgNvArchivo").addEventListener("change", async (e) => {
  const a = e.target.files[0]; e.target.value = ""; if (!a) return;
  try { nv.fotos.push(await reducir(a)); nvPintarFotos(); } catch (err) { $("rgNvMsg").textContent = "No se pudo leer la foto. Intenta con otra."; }
});
nvDlg.addEventListener("click", (e) => { if (e.target === nvDlg || e.target.closest("[data-cerrar]")) nvDlg.close(); });
nvForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(nvForm)); for (const k in f) f[k] = String(f[k]).trim().replace(/\s+/g, " ");
  const p = porId(Number(f.persona)), msg = (t, campo) => { $("rgNvMsg").textContent = t; if (campo) nvForm.querySelector(campo).focus(); };
  if (!p) return msg("Elige a la persona que tendrá el bien en resguardo.", "#rgNvPersona");
  if (!f.inv) return msg("Escribe el No. de inventario.", "[name=inv]");
  if (!f.desc) return msg("Escribe la descripción del bien.", "[name=desc]");
  const dueño = PERSONAS.find(q => q.bienes.some(b => b.inv === f.inv));
  if (dueño) return msg(`El ${f.inv} ya está en el resguardo de ${dueño.nombre}. Usa «Mover» para cambiarlo.`, "[name=inv]");
  $("rgNvOk").disabled = true;
  const fotos = [...nv.fotos];
  const ok = await cambiar({ tipo: "bien", ruta: "/api/resguardos/bien", cuerpo: { persona: p.id, ...f, fotos }, persona: p.id, texto: `Agregar ${f.inv} a ${p.nombre}` }, () => {
    p.bienes.push({ inv: f.inv, ok: false, nuevo: true, fotos: fotos.slice(0, 1), desc: f.desc, marca: f.marca, modelo: f.modelo, serie: f.serie, obs: f.obs }); p.por_actualizar = true; indexar(p); pintarAreas(); pintar();
  });
  $("rgNvOk").disabled = false;
  if (!ok) return msg("No se pudo guardar en este equipo. Intenta de nuevo.");
  nvDlg.close(); if (sinRed()) alert(`Se agregó ${f.inv} a ${p.nombre}.${sufijoRed()}`);
});
