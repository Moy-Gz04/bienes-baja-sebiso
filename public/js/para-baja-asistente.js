// MiniSEBISO en Bienes para Baja: responde con los datos vivos del apartado (BIENES, verFicha, verPdf, abrirNuevo y sync vienen de bienes.js).
AsistenteChat({
  subtitulo: "Asistente de Bienes para Baja",
  aviso: "Tócame si tienes una duda de Bienes para Baja.",
  placeholder: "Pregúntame: No. de inventario, cuántos van…",
  saludo: "¡Hola! Soy MiniSEBISO. Dime un No. de inventario y te digo si ya está registrado, o pregúntame cuántos van, quién registró o cómo registrar un bien.",
  sugerencias: ["¿Cuántos van?", "¿Cuántos hoy?", "Último registrado", "¿Quién ha registrado?", "¿Cómo registro un bien?", "Sin estado físico", "¿Hay pendientes por subir?"],
  responder(q, { e$, nz, n, hoy, diaDe, hora, tiene }) {
    const t = nz(q), L = typeof BIENES !== "undefined" ? BIENES : [];
    const linea = (b) => `<b>${e$(b.no_inventario)}</b> · ${e$(b.descripcion || "Sin descripción")}`;
    const abrirB = (b) => [`<i class="bi bi-box-arrow-in-up-right"></i> Abrir ${e$(b.no_inventario)}`, () => verFicha(b.no_inventario)];
    const fichaB = (b) => [`<i class="bi bi-file-earmark-pdf"></i> Ver ficha`, () => verPdf(b)];
    const nuevo = [`<i class="bi bi-plus-lg"></i> Registrar bien`, () => abrirNuevo()];
    const ord = L.slice().sort((a, b) => String(b.registrado_en).localeCompare(String(a.registrado_en)));
    const deHoy = L.filter(b => diaDe(b.registrado_en) === hoy());
    const pend = typeof sync !== "undefined" ? sync.pend : 0;

    // 1) Un No. de inventario en la pregunta
    const cod = (q.match(/\b([A-Z]{0,4}-?\d{3,9})\b/i) || [])[1];
    if (cod && !tiene(t, "cuant")) {
      const c = cod.toUpperCase().replace(/\s+/g, "");
      const b = L.find(x => String(x.no_inventario).toUpperCase() === c);
      if (!b) return [`El <b>${e$(c)}</b> todavía no está registrado en Bienes para Baja.`, [nuevo]];
      return [`${linea(b)}<br><span class="ok">✔ Registrado</span>${b.registrado_en ? ` el ${e$(hora(b.registrado_en))}` : ""}${b.registrado_por ? ` por <b>${e$(b.registrado_por)}</b>` : ""}.${b.estado_fisico ? `<br>Estado físico: ${e$(b.estado_fisico)}.` : "<br>Sin estado físico capturado."}${b.opId ? "<br><span class='pend'>● Aún se está subiendo desde este equipo.</span>" : ""}`, [abrirB(b), ...(b.opId ? [] : [fichaB(b)])]];
    }
    if (tiene(t, "ultimo", "reciente")) return ord[0] ? [`El último registrado: ${linea(ord[0])}<br>${e$(hora(ord[0].registrado_en))} por <b>${e$(ord[0].registrado_por || "—")}</b>.`, [abrirB(ord[0])]] : ["Todavía no hay bienes registrados.", [nuevo]];
    if (tiene(t, "quien", "usuario", "persona", "quienes")) {
      const c = {}; (tiene(t, "hoy") ? deHoy : L).forEach(b => { const u = b.registrado_por || "—"; c[u] = (c[u] || 0) + 1; });
      const r = Object.entries(c).sort((a, b) => b[1] - a[1]);
      return [r.length ? `Registros ${tiene(t, "hoy") ? "de hoy" : "en total"} por usuario:<br>${r.map(([u, k]) => `• <b>${e$(u)}</b>: ${n(k)}`).join("<br>")}` : "Todavía nadie ha registrado."];
    }
    if (tiene(t, "como", "pasos", "usar", "agrego", "capturo", "registro un", "dar de alta")) return ["Así se registra:<br>1. Toca <b>Registrar bien</b>.<br>2. Escribe el <b>No. de inventario</b> y la <b>descripción</b> (obligatorios). Marca, modelo, serie y estado físico son opcionales.<br>3. Toma las <b>3 fotos</b>: frente, costado y etiqueta (o usa Galería).<br>4. Toca <b>Agregar</b> y confirma conmigo. Queda como <b>Baja definitiva</b> y su ficha se arma sola.", [nuevo]];
    if (tiene(t, "hoy", "dia")) return [`Hoy van <b>${n(deHoy.length)}</b> registros.${deHoy.length ? ` El más reciente: ${linea(ord[0])}.` : ""}`];
    if (tiene(t, "estado fisico", "sin estado", "estado")) {
      const sin = L.filter(b => !b.estado_fisico), c = {};
      L.forEach(b => { if (b.estado_fisico) c[b.estado_fisico] = (c[b.estado_fisico] || 0) + 1; });
      return [`Por estado físico:<br>${Object.entries(c).map(([k, v]) => `• ${e$(k)}: <b>${n(v)}</b>`).join("<br>") || "• (ninguno capturado)"}<br>• Sin estado físico: <b>${n(sin.length)}</b>${sin.length ? `<br>Algunos sin estado: ${sin.slice(0, 4).map(b => e$(b.no_inventario)).join(", ")}${sin.length > 4 ? "…" : ""}` : ""}`];
    }
    if (tiene(t, "pendient", "subir", "internet", "sin red", "conexion", "sincron")) return [pend ? `Hay <b>${n(pend)}</b> ${pend === 1 ? "registro guardado" : "registros guardados"} en este equipo esperando subir. Se suben solos en cuanto haya internet; no cierres sesión hasta que se vayan.` : "Todo está arriba: no hay registros pendientes en este equipo. Si se va el internet, puedes seguir registrando y se suben solos cuando vuelva."];
    if (tiene(t, "cuant", "total", "resumen", "llevamos", "van")) return [`Llevamos <b>${n(L.length)}</b> ${L.length === 1 ? "bien registrado" : "bienes registrados"} para baja. Hoy van ${n(deHoy.length)}.${pend ? ` (${n(pend)} todavía subiendo desde este equipo.)` : ""}`];
    if (tiene(t, "foto")) return ["Cada bien lleva <b>3 fotos obligatorias</b>: frente (todo el bien), costado y la etiqueta con el número de inventario que se lea. Toca el cuadro para la cámara o <b>Galería</b> para elegir una foto guardada."];
    if (tiene(t, "ficha", "pdf", "imprim")) return ["La ficha técnica se arma sola con los datos y las 3 fotos. Toca el ícono de la columna <b>Ficha</b> o abre el bien y toca <b>Ver ficha técnica</b>. Dime un No. de inventario y te la abro."];
    if (tiene(t, "repet", "duplic", "ya existe", "otra vez", "corregir", "equivoq", "error")) return ["Si registras un No. de inventario que ya estaba, se <b>reescribe</b> con los datos y fotos nuevos (no se duplica). Así corriges un error: regístralo otra vez con los datos buenos."];
    if (tiene(t, "sesion", "salir")) return ["Para salir toca <b>Cerrar sesión</b> arriba a la derecha."];
    if (tiene(t, "hola", "buen", "ayuda", "que haces", "quien eres")) return ["¡Hola! Te ayudo con Bienes para Baja: dime un No. de inventario, el nombre de un bien, o pregúntame cuántos van, quién registró o cómo registrar."];

    // 2) Buscar por descripción, marca, serie…
    const pals = t.split(/\s+/).filter(w => w.length > 2 && !["los", "las", "del", "que", "una", "uno", "con", "por", "para", "donde", "esta", "hay", "busca", "buscar"].includes(w));
    if (pals.length) {
      const hall = L.filter(b => { const h = nz([b.descripcion, b.marca, b.modelo, b.serie, b.color, b.ubicacion, b.adscripcion, b.caracteristicas].join(" ")); return pals.every(w => h.includes(w)); });
      if (hall.length) return [`Encontré <b>${n(hall.length)}</b>:<br>${hall.slice(0, 5).map(b => `• ${linea(b)}`).join("<br>")}${hall.length > 5 ? "<br>…y más: búscalos en la barra." : ""}`, hall.slice(0, 3).map(abrirB)];
    }
    return ["No te entendí del todo 🤔. Prueba con un No. de inventario, el nombre de un bien, o una de estas preguntas:"];
  },
});
