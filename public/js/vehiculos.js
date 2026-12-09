// Vehículos: padrón con 3 sub-apartados (Arrendados, Propios, Comodato). Registro en 4 pasos, detalle, edición y ficha PDF.
const $ = (id) => document.getElementById(id);
const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const norm = (t) => String(t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const auth = () => ({ Authorization: "Bearer " + localStorage.getItem("token") });

const REVISION = [["luces_delanteras", "Luces delanteras"], ["luces_traseras", "Luces traseras / freno"], ["direccionales", "Direccionales"], ["intermitentes", "Intermitentes"],
  ["claxon", "Claxon"], ["frenos", "Frenos"], ["aire", "Aire acondicionado"], ["limpiaparabrisas", "Limpiaparabrisas"],
  ["arranque", "Batería / arranque"], ["refaccion", "Llanta de refacción"], ["herramienta", "Gato y herramienta"], ["extintor", "Extintor"]];
const FOTOS = [["frente", "Frente", "bi-car-front", "Todo el vehículo, de frente"], ["trasera", "Trasera", "bi-car-front-fill", "Todo el vehículo, por detrás"],
  ["izquierdo", "Lado izquierdo", "bi-arrow-left-square", "Costado completo"], ["derecho", "Lado derecho", "bi-arrow-right-square", "Costado completo"],
  ["tablero", "Tablero", "bi-speedometer2", "Que se lea el kilometraje"], ["interior", "Interior", "bi-grid-3x3-gap", "Asientos y cabina"],
  ["golpes", "Golpes / daños", "bi-exclamation-triangle", "Acércate al daño"]];
const OBLIGATORIAS = ["frente", "trasera", "izquierdo", "derecho"];
const PLURAL = { Arrendado: "Arrendados", Propio: "Propios", Comodato: "Comodato" };

let VEH = [], sub = "Arrendado", abierto = null;
const form = { editando: null, paso: 0, fotos: {}, quitar: new Set(), golpes: null, revision: {} };

// ── Lista
async function cargar() {
  try {
    const r = await fetch("/api/vehiculos", { headers: auth() });
    if (r.status === 401) { location.href = "index.html"; return; }
    const d = await r.json();
    if (!d.ok) throw new Error(d.mensaje);
    VEH = d.vehiculos;
  } catch (e) { $("vCuerpo").innerHTML = `<tr><td colspan="9" class="vh-vacio">${esc(e.message || "No se pudieron cargar los vehículos.")}</td></tr>`; return; }
  pintar();
}
const fallas = (v) => REVISION.filter(([k]) => (v.revision || {})[k] === "No").length;
function chipRevision(v) {
  const n = fallas(v), hechas = REVISION.filter(([k]) => (v.revision || {})[k]).length;
  if (v.golpes) return `<span class="vh-chip mal"><i class="bi bi-exclamation-triangle"></i> Con golpes${n ? ` · ${n} ${n === 1 ? "falla" : "fallas"}` : ""}</span>`;
  if (n) return `<span class="vh-chip med"><i class="bi bi-wrench"></i> ${n} ${n === 1 ? "falla" : "fallas"}</span>`;
  if (hechas) return `<span class="vh-chip ok"><i class="bi bi-check2-circle"></i> Todo funciona</span>`;
  return `<span class="vh-chip">Sin revisar</span>`;
}
const claseEstado = (e) => ({ Bueno: "ok", Regular: "med", Malo: "mal", "No funciona": "mal" }[e] || "");
const fecha = (iso) => { const d = new Date(iso), p = (n) => String(n).padStart(2, "0"); return [`${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, `${p(d.getHours())}:${p(d.getMinutes())}`]; };
function pintar() {
  const q = norm($("vBuscar").value).trim();
  [...$("vSub").children].forEach(b => { b.querySelector("b").textContent = VEH.filter(v => v.regimen === b.dataset.r).length; b.setAttribute("aria-selected", b.dataset.r === sub); });
  $("vTotal").innerHTML = `Total de vehículos <b>${VEH.length.toLocaleString("es-MX")}</b>`;
  const lista = VEH.filter(v => v.regimen === sub && (!q || norm([v.placas, v.marca, v.linea, v.modelo_anio, v.tipo, v.color, v.serie_vin, v.no_motor, v.no_inventario, v.no_economico, v.resguardante, v.unidad_presupuestal, v.ubicacion, v.arrendadora, v.contrato].join(" ")).includes(q)));
  $("vCuerpo").innerHTML = lista.map(v => {
    const [f, h] = fecha(v.cuando);
    return `<tr data-id="${v.id}">
      <td class="c">${v.fotos_url.frente ? `<img class="vh-mini" src="${esc(v.fotos_url.frente)}" alt="" loading="lazy">` : `<span class="vh-mini"></span>`}</td>
      <td><span class="vh-placas">${esc(v.placas)}</span>${v.no_inventario ? `<small class="vh-inv">Inv. ${esc(v.no_inventario)}</small>` : ""}</td>
      <td class="vh-veh"><b>${esc([v.marca, v.linea].filter(Boolean).join(" "))}${v.modelo_anio ? ` <small style="display:inline">${esc(v.modelo_anio)}</small>` : ""}</b><small>${esc([v.tipo, v.color, v.no_economico ? "Eco. " + v.no_economico : ""].filter(Boolean).join(" · ") || "—")}</small></td>
      <td class="vh-res"><span>${esc(v.resguardante || "—")}</span><small>${esc(v.unidad_presupuestal || (v.regimen !== "Propio" ? v.arrendadora : "") || "")}</small></td>
      <td class="d">${v.kilometraje !== null && v.kilometraje !== undefined ? Number(v.kilometraje).toLocaleString("es-MX") + " km" : "—"}</td>
      <td class="c">${v.estado_general ? `<span class="vh-chip ${claseEstado(v.estado_general)}">${esc(v.estado_general)}</span>` : "—"}</td>
      <td class="c">${chipRevision(v)}</td>
      <td class="c"><button type="button" class="vh-icono" data-ficha title="Ver ficha técnica" aria-label="Ver ficha técnica de ${esc(v.placas)}"><i class="bi bi-file-earmark-text"></i></button></td>
      <td class="c"><span class="vh-hora">${f}<small><i class="bi bi-clock"></i> ${h}</small></span></td></tr>`;
  }).join("") || `<tr><td colspan="9" class="vh-vacio">${VEH.some(v => v.regimen === sub) ? "Ningún vehículo coincide con la búsqueda." : `Todavía no hay vehículos en ${PLURAL[sub]}. Usa <b>Registrar vehículo</b>.`}</td></tr>`;
  $("vConteo").textContent = `${lista.length.toLocaleString("es-MX")} ${lista.length === 1 ? "vehículo" : "vehículos"} en ${PLURAL[sub]}`;
}

// ── Ventanas
const abrir = (d) => { if (!d.open) d.showModal(); };
const cerrar = (d) => { if (d.open) d.close(); };
document.addEventListener("click", (e) => { const x = e.target.closest("[data-cerrar]"); if (x) cerrar(x.closest("dialog")); });

// ── Fotos (se reducen a 1400 px en JPEG)
function reducir(archivo) {
  return new Promise((ok, mal) => {
    const url = URL.createObjectURL(archivo), img = new Image();
    img.onload = () => {
      const k = Math.min(1, 1400 / Math.max(img.naturalWidth, img.naturalHeight));
      const cv = document.createElement("canvas"); cv.width = Math.round(img.naturalWidth * k); cv.height = Math.round(img.naturalHeight * k);
      cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height); URL.revokeObjectURL(url);
      ok(cv.toDataURL("image/jpeg", 0.8));
    };
    img.onerror = () => { URL.revokeObjectURL(url); mal(new Error("No se pudo leer la foto")); };
    img.src = url;
  });
}
const fotoActual = (k) => form.fotos[k] || (!form.quitar.has(k) && form.editando?.fotos_url?.[k]) || null;
function pintarFotos() {
  const golpes = form.golpes === "Sí";
  $("vAyudaGolpes").hidden = !golpes;
  [...$("vFotos").children].forEach(c => {
    const k = c.dataset.k, f = fotoActual(k), req = OBLIGATORIAS.includes(k) || (k === "golpes" && golpes);
    c.classList.toggle("lista", !!f); c.classList.toggle("req", req); c.classList.remove("falta");
    c.classList.toggle("oculta", k === "golpes" && !golpes && !f);
    const im = c.querySelector("img"); im.hidden = !f; if (f) im.src = f; else im.removeAttribute("src");
  });
}
function armarFotos() {
  $("vFotos").innerHTML = FOTOS.map(([k, t, ico, ayuda]) => `<label class="vh-casilla" data-k="${k}">
    <input type="file" accept="image/*" capture="environment" aria-label="Foto: ${t}"><img alt="${t}" hidden>
    <i class="bi ${ico}" aria-hidden="true"></i><b>${t}</b><small>${ayuda}</small>
    <button type="button" class="vh-gal"><i class="bi bi-images"></i> ${t} · Galería</button></label>`).join("");
  $("vFotos").addEventListener("change", async (e) => {
    const c = e.target.closest(".vh-casilla"), a = e.target.files && e.target.files[0]; e.target.value = "";
    if (!c || !a) return;
    $("vFormMsg").textContent = "Preparando foto…";
    try { form.fotos[c.dataset.k] = await reducir(a); $("vFormMsg").textContent = ""; } catch (x) { $("vFormMsg").textContent = "Esa foto no se pudo leer. Tómala otra vez."; }
    pintarFotos();
  });
  $("vFotos").addEventListener("click", (e) => {
    const b = e.target.closest(".vh-gal"); if (!b) return;
    e.preventDefault(); e.stopPropagation();
    const cam = b.closest(".vh-casilla").querySelector("input[type=file]"), sel = document.createElement("input");
    sel.type = "file"; sel.accept = "image/*";
    sel.addEventListener("change", () => { if (!sel.files?.[0]) return; const dt = new DataTransfer(); dt.items.add(sel.files[0]); cam.files = dt.files; cam.dispatchEvent(new Event("change", { bubbles: true })); });
    sel.click();
  });
  $("vFotos").querySelectorAll(".vh-gal").forEach(b => b.innerHTML = `<i class="bi bi-images"></i> Galería`);
}

// ── Formulario en pasos
function armarRevision() {
  $("vRevision").innerHTML = REVISION.map(([k, t]) => `<div class="vh-rev"><span>${t}</span><div class="vh-sino" data-k="${k}" role="group" aria-label="${t}">
    <button type="button" data-v="Sí" aria-pressed="false">Sí</button><button type="button" data-v="No" aria-pressed="false">No</button></div></div>`).join("");
}
function pintarSino() {
  document.querySelectorAll("#vRevision .vh-sino").forEach(g => g.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", form.revision[g.dataset.k] === b.dataset.v)));
  document.querySelectorAll("[data-golpes] button").forEach(b => b.setAttribute("aria-pressed", form.golpes === b.dataset.v));
  document.querySelector(".vh-golpes-desc").hidden = form.golpes !== "Sí";
}
function pintarContrato() {
  const r = $("vFormForm").regimen.value;
  document.querySelectorAll(".vh-contrato").forEach(l => l.hidden = r === "Propio");
  $("vEtiArrendadora").textContent = r === "Comodato" ? "Comodante (quién lo presta)" : "Arrendadora";
}
function irPaso(n) {
  form.paso = n;
  document.querySelectorAll(".vh-paso").forEach(p => p.hidden = +p.dataset.paso !== n);
  [...$("vPasos").children].forEach((li, i) => { li.classList.toggle("activo", i === n); li.classList.toggle("hecho", i < n); });
  $("vAtras").hidden = n === 0; $("vSiguiente").hidden = n === 3; $("vGuardar").hidden = n !== 3;
  $("vFormMsg").textContent = "";
  if (n === 1) pintarContrato();
  if (n === 3) pintarFotos();
}
function validarPaso(n) {
  const f = $("vFormForm"), marca = (el, mal) => el.closest("label").classList.toggle("falta", mal);
  if (n === 0) {
    const sinReg = !f.regimen.value; document.querySelector(".vh-regimen").classList.toggle("falta", sinReg);
    if (sinReg) return "Elige si es Arrendado, Propio o Comodato.";
    marca(f.placas, !f.placas.value.trim()); if (!f.placas.value.trim()) { f.placas.focus(); return "Faltan las placas (si no tiene, escribe S/P)."; }
    const inv = f.no_inventario.value.trim().toUpperCase().replace(/\s+/g, "");
    marca(f.no_inventario, !inv || !/^[A-Z0-9/-]{1,30}$/.test(inv));
    if (!inv) { f.no_inventario.focus(); return "Falta el No. de inventario."; }
    if (!/^[A-Z0-9/-]{1,30}$/.test(inv)) { f.no_inventario.focus(); return "El No. de inventario lleva solo números, letras, guion o diagonal."; }
    if (VEH.some(v => v.no_inventario === inv && v.id !== form.editando?.id)) { f.no_inventario.focus(); return `Ya hay un vehículo con el No. de inventario ${inv}.`; }
    marca(f.marca, !f.marca.value.trim()); if (!f.marca.value.trim()) { f.marca.focus(); return "Falta la marca."; }
    const a = f.modelo_anio.value.trim(); marca(f.modelo_anio, a && !/^\d{4}$/.test(a)); if (a && !/^\d{4}$/.test(a)) { f.modelo_anio.focus(); return "El modelo (año) lleva 4 números."; }
    const p = f.placas.value.trim().toUpperCase().replace(/\s+/g, "");
    if (p !== "S/P" && VEH.some(v => v.placas === p && v.id !== form.editando?.id)) return `Ya hay un vehículo con las placas ${p}.`;
  }
  if (n === 2) {
    const km = f.kilometraje.value.replace(/[,\s]/g, ""); marca(f.kilometraje, km && !/^\d{1,7}$/.test(km)); if (km && !/^\d{1,7}$/.test(km)) { f.kilometraje.focus(); return "El kilometraje lleva solo números."; }
    if (!form.golpes) return "Indica si tiene golpes o daños.";
    marca(f.golpes_desc, form.golpes === "Sí" && !f.golpes_desc.value.trim()); if (form.golpes === "Sí" && !f.golpes_desc.value.trim()) { f.golpes_desc.focus(); return "Describe los golpes."; }
  }
  if (n === 3) {
    const faltan = FOTOS.filter(([k]) => (OBLIGATORIAS.includes(k) || (k === "golpes" && form.golpes === "Sí")) && !fotoActual(k));
    faltan.forEach(([k]) => document.querySelector(`.vh-casilla[data-k="${k}"]`).classList.add("falta"));
    if (faltan.length) return "Faltan fotos: " + faltan.map(x => x[1].toLowerCase()).join(", ") + ".";
  }
  return "";
}
function abrirForm(v) {
  const f = $("vFormForm"); f.reset();
  form.editando = v || null; form.fotos = {}; form.quitar = new Set(); form.golpes = v ? (v.golpes ? "Sí" : "No") : null; form.revision = { ...(v?.revision || {}) };
  f.querySelectorAll(".falta").forEach(x => x.classList.remove("falta")); document.querySelector(".vh-regimen").classList.remove("falta");
  if (v) {
    [...f.elements].forEach(el => { if (!el.name || el.type === "file") return; if (el.type === "radio") el.checked = el.value === v.regimen; else el.value = v[el.name] ?? ""; });
  } else { const r = [...f.regimen].find(x => x.value === sub); if (r) r.checked = true; }
  $("vFormTitulo").textContent = v ? `Editar vehículo ${v.placas}` : "Registrar vehículo";
  $("vGuardar").innerHTML = `<i class="bi bi-check-lg"></i> ${v ? "Guardar cambios" : "Registrar"}`;
  $("vGuardar").disabled = false;
  pintarSino(); irPaso(0); abrir($("vForm"));
  setTimeout(() => f.placas.focus(), 50);
}
async function guardar(e) {
  e.preventDefault();
  for (let i = 0; i <= 3; i++) { const m = validarPaso(i); if (m) { irPaso(i); $("vFormMsg").textContent = m; return; } }
  const f = $("vFormForm"), datos = { revision: form.revision, golpes: form.golpes === "Sí" };
  [...f.elements].forEach(el => { if (!el.name || el.type === "file") return; if (el.type === "radio") { if (el.checked) datos.regimen = el.value; } else datos[el.name] = el.value.trim(); });
  if (!datos.golpes) { datos.golpes_desc = ""; if (form.editando?.fotos_url?.golpes && !form.fotos.golpes) form.quitar.add("golpes"); }
  if (datos.regimen === "Propio") { datos.arrendadora = datos.contrato = datos.vigencia_contrato = ""; }
  const ed = form.editando;
  const M = window.MiniSEBISO, pregunta = ed ? `¿Guardo los cambios del vehículo ${ed.placas}?` : `¿Registro el vehículo ${datos.placas.toUpperCase()}?`;
  const si = M && M.preguntar && !M.apagado
    ? await M.preguntar({ titulo: ed ? "Editar vehículo" : "Registrar vehículo", pregunta, detalle: `${datos.marca} ${datos.linea || ""} · ${datos.regimen}`, btnOk: ed ? "Sí, guardar" : "Sí, registrarlo", iconoOk: "ti-car", textoOk: "Lo guardo…", estiloOk: "dorado", btnCancel: "Cancelar", saludoOk: "¡Listo!", saludoCancel: "¡Va!", textoCancel: "Sigue editando." })
    : confirm(pregunta);
  if (!si) return;
  $("vGuardar").disabled = true; $("vFormMsg").style.color = "var(--txt2)"; $("vFormMsg").textContent = "Subiendo fotos y guardando…";
  try {
    const r = await fetch(ed ? `/api/vehiculos/${ed.id}` : "/api/vehiculos", { method: "POST", headers: { ...auth(), "Content-Type": "application/json" },
      body: JSON.stringify({ datos, fotos: form.fotos, quitar: [...form.quitar], opId: ed ? undefined : (crypto.randomUUID ? crypto.randomUUID() : String(Date.now())) }) });
    if (r.status === 401) { location.href = "index.html"; return; }
    const d = await r.json();
    if (!d.ok) throw new Error(d.mensaje || "No se pudo guardar.");
    const i = VEH.findIndex(x => x.id === d.vehiculo.id); if (i >= 0) VEH[i] = d.vehiculo; else VEH.unshift(d.vehiculo);
    sub = d.vehiculo.regimen; cerrar($("vForm")); pintar();
    if (ed && $("vDetalle").open) verDetalle(d.vehiculo.id);
  } catch (x) { $("vFormMsg").style.color = ""; $("vFormMsg").textContent = x.message; $("vGuardar").disabled = false; }
  finally { if (!$("vForm").open) $("vFormMsg").style.color = ""; }
}

// ── Detalle
let detTab = "datos", detFoto = 0;
const campo = (t, v, a2) => `<div${a2 ? ' class="a2"' : ""}><dt>${t}</dt><dd${v ? "" : ' class="nada"'}>${v ? esc(v) : "—"}</dd></div>`;
const fMx = (f) => f ? f.split("-").reverse().join("/") : "";
function verDetalle(id) {
  const v = VEH.find(x => x.id === id); if (!v) return;
  abierto = v; detFoto = 0;
  $("vDetRegimen").textContent = v.regimen;
  $("vDetTitulo").innerHTML = `<span class="vh-placas">${esc(v.placas)}</span> ${esc([v.marca, v.linea, v.modelo_anio].filter(Boolean).join(" "))}`;
  $("vDetSub").textContent = `Registrado por ${v.quien} · ${fecha(v.cuando).join(" ")}${v.actualizo ? ` · editado por ${v.actualizo}` : ""}`;
  const fotos = FOTOS.filter(([k]) => v.fotos_url[k]);
  $("vDetMinis").innerHTML = fotos.map(([k, t], i) => `<button type="button" data-i="${i}" aria-label="${t}" aria-pressed="${i === 0}"><img src="${esc(v.fotos_url[k])}" alt=""></button>`).join("");
  const verFoto = (i) => { const [k, t] = fotos[i] || []; $("vDetFoto").src = k ? v.fotos_url[k] : ""; $("vDetFotoEti").textContent = t || "Sin fotos"; [...$("vDetMinis").children].forEach((b, j) => b.setAttribute("aria-pressed", j === i)); };
  $("vDetMinis").onclick = (e) => { const b = e.target.closest("button"); if (b) verFoto(+b.dataset.i); };
  verFoto(0); pintarDetTab(); abrir($("vDetalle"));
}
function pintarDetTab() {
  const v = abierto; if (!v) return;
  [...$("vDetTabs").children].forEach(b => b.setAttribute("aria-selected", b.dataset.t === detTab));
  let h = "";
  if (detTab === "datos") h = `<dl class="vh-dl">${campo("Placas", v.placas)}${campo("Marca", v.marca)}${campo("Línea / submarca", v.linea)}${campo("Modelo (año)", v.modelo_anio)}${campo("Tipo", v.tipo)}${campo("Color", v.color)}${campo("No. de serie (VIN)", v.serie_vin)}${campo("No. de motor", v.no_motor)}${campo("Combustible", v.combustible)}${campo("No. de inventario", v.no_inventario)}${campo("No. económico", v.no_economico)}</dl>`;
  if (detTab === "docs") h = `<dl class="vh-dl">${v.regimen !== "Propio" ? campo(v.regimen === "Arrendado" ? "Arrendadora" : "Comodante", v.arrendadora) + campo("No. de contrato", v.contrato) + campo("Vigencia del contrato", fMx(v.vigencia_contrato)) : ""}${campo("Resguardante", v.resguardante)}${campo("Unidad presupuestal / área", v.unidad_presupuestal, true)}${campo("Ubicación", v.ubicacion, true)}${campo("Tarjeta de circulación", v.tarjeta_circulacion)}${campo("Verificación", v.verificacion)}${campo("Aseguradora", v.aseguradora)}${campo("No. de póliza", v.poliza)}${campo("Vigencia de la póliza", fMx(v.vigencia_poliza))}</dl>`;
  if (detTab === "revision") {
    const r = v.revision || {};
    h = `<dl class="vh-dl">${campo("Estado general", v.estado_general)}${campo("Kilometraje", v.kilometraje !== null && v.kilometraje !== undefined ? Number(v.kilometraje).toLocaleString("es-MX") + " km" : "")}${campo("Nivel de combustible", v.nivel_combustible)}${campo("Llantas", v.llantas)}${campo("Cristales", v.cristales)}${campo("Golpes / daños", v.golpes ? "Sí" : "No")}${v.golpes ? campo("Descripción de los golpes", v.golpes_desc, true) : ""}${v.observaciones ? campo("Observaciones", v.observaciones, true) : ""}</dl>
      <div class="vh-rev-lista">${REVISION.map(([k, t]) => `<div><span>${t}</span>${r[k] ? `<span class="vh-chip ${r[k] === "Sí" ? "ok" : "mal"}">${r[k] === "Sí" ? "Funciona" : "No funciona"}</span>` : `<span class="vh-chip">—</span>`}</div>`).join("")}</div>`;
  }
  $("vDetCuerpo").innerHTML = h;
}
async function verFicha(v) {
  const movil = matchMedia("(pointer: coarse)").matches && window.innerWidth <= 900, pesta = movil ? window.open("", "_blank") : null;
  try {
    const r = await fetch(`/api/vehiculos/${v.id}/ficha/enlace`, { headers: auth() });
    if (r.status === 401) { location.href = "index.html"; return; }
    const { url } = await r.json();
    if (movil) { if (pesta) pesta.location = url; else location.href = url; return; }
    $("vPdfTitulo").textContent = `Ficha técnica · ${v.placas}`;
    $("vPdfMarco").src = url; $("vPdfAbrir").href = url; abrir($("vPdf"));
  } catch (e) { if (pesta) pesta.close(); alert("No se pudo abrir la ficha. Intenta de nuevo."); }
}
async function eliminar(v) {
  const M = window.MiniSEBISO, pregunta = `¿Elimino el vehículo ${v.placas}? Ya no se podrá recuperar.`;
  const si = M && M.preguntar && !M.apagado
    ? await M.preguntar({ titulo: "Eliminar vehículo", pregunta, detalle: [v.marca, v.linea, v.regimen].filter(Boolean).join(" · "), btnOk: "Sí, eliminar", iconoOk: "ti-trash", textoOk: "Lo elimino…", btnCancel: "Cancelar", saludoOk: "Listo", saludoCancel: "¡Va!", textoCancel: "No se eliminó." })
    : confirm(pregunta);
  if (!si) return;
  const r = await fetch(`/api/vehiculos/${v.id}/eliminar`, { method: "POST", headers: auth() });
  const d = await r.json().catch(() => ({}));
  if (!d.ok) { alert(d.mensaje || "No se pudo eliminar."); return; }
  VEH = VEH.filter(x => x.id !== v.id); cerrar($("vDetalle")); pintar();
}

// ── Arranque
document.addEventListener("DOMContentLoaded", () => {
  armarRevision(); armarFotos();
  $("vSub").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { sub = b.dataset.r; pintar(); } });
  $("vBuscar").addEventListener("input", pintar);
  $("vNuevo").addEventListener("click", () => abrirForm(null));
  $("vCuerpo").addEventListener("click", (e) => {
    const tr = e.target.closest("tr[data-id]"); if (!tr) return;
    const v = VEH.find(x => x.id === +tr.dataset.id);
    if (e.target.closest("[data-ficha]")) verFicha(v); else verDetalle(v.id);
  });
  $("vAtras").addEventListener("click", () => irPaso(form.paso - 1));
  $("vSiguiente").addEventListener("click", () => { const m = validarPaso(form.paso); if (m) { $("vFormMsg").textContent = m; return; } irPaso(form.paso + 1); });
  $("vFormForm").addEventListener("submit", guardar);
  $("vFormForm").addEventListener("change", (e) => { if (e.target.name === "regimen") { document.querySelector(".vh-regimen").classList.remove("falta"); pintarContrato(); } });
  $("vFormForm").addEventListener("input", (e) => { const l = e.target.closest("label"); if (l && l.classList.contains("falta") && e.target.value.trim()) l.classList.remove("falta"); });
  $("vFormForm").addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.tagName === "INPUT" && form.paso < 3) { e.preventDefault(); $("vSiguiente").click(); } });
  $("vRevision").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; const k = b.closest(".vh-sino").dataset.k; form.revision[k] = form.revision[k] === b.dataset.v ? null : b.dataset.v; pintarSino(); });
  document.querySelector("[data-golpes]").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { form.golpes = b.dataset.v; pintarSino(); } });
  $("vDetTabs").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { detTab = b.dataset.t; pintarDetTab(); } });
  $("vEditar").addEventListener("click", () => abierto && abrirForm(abierto));
  $("vEliminar").addEventListener("click", () => abierto && eliminar(abierto));
  $("vFicha").addEventListener("click", () => abierto && verFicha(abierto));
  $("vPdf").addEventListener("close", () => $("vPdfMarco").removeAttribute("src"));
  cargar();
});
