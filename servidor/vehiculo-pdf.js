// Ficha técnica de un vehículo en PDF (carta vertical), con el mismo lenguaje que la ficha de bien mueble:
// encabezado guinda, tablas de datos, revisión física, memoria fotográfica y firmas.
const PDFDocument = require("pdfkit");

const GUINDA = "#691C32", GRIS = "#F4EFEA";
const X0 = 36, X1 = 576, W = X1 - X0;
const FIRMAS = [
  ["ELABORÓ", "C. Victor Hugo Perez Guati Rojo", "DIRECTOR DE RECURSOS MATERIALES DE LA COORDINACIÓN ADMINISTRATIVA DE LA SECRETARÍA DE BIENESTAR E INCLUSIÓN SOCIAL"],
  ["VALIDÓ", "Mtra. Rosa Leticia Muñoz Chávez", "COORDINADORA ADMINISTRATIVA DE LA COORDINACIÓN ADMINISTRATIVA DE LA SECRETARÍA DE BIENESTAR E INCLUSIÓN SOCIAL"],
  ["V.O. B.O.", "Mtro. Ricardo Gomez Moreno", "SECRETARIO DE BIENESTAR E INCLUSIÓN SOCIAL"],
];
const REVISION = [["luces_delanteras", "Luces delanteras"], ["luces_traseras", "Luces traseras / freno"], ["direccionales", "Direccionales"], ["intermitentes", "Intermitentes"],
  ["claxon", "Claxon"], ["frenos", "Frenos"], ["aire", "Aire acondicionado"], ["limpiaparabrisas", "Limpiaparabrisas"],
  ["arranque", "Batería / arranque"], ["refaccion", "Llanta de refacción"], ["herramienta", "Gato y herramienta"], ["extintor", "Extintor"]];
const FOTOS = [["frente", "Frente"], ["trasera", "Trasera"], ["izquierdo", "Lado izquierdo"], ["derecho", "Lado derecho"], ["tablero", "Tablero / kilometraje"], ["interior", "Interior"], ["golpes", "Golpes / daños"]];

const txt = (v) => (v === null || v === undefined || !String(v).trim()) ? "-" : String(v).trim();
const fechaMx = (f) => f ? String(f).slice(0, 10).split("-").reverse().join("/") : "";
const km = (n) => n === null || n === undefined ? "-" : Number(n).toLocaleString("en-US") + " km";

function ajustado(doc, texto, x, y, w, h, { fuente = "Helvetica", tam = 7.5, color = "#000", align = "left" } = {}) {
  let t = tam; doc.font(fuente);
  while (t > 4.5 && doc.fontSize(t).heightOfString(texto, { width: w }) > h) t -= 0.3;
  const alto = doc.fontSize(t).heightOfString(texto, { width: w });
  doc.fillColor(color).text(texto, x, y + (h - alto) / 2, { width: w, align, lineGap: 0 });
}
function titulo(doc, texto, y) {
  doc.rect(X0, y, W, 14).fill(GUINDA);
  ajustado(doc, texto, X0 + 8, y, W - 16, 14, { fuente: "Helvetica-Bold", tam: 7.5, color: "#fff" });
  return y + 14;
}
// filas de pares etiqueta/valor, n pares por fila
function rejilla(doc, pares, y, n = 4, h = 24) {
  const w = W / n;
  doc.lineWidth(0.5).strokeColor("#9A8F88");
  pares.forEach(([eti, val], i) => {
    const x = X0 + (i % n) * w, yy = y + Math.floor(i / n) * h;
    doc.rect(x, yy, w, h).stroke();
    doc.font("Helvetica-Bold").fontSize(5.6).fillColor(GUINDA).text(eti.toUpperCase(), x + 5, yy + 3, { width: w - 10 });
    ajustado(doc, txt(val), x + 5, yy + 10, w - 10, h - 12, { tam: 7.8 });
  });
  return y + Math.ceil(pares.length / n) * h;
}

// v: fila de la tabla vehiculos; fotos: { tipo: Buffer|null }
function fichaVehiculoPdf(v, fotos) {
  return new Promise((ok, mal) => {
    const doc = new PDFDocument({ size: "LETTER", margin: 0, info: { Title: `Ficha técnica de vehículo ${v.placas || v.id}` } });
    const partes = [];
    doc.on("data", (p) => partes.push(p)); doc.on("end", () => ok(Buffer.concat(partes))); doc.on("error", mal);

    // encabezado
    doc.lineWidth(0.6).strokeColor("#000").rect(X0, 32, W, 30).stroke();
    ajustado(doc, "FICHA TÉCNICA DE VEHÍCULO", X0 + 10, 32, W / 2, 30, { fuente: "Helvetica-Bold", tam: 11, color: GUINDA });
    ajustado(doc, `${v.regimen.toUpperCase()}  ·  PLACAS ${txt(v.placas)}  ·  ${fechaMx(new Date(v.actualizado || v.cuando).toISOString())}`, X0 + W / 2, 32, W / 2 - 10, 30, { fuente: "Helvetica-Bold", tam: 8, align: "right" });

    let y = titulo(doc, "DATOS DEL VEHÍCULO", 70);
    y = rejilla(doc, [["Placas", v.placas], ["Marca", v.marca], ["Línea / submarca", v.linea], ["Modelo (año)", v.modelo_anio],
      ["Tipo", v.tipo], ["Color", v.color], ["No. de serie (VIN)", v.serie_vin], ["No. de motor", v.no_motor],
      ["No. de inventario", v.no_inventario], ["No. económico", v.no_economico], ["Combustible", v.combustible], ["Régimen", v.regimen]], y);

    y = titulo(doc, v.regimen === "Propio" ? "DOCUMENTACIÓN Y RESGUARDO" : "CONTRATO, DOCUMENTACIÓN Y RESGUARDO", y + 8);
    const contrato = v.regimen === "Propio" ? [] : [[v.regimen === "Arrendado" ? "Arrendadora" : "Comodante", v.arrendadora], ["No. de contrato", v.contrato], ["Vigencia del contrato", fechaMx(v.vigencia_contrato)]];
    y = rejilla(doc, [...contrato, ["Resguardante", v.resguardante], ["Unidad presupuestal / área", v.unidad_presupuestal], ["Ubicación", v.ubicacion],
      ["Tarjeta de circulación", v.tarjeta_circulacion], ["Verificación", v.verificacion], ["Aseguradora", v.aseguradora], ["No. de póliza", v.poliza], ["Vigencia de la póliza", fechaMx(v.vigencia_poliza)]], y);

    y = titulo(doc, "REVISIÓN FÍSICA", y + 8);
    y = rejilla(doc, [["Estado general", v.estado_general], ["Kilometraje", km(v.kilometraje)], ["Nivel de combustible", v.nivel_combustible], ["Llantas", v.llantas],
      ["Cristales", v.cristales], ["Golpes / daños", v.golpes ? "Sí" : "No"]], y, 6);
    // funcionamiento: 4 columnas de "concepto  Sí/No"
    const r = v.revision || {}, wc = W / 4, hc = 13;
    doc.lineWidth(0.5).strokeColor("#9A8F88");
    REVISION.forEach(([k, eti], i) => {
      const x = X0 + (i % 4) * wc, yy = y + Math.floor(i / 4) * hc, val = r[k] || "-";
      doc.rect(x, yy, wc, hc).stroke();
      doc.font("Helvetica").fontSize(6.8).fillColor("#000").text(eti, x + 5, yy + 3.4, { width: wc - 40 });
      doc.font("Helvetica-Bold").fillColor(val === "No" ? "#A11A1A" : val === "Sí" ? "#17703A" : "#666").text(val, x + wc - 34, yy + 3.4, { width: 29, align: "right" });
    });
    y += Math.ceil(REVISION.length / 4) * hc;
    const notas = [v.golpes ? "Golpes: " + txt(v.golpes_desc) : "", v.observaciones ? "Observaciones: " + v.observaciones : ""].filter(Boolean).join("\n");
    if (notas) { doc.rect(X0, y, W, 30).stroke(); ajustado(doc, notas, X0 + 6, y + 2, W - 12, 26, { tam: 7 }); y += 30; }

    // memoria fotográfica: 4 por renglón
    y = titulo(doc, "MEMORIA FOTOGRÁFICA", y + 8) + 6;
    const lista = FOTOS.filter(([k]) => fotos[k]);
    const libre = 792 - 118 - y, filas = Math.max(1, Math.ceil(lista.length / 4));
    const wF = (W - 3 * 8) / 4, hF = Math.min(wF * 0.72, (libre - filas * 14) / filas);
    lista.forEach(([k, eti], i) => {
      const x = X0 + (i % 4) * (wF + 8), yy = y + Math.floor(i / 4) * (hF + 14);
      try { doc.save().rect(x, yy, wF, hF).clip(); doc.image(fotos[k], x, yy, { cover: [wF, hF], align: "center", valign: "center" }); doc.restore(); }
      catch (e) { doc.restore(); doc.rect(x, yy, wF, hF).fill(GRIS); }
      doc.font("Helvetica-Bold").fontSize(6.2).fillColor(GUINDA).text(eti.toUpperCase(), x, yy + hF + 3, { width: wF, align: "center" });
    });

    // firmas
    const yB = 792 - 108, hB = 76, cortes = [X0, X0 + W / 3, X0 + 2 * W / 3, X1];
    doc.lineWidth(0.6).strokeColor("#BFBFBF").rect(X0, yB, W, hB).stroke();
    FIRMAS.forEach(([t, nombre, cargo], k) => {
      const x = cortes[k], w = cortes[k + 1] - x;
      if (k) doc.strokeColor("#BFBFBF").moveTo(x, yB).lineTo(x, yB + hB).stroke();
      doc.font("Helvetica-Bold").fontSize(6).fillColor("#000").text(t, x, yB + 4, { width: w, align: "center" });
      doc.strokeColor("#404040").lineWidth(0.6).moveTo(x + w * 0.18, yB + 46).lineTo(x + w * 0.82, yB + 46).stroke();
      doc.font("Helvetica-Bold").fontSize(5.8).text(nombre, x, yB + 49, { width: w, align: "center" });
      doc.font("Helvetica").fontSize(4.6).text(cargo, x + 6, yB + 58, { width: w - 12, align: "center" });
    });
    doc.end();
  });
}

module.exports = { fichaVehiculoPdf };
