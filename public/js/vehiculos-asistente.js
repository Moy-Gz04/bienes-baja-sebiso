// MiniSEBISO en Vehículos: responde con los datos vivos del padrón (VEH, sub, pintar, verDetalle, verFicha y abrirForm vienen de vehiculos.js).
AsistenteChat({
  subtitulo: "Asistente de Vehículos",
  aviso: "Tócame si tienes una duda de Vehículos.",
  placeholder: "Pregúntame: placas, cuántos hay, golpes…",
  saludo: "¡Hola! Soy MiniSEBISO. Dime unas placas y te doy los datos del vehículo, o pregúntame cuántos hay, cuáles tienen golpes o fallas, o qué documentos están vencidos.",
  sugerencias: ["¿Cuántos hay?", "Con golpes", "Con fallas", "Documentos vencidos", "Mayor kilometraje", "Sin revisar", "¿Cómo registro uno?"],
  responder(q, { e$, nz, n, hoy, hora, tiene }) {
    const t = nz(q), L = typeof VEH !== "undefined" ? VEH : [];
    const nombre = (v) => `<b>${e$(v.placas)}</b> · ${e$([v.marca, v.linea, v.modelo_anio].filter(Boolean).join(" "))} <small>(${e$(v.regimen)})</small>`;
    const abrirV = (v) => [`<i class="bi bi-box-arrow-in-up-right"></i> Abrir ${e$(v.placas)}`, () => verDetalle(v.id)];
    const fichaV = (v) => [`<i class="bi bi-file-earmark-pdf"></i> Ver ficha`, () => verFicha(v)];
    const nuevo = [`<i class="bi bi-plus-lg"></i> Registrar vehículo`, () => abrirForm(null)];
    const irA = (r) => [`<i class="bi bi-funnel"></i> Ver ${({ Arrendado: "Arrendados", Propio: "Propios", Comodato: "Comodato" })[r]}`, () => { sub = r; pintar(); }];
    const lista = (arr, extra = () => "") => arr.slice(0, 5).map(v => `• ${nombre(v)}${extra(v)}`).join("<br>") + (arr.length > 5 ? `<br>…y ${n(arr.length - 5)} más.` : "");
    const REV = { luces_delanteras: "luces delanteras", luces_traseras: "luces traseras", direccionales: "direccionales", intermitentes: "intermitentes", claxon: "claxon", frenos: "frenos", aire: "aire", limpiaparabrisas: "limpiaparabrisas", arranque: "arranque", refaccion: "refacción", herramienta: "herramienta", extintor: "extintor" };
    const fallas = (v) => Object.entries(v.revision || {}).filter(([, x]) => x === "No").map(([k]) => REV[k] || k);
    const reg = (r) => L.filter(v => v.regimen === r).length;
    if (!L.length && !tiene(t, "como", "registr", "pasos", "foto")) return ["Todavía no hay vehículos registrados. Empieza con el primero:", [nuevo]];

    // 1) Unas placas o un número en la pregunta
    const placa = (q.toUpperCase().match(/\b[A-Z0-9]{2,4}-?[A-Z0-9]{2,4}-?[A-Z0-9]{0,3}\b/g) || []).find(p => /\d/.test(p) && /[A-Z]/.test(p));
    const limpio = (s) => String(s || "").toUpperCase().replace(/[\s-]/g, "");
    const hall = placa && L.find(v => limpio(v.placas) === limpio(placa) || limpio(v.no_economico) === limpio(placa) || limpio(v.no_inventario) === limpio(placa) || limpio(v.serie_vin) === limpio(placa));
    if (hall) {
      const v = hall, f = fallas(v);
      return [`${nombre(v)}<br>Resguardante: <b>${e$(v.resguardante || "—")}</b>${v.unidad_presupuestal ? ` · ${e$(v.unidad_presupuestal)}` : ""}<br>Kilometraje: ${v.kilometraje != null ? n(v.kilometraje) + " km" : "—"} · Estado: ${e$(v.estado_general || "—")}<br>${v.golpes ? `<span class="mal">● Con golpes:</span> ${e$(v.golpes_desc || "")}<br>` : ""}${f.length ? `<span class="pend">● No funciona:</span> ${e$(f.join(", "))}` : Object.keys(v.revision || {}).some(k => v.revision[k]) ? `<span class="ok">✔ Todo lo revisado funciona</span>` : "Sin revisión de funcionamiento."}`, [abrirV(v), fichaV(v)]];
    }
    if (placa && tiene(t, "placa", "busca", "donde", "tiene") ) return [`No encuentro las placas <b>${e$(placa)}</b>. Revisa cómo están escritas o regístralo.`, [nuevo]];

    if (tiene(t, "como", "pasos", "usar", "registro un", "agrego", "capturo", "dar de alta")) return ["Así se registra, en 4 pasos:<br>1. <b>Vehículo</b>: Arrendado, Propio o Comodato; placas y marca (obligatorias; sin placas escribe S/P).<br>2. <b>Documentos</b>: contrato, resguardante, área, tarjeta de circulación, verificación y póliza.<br>3. <b>Revisión</b>: estado, kilometraje, golpes y el Sí/No de luces, frenos, claxon…<br>4. <b>Fotos</b>: frente, trasera y los dos lados (obligatorias); tablero e interior opcionales; la de golpes si tiene.", [nuevo]];
    if (tiene(t, "golpe", "dano", "choc")) {
      const g = L.filter(v => v.golpes);
      return [g.length ? `<b>${n(g.length)}</b> ${g.length === 1 ? "vehículo tiene" : "vehículos tienen"} golpes:<br>${lista(g, v => v.golpes_desc ? ` — ${e$(v.golpes_desc)}` : "")}` : "Ningún vehículo tiene golpes registrados. 👍", g.slice(0, 3).map(abrirV)];
    }
    if (tiene(t, "falla", "no funciona", "descompu", "luces", "frenos", "claxon", "repar", "taller")) {
      const k = Object.keys(REV).find(x => t.includes(nz(REV[x]).split(" ")[0]));
      const f = L.filter(v => k ? (v.revision || {})[k] === "No" : fallas(v).length);
      return [f.length ? `${k ? `Con <b>${REV[k]}</b> que no funciona` : "Con alguna falla"}: <b>${n(f.length)}</b><br>${lista(f, v => k ? "" : ` — ${e$(fallas(v).join(", "))}`)}` : `Ningún vehículo tiene ${k ? REV[k] : "fallas"} marcadas como “No funciona”.`, f.slice(0, 3).map(abrirV)];
    }
    if (tiene(t, "vencid", "vence", "venc", "document", "poliza", "seguro", "verificacion", "tarjeta", "contrato", "vigencia")) {
      const h = hoy(), en30 = new Date(Date.now() + 30 * 864e5).toLocaleDateString("en-CA");
      const avisos = [];
      L.forEach(v => {
        const m = [];
        if (v.tarjeta_circulacion === "Vencida" || v.tarjeta_circulacion === "No tiene") m.push(`tarjeta ${v.tarjeta_circulacion.toLowerCase()}`);
        if (v.verificacion === "Vencida" || v.verificacion === "No tiene") m.push(`verificación ${v.verificacion.toLowerCase()}`);
        if (v.vigencia_poliza) m.push(v.vigencia_poliza < h ? "póliza vencida" : v.vigencia_poliza <= en30 ? "póliza vence pronto" : ""); else if (!v.aseguradora) m.push("sin seguro capturado");
        if (v.regimen !== "Propio" && v.vigencia_contrato) m.push(v.vigencia_contrato < h ? "contrato vencido" : v.vigencia_contrato <= en30 ? "contrato vence pronto" : "");
        const mm = m.filter(Boolean); if (mm.length) avisos.push([v, mm]);
      });
      return [avisos.length ? `${avisos.length === 1 ? "Revisa este" : `Revisa estos <b>${n(avisos.length)}</b>`}:<br>${avisos.slice(0, 6).map(([v, m]) => `• ${nombre(v)} — <span class="mal">${e$(m.join(", "))}</span>`).join("<br>")}${avisos.length > 6 ? `<br>…y ${n(avisos.length - 6)} más.` : ""}` : "Todos los documentos capturados están al día (o vencen en más de 30 días).", avisos.slice(0, 3).map(([v]) => abrirV(v))];
    }
    if (tiene(t, "kilometr", "km", "mas recorrido", "mayor")) {
      const k = L.filter(v => v.kilometraje != null).sort((a, b) => b.kilometraje - a.kilometraje);
      return [k.length ? `Mayor kilometraje:<br>${k.slice(0, 5).map(v => `• ${nombre(v)} — <b>${n(v.kilometraje)} km</b>`).join("<br>")}` : "Ningún vehículo tiene kilometraje capturado.", k.slice(0, 3).map(abrirV)];
    }
    if (tiene(t, "sin revis", "revisar", "falta revis")) {
      const s = L.filter(v => !Object.values(v.revision || {}).some(Boolean));
      return [s.length ? `<b>${n(s.length)}</b> sin revisión de funcionamiento:<br>${lista(s)}<br>Ábrelo y toca <b>Editar</b> → paso 3.` : "Todos tienen su revisión capturada. 👍", s.slice(0, 3).map(abrirV)];
    }
    if (tiene(t, "arrend")) return [`Arrendados: <b>${n(reg("Arrendado"))}</b>.`, [irA("Arrendado")]];
    if (tiene(t, "propio")) return [`Propios: <b>${n(reg("Propio"))}</b>.`, [irA("Propio")]];
    if (tiene(t, "comodat")) return [`En comodato: <b>${n(reg("Comodato"))}</b>.`, [irA("Comodato")]];
    if (tiene(t, "ultimo", "reciente")) { const u = L.slice().sort((a, b) => String(b.cuando).localeCompare(String(a.cuando)))[0]; return [`El último registrado: ${nombre(u)}<br>${e$(hora(u.cuando))} por <b>${e$(u.quien)}</b>.`, [abrirV(u)]]; }
    if (tiene(t, "estado", "malo", "bueno", "regular")) {
      const c = {}; L.forEach(v => { const e = v.estado_general || "Sin capturar"; c[e] = (c[e] || 0) + 1; });
      return [`Por estado general:<br>${Object.entries(c).map(([k, v]) => `• ${e$(k)}: <b>${n(v)}</b>`).join("<br>")}`];
    }
    if (tiene(t, "cuant", "total", "resumen", "hay")) return [`Hay <b>${n(L.length)}</b> ${L.length === 1 ? "vehículo" : "vehículos"}: <b>${n(reg("Arrendado"))}</b> arrendados, <b>${n(reg("Propio"))}</b> propios y <b>${n(reg("Comodato"))}</b> en comodato. ${n(L.filter(v => v.golpes).length)} con golpes y ${n(L.filter(v => fallas(v).length).length)} con alguna falla.`];
    if (tiene(t, "foto")) return ["Fotos obligatorias: <b>frente, trasera, lado izquierdo y lado derecho</b>. Opcionales: tablero (que se lea el kilometraje) e interior. Si tiene golpes, también la del daño. Toca el cuadro para la cámara o <b>Galería</b>."];
    if (tiene(t, "edit", "corregir", "cambiar", "equivoq", "elimin", "borrar")) return ["Abre el vehículo (toca su renglón): ahí están <b>Editar</b> (vuelve a los 4 pasos con sus datos; las fotos que no cambies se quedan) y <b>Eliminar</b> (te pido confirmar; no se puede deshacer)."];
    if (tiene(t, "ficha", "pdf", "imprim")) return ["La ficha técnica se arma sola con datos, revisión y fotos. Toca el ícono de la columna <b>Ficha</b> o abre el vehículo y toca <b>Ver ficha</b>. Dime las placas y te la abro."];
    if (tiene(t, "sesion", "salir")) return ["Para salir toca <b>Cerrar sesión</b> arriba a la derecha."];
    if (tiene(t, "hola", "buen", "ayuda", "que haces", "quien eres")) return ["¡Hola! Te ayudo con Vehículos: dime unas placas, o pregúntame cuántos hay, cuáles tienen golpes, fallas o documentos vencidos."];

    // 2) Buscar por marca, resguardante, área…
    const pals = t.split(/\s+/).filter(w => w.length > 2 && !["los", "las", "del", "que", "una", "uno", "con", "por", "para", "donde", "esta", "hay", "busca", "buscar", "vehiculo", "vehiculos", "carro", "carros"].includes(w));
    if (pals.length) {
      const h = L.filter(v => { const x = nz([v.placas, v.marca, v.linea, v.modelo_anio, v.tipo, v.color, v.resguardante, v.unidad_presupuestal, v.ubicacion, v.arrendadora, v.regimen].join(" ")); return pals.every(w => x.includes(w)); });
      if (h.length) return [`Encontré <b>${n(h.length)}</b>:<br>${lista(h)}`, h.slice(0, 3).map(abrirV)];
    }
    return ["No te entendí del todo 🤔. Prueba con unas placas, una marca o un resguardante, o una de estas preguntas:"];
  },
});
