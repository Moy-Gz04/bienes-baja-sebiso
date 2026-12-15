const API = window.CAPTURA_API || "/api/mudanza";
const $ = (id) => document.getElementById(id);
const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const norm = (t) => String(t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
const ROT = { frente: "Foto de frente", lado: "Foto de lado", etiqueta: "Foto de la etiqueta" };
let REGISTROS = [], UNIDADES = {}, soloSinFoto = false, YO = null, editando = null, SOLO_AGREGA = false;
const esDato = (v) => /^data:image\//.test(v || "");
const puede = (r) => !SOLO_AGREGA && (!YO || r.quien === YO);   // rol captura: solo lo que capturó; los demás, todo lo que ven
const faltan = (r) => ["frente", "lado", "etiqueta"].some(k => !r.fotos?.[k]);
const fotos = { frente: null, lado: null, etiqueta: null };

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
async function api(ruta, op = {}) {
  const r = await fetch(ruta, { ...op, headers: { Authorization: "Bearer " + localStorage.getItem("token"), ...(op.body ? { "Content-Type": "application/json" } : {}) } });
  if (r.status === 401) { localStorage.removeItem("token"); location.href = "index.html"; throw new Error("sesión"); }
  return r.json();
}
function msg(t, ok) { const m = $("muMsg"); m.textContent = t || ""; m.className = "mu-msg" + (ok ? " ok" : ""); }

// selector sin "capture": abre la galería / archivos del teléfono en vez de la cámara
function elegirGaleria(cb) {
  const sel = Object.assign(document.createElement("input"), { type: "file", accept: "image/*" });
  sel.addEventListener("change", () => { if (sel.files[0]) cb(sel.files[0]); });
  sel.click();
}
function pintarTomas() {
  document.querySelectorAll(".mu-toma").forEach(d => {
    const k = d.dataset.k, b = d.querySelector("button"), f = fotos[k];
    b.classList.toggle("listo", !!f); if (f) b.classList.remove("mal");
    b.draggable = esDato(f);
    b.innerHTML = f ? `<img src="${esc(f)}" alt="${ROT[k]}">${esDato(f) ? '<span class="mu-x" data-quitar="1" aria-label="Quitar foto">✕</span>' : ""}` : `<span><i class="bi bi-camera"></i>${ROT[k]}</span>`;
  });
}
async function poner(k, archivo) {
  if (!archivo || !/^image\//.test(archivo.type)) return;
  try { fotos[k] = await reducir(archivo); msg(""); } catch (e) { msg("No se pudo leer la foto. Intenta de nuevo."); }
  pintarTomas();
}
document.querySelectorAll(".mu-toma").forEach(d => {
  const inp = d.querySelector("input"), b = d.querySelector("button"), k = d.dataset.k;
  b.addEventListener("click", (e) => { if (e.target.closest("[data-quitar]")) { fotos[k] = editando?.fotos?.[k] || null; pintarTomas(); return; } inp.click(); });
  inp.addEventListener("change", () => { const f = inp.files[0]; inp.value = ""; poner(k, f); });
  d.querySelector(".mu-gal").addEventListener("click", () => elegirGaleria(f => poner(k, f)));
  // arrastrar una foto sobre otro cuadro las intercambia; también se pueden soltar archivos de la computadora
  b.addEventListener("dragstart", (e) => { if (!fotos[k]) return e.preventDefault(); e.dataTransfer.setData("text/x-mu", k); e.dataTransfer.effectAllowed = "move"; b.classList.add("arrastrando"); });
  b.addEventListener("dragend", () => b.classList.remove("arrastrando"));
  b.addEventListener("dragover", (e) => { e.preventDefault(); b.classList.add("sobre"); });
  b.addEventListener("dragleave", () => b.classList.remove("sobre"));
  b.addEventListener("drop", (e) => {
    e.preventDefault(); b.classList.remove("sobre");
    const o = e.dataTransfer.getData("text/x-mu");
    if (o) { if (o !== k) { [fotos[o], fotos[k]] = [fotos[k], fotos[o]]; pintarTomas(); } }
    else if (e.dataTransfer.files.length) poner(k, e.dataTransfer.files[0]);
  });
});
// soltar varias fotos sobre el formulario: llenan los cuadros vacíos en orden (frente, lado, etiqueta)
$("muForm").addEventListener("dragover", (e) => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); });
$("muForm").addEventListener("drop", async (e) => {
  if (e.defaultPrevented || !e.dataTransfer.files.length) return; e.preventDefault();
  const libres = Object.keys(fotos).filter(k => !fotos[k]), fs = [...e.dataTransfer.files];
  for (let i = 0; i < Math.min(libres.length, fs.length); i++) await poner(libres[i], fs[i]);
});
pintarTomas();

function limpiar() { $("muForm").reset(); for (const k in fotos) fotos[k] = null; salirEdicion(); pintarTomas(); }
$("muLimpiar").addEventListener("click", () => { limpiar(); msg(""); });
function salirEdicion() {
  editando = null; $("muForm").classList.remove("editando"); $("muEditando").hidden = true;
  $("muGuardar").innerHTML = '<i class="bi bi-check2-circle"></i> Guardar bien'; $("muLimpiar").textContent = "Limpiar";
}
function editar(r) {
  limpiar(); editando = r;
  $("muInv").value = r.no_inventario || ""; $("muSerie").value = r.serie || ""; $("muDesc").value = r.descripcion || "";
  $("muPersona").value = r.persona || ""; $("muCargo").value = r.cargo || "";
  if (!$("muUnidadW").hidden) $("muUnidad").value = r.unidad || "";
  for (const k in fotos) fotos[k] = r.fotos?.[k] || null;
  $("muForm").classList.add("editando"); $("muEditando").hidden = false; $("muEditandoInv").textContent = r.no_inventario;
  $("muGuardar").innerHTML = '<i class="bi bi-check2-circle"></i> Guardar cambios'; $("muLimpiar").textContent = "Cancelar";
  pintarTomas(); msg(""); $("muForm").scrollIntoView({ behavior: "smooth", block: "start" }); $("muInv").focus({ preventScroll: true });
}

$("muForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  let falta = false;
  if (!$("muUnidadW").hidden && !$("muUnidad").value) { $("muUnidad").classList.add("mal"); falta = true; }
  for (const id of ["muInv", "muDesc", "muPersona", "muCargo"]) { const v = !$(id).value.trim(); $(id).classList.toggle("mal", v); falta = falta || v; }
  document.querySelectorAll(".mu-foto").forEach(b => b.classList.remove("mal"));
  if (falta) return msg("Completa los datos marcados.");
  const sinFoto = Object.keys(fotos).filter(k => !fotos[k]);   // las fotos son opcionales: se agregan después desde la tarjeta
  $("muGuardar").disabled = true; msg("Guardando…");
  try {
    const cuerpo = { no_inventario: $("muInv").value, descripcion: $("muDesc").value, unidad: $("muUnidad").value, serie: $("muSerie").value || "S/S", persona: $("muPersona").value, cargo: $("muCargo").value };
    if (editando) {   // solo viajan las fotos nuevas; las que ya tenía se conservan
      const d = await api(API + "/" + editando.id, { method: "PUT", body: JSON.stringify({ ...cuerpo, fotos: Object.fromEntries(Object.entries(fotos).map(([k, v]) => [k, esDato(v) ? v : null])) }) });
      if (!d.ok) { msg(d.mensaje || "No se pudo guardar."); return; }
      limpiar(); msg("Cambios guardados.", true); await cargar(); return;
    }
    const d = await api(API, { method: "POST", body: JSON.stringify({ ...cuerpo, fotos }) });
    if (!d.ok) { msg(d.mensaje || "No se pudo guardar."); return; }
    // persona y cargo se conservan: suelen repetirse en el siguiente bien
    const p = $("muPersona").value, c = $("muCargo").value; limpiar(); $("muPersona").value = p; $("muCargo").value = c;
    msg(sinFoto.length ? `Bien guardado sin foto de ${sinFoto.join(", ")}. Puedes agregarla después en su tarjeta.` : "Bien guardado.", true); await cargar(); $("muInv").focus();
  } catch (x) { if (x.message !== "sesión") msg("Sin conexión. Intenta de nuevo."); }
  finally { $("muGuardar").disabled = false; }
});
["muInv", "muDesc", "muPersona", "muCargo"].forEach(id => $(id).addEventListener("input", () => $(id).classList.remove("mal")));

function pintar() {
  const q = norm($("muBuscar").value).split(/\s+/).filter(Boolean);
  if (!REGISTROS.some(faltan)) soloSinFoto = false;
  const lista = REGISTROS.filter(r => { if (soloSinFoto && !faltan(r)) return false; const i = norm([r.no_inventario, r.descripcion, r.serie, r.persona, r.cargo, r.unidad].join(" ")); return q.every(t => i.includes(t)); });
  const sinF = REGISTROS.filter(faltan).length;
  $("muResumen").innerHTML = `<div><b>${REGISTROS.length}</b>capturados</div><div><b>${new Set(REGISTROS.map(r => norm(r.persona))).size}</b>personas</div>${sinF ? `<button type="button" class="mu-k-sinf${soloSinFoto ? " on" : ""}" id="muSinFoto" aria-pressed="${soloSinFoto}"><b>${sinF}</b>sin fotos</button>` : ""}`;
  const FALTAN = "~faltan", grupos = new Map([[FALTAN, []]]);   // los que no tienen todas sus fotos van hasta arriba
  [...lista].sort((a, b) => String(a.unidad || "").localeCompare(String(b.unidad || ""), "es", { numeric: true }) || String(a.no_inventario).localeCompare(String(b.no_inventario), "es", { numeric: true }))
    .forEach(r => { const k = faltan(r) ? FALTAN : r.unidad || ""; if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(r); });
  const tarjeta = r => `<article class="mu-card${faltan(r) ? " sin-fotos" : ""}">
    <h3>${esc(r.no_inventario)}${faltan(r) && r.unidad && !$("muUnidadW").hidden ? `<small>UP ${esc(r.unidad)}</small>` : ""}</h3><p class="d" title="${esc(r.descripcion)}">${esc(r.descripcion)}</p><p>Serie: ${esc(r.serie || "S/S")}</p>
    <p><i class="bi bi-person"></i> ${esc(r.persona)} · ${esc(r.cargo)}</p>
    <div class="mu-fotos">${["frente", "lado", "etiqueta"].map(k => r.fotos[k] ? `<img src="${esc(r.fotos[k])}" alt="Foto ${k}" loading="lazy" data-ver="${esc(r.fotos[k])}">` : `<button type="button" class="mu-falta" data-subir="${r.id}" data-k="${k}" title="Agregar ${ROT[k].toLowerCase()}" aria-label="Agregar ${ROT[k].toLowerCase()} del ${esc(r.no_inventario)}"><i class="bi bi-camera"></i><span>${k}</span></button>`).join("")}</div>
    <div class="mu-pie"><span>${esc(r.quien)} · ${esc(r.cuando)}</span>${puede(r) ? `<span class="mu-btns"><button type="button" class="mu-editar" data-editar="${r.id}">Editar</button><button type="button" class="mu-borrar" data-id="${r.id}">Borrar</button></span>` : ""}</div></article>`;
  if (!grupos.get(FALTAN).length) grupos.delete(FALTAN);
  $("muLista").innerHTML = lista.length ? [...grupos].map(([up, rs]) => `<h2 class="mu-grupo${up === FALTAN ? " mu-grupo-faltan" : ""}">${up === FALTAN ? '<i class="bi bi-camera"></i> Faltan fotos' : up ? "UP " + esc(up) + (UNIDADES[up] ? ` <span>${esc(typeof UNIDADES[up] === "string" ? UNIDADES[up] : UNIDADES[up].nombre || "")}</span>` : "") : "Sin UP"}<small>${rs.length} bien${rs.length === 1 ? "" : "es"}</small></h2>${rs.map(tarjeta).join("")}`).join("")
    : `<p class="mu-vacio">${REGISTROS.length ? "Nada coincide con la búsqueda." : "Todavía no hay bienes capturados."}</p>`;
}
$("muBuscar").addEventListener("input", pintar);
$("muResumen").addEventListener("click", (e) => { if (e.target.closest("#muSinFoto")) { soloSinFoto = !soloSinFoto; pintar(); } });
// Agregar después una foto que faltó al capturar
const subirFoto = Object.assign(document.createElement("input"), { type: "file", accept: "image/*", hidden: true });
subirFoto.setAttribute("capture", "environment");
document.body.append(subirFoto);
let destinoFoto = null;
subirFoto.addEventListener("change", () => { const f = subirFoto.files[0]; subirFoto.value = ""; subirA(f, destinoFoto); });
// menú pequeño al tocar una foto faltante: Cámara o Galería
const menuFoto = document.createElement("div"); menuFoto.className = "mu-menu"; menuFoto.hidden = true;
menuFoto.innerHTML = '<button type="button" data-m="cam"><i class="bi bi-camera"></i> Cámara</button><button type="button" data-m="gal"><i class="bi bi-images"></i> Galería</button>';
document.body.append(menuFoto);
function abrirMenu(btn) {
  const r = btn.getBoundingClientRect(); menuFoto.hidden = false;
  const w = menuFoto.offsetWidth, h = menuFoto.offsetHeight;
  menuFoto.style.left = Math.max(6, Math.min(innerWidth - w - 6, r.left + r.width / 2 - w / 2)) + "px";
  menuFoto.style.top = (r.bottom + h + 8 > innerHeight ? r.top - h - 4 : r.bottom + 4) + "px";
}
menuFoto.addEventListener("click", (e) => {
  const m = e.target.closest("[data-m]")?.dataset.m; if (!m) return; menuFoto.hidden = true;
  if (m === "cam") subirFoto.click(); else { const d = destinoFoto; elegirGaleria(f => subirA(f, d)); }
});
document.addEventListener("click", (e) => { if (!menuFoto.hidden && !e.target.closest(".mu-menu, [data-subir]")) menuFoto.hidden = true; });
addEventListener("scroll", () => { menuFoto.hidden = true; }, { passive: true, capture: true });
async function subirA(f, d) {
  if (!f || !d) return;
  const b = $("muLista").querySelector(`.mu-falta[data-subir="${d.id}"][data-k="${d.k}"]`);
  if (b) { b.disabled = true; b.classList.add("subiendo"); b.innerHTML = '<i class="bi bi-arrow-repeat"></i><span>subiendo</span>'; }
  try {
    const r = await api(`${API}/${d.id}/foto/${d.k}`, { method: "POST", body: JSON.stringify({ foto: await reducir(f) }) });
    if (!r.ok) { msg(r.mensaje || "No se pudo guardar la foto."); pintar(); return; }
    msg("Foto agregada.", true); await cargar();
  } catch (x) { if (x.message !== "sesión") { msg("Sin conexión. Intenta de nuevo."); pintar(); } }
}
$("muLista").addEventListener("click", async (e) => {
  const im = e.target.closest("[data-ver]");
  if (im) { const v = document.createElement("div"); v.className = "mu-visor"; v.innerHTML = `<img src="${esc(im.dataset.ver)}" alt="">`; v.onclick = () => v.remove(); document.body.append(v); return; }
  const sf = e.target.closest("[data-subir]");
  if (sf) { destinoFoto = { id: sf.dataset.subir, k: sf.dataset.k }; abrirMenu(sf); return; }
  const ed = e.target.closest("[data-editar]");
  if (ed) { const r = REGISTROS.find(x => String(x.id) === ed.dataset.editar); if (r) editar(r); return; }
  const b = e.target.closest(".mu-borrar"); if (!b) return;
  if (b.dataset.sure !== "1") { b.dataset.sure = "1"; b.textContent = "¿Seguro? Toca otra vez"; setTimeout(() => { b.dataset.sure = ""; b.textContent = "Borrar"; }, 3000); return; }
  const d = await api(API + "/" + b.dataset.id, { method: "DELETE" });
  if (d.ok) { if (editando && String(editando.id) === b.dataset.id) limpiar(); cargar(); } else msg(d.mensaje || "No se pudo borrar.");
});

async function cargar() {
  try {
    const d = await api(API);
    if (!d.ok) { $("muLista").innerHTML = `<p class="mu-vacio">${esc(d.mensaje || "No se pudo cargar.")}</p>`; return; }
    REGISTROS = d.registros; UNIDADES = d.unidades; YO = d.yo || null; SOLO_AGREGA = !!d.soloAgrega;
    const unica = d.propia;
    $("muUnidadTxt").hidden = !unica; $("muUnidadW").hidden = !!unica;
    if (unica) $("muUnidadTxt").textContent = "UP " + unica + " · " + d.unidades[unica];
    else if (!$("muUnidad").options.length) $("muUnidad").innerHTML = '<option value="">Elige la unidad…</option>' + Object.entries(d.unidades).map(([k, v]) => `<option value="${k}">${k} · ${esc(v)}</option>`).join("");
    pintar();
  } catch (x) { if (x.message !== "sesión") $("muLista").innerHTML = `<p class="mu-vacio">Sin conexión.</p>`; }
}
cargar();

// Captura general: avisa al escribir si el No. de inventario ya está en Resguardos (el servidor también lo impide al guardar)
if (API === "/api/general") {
  let espera = 0, turno = 0;
  const aviso = document.createElement("span"); aviso.className = "mu-aviso-inv"; aviso.hidden = true; aviso.setAttribute("role", "alert");
  $("muInv").insertAdjacentElement("afterend", aviso);
  const revisar = () => {
    clearTimeout(espera);
    const inv = $("muInv").value.trim();
    if (!inv) { $("muGuardar").disabled = false; aviso.hidden = true; $("muInv").classList.remove("mal"); return; }
    espera = setTimeout(async () => {
      const yo = ++turno;
      try {
        const d = await api(`${API}/revisar?inv=${encodeURIComponent(inv)}&id=${editando ? editando.id : 0}`);
        if (yo !== turno) return;
        $("muInv").classList.toggle("mal", !!d.aviso); $("muGuardar").disabled = !!d.aviso;
        aviso.textContent = d.aviso || ""; aviso.hidden = !d.aviso;
      } catch (x) {}
    }, 400);
  };
  $("muInv").addEventListener("input", revisar);
  $("muInv").addEventListener("change", revisar);
}
