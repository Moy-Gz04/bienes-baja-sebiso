// Vehículos (2026-12-09): padrón de vehículos en su propia base de Neon (vehiculos), con 3 sub-apartados:
// Arrendado, Propio y Comodato. Cada vehículo lleva sus datos, una revisión física (golpes, luces, llantas…) y fotos en Drive.
// Lo usan el perfil moy_aispuro y el rol "vehiculos". Se registra desde server.js con registrarVehiculos(app, ayudas).
const { neon } = require("@neondatabase/serverless");
const { fichaVehiculoPdf } = require("./vehiculo-pdf");

const REGIMENES = ["Arrendado", "Propio", "Comodato"];
// campos de texto: nombre -> largo máximo
const CAMPOS = {
  placas: 20, no_inventario: 30, no_economico: 30, marca: 80, linea: 80, modelo_anio: 4, tipo: 40, color: 60, serie_vin: 40, no_motor: 40,
  combustible: 20, nivel_combustible: 20, arrendadora: 160, contrato: 80, vigencia_contrato: 10, resguardante: 160, unidad_presupuestal: 200,
  ubicacion: 200, tarjeta_circulacion: 20, aseguradora: 120, poliza: 60, vigencia_poliza: 10, verificacion: 20, estado_general: 20,
  llantas: 20, cristales: 20, golpes_desc: 1000, observaciones: 1000,
};
// revisión de funcionamiento: Sí / No
const REVISION = ["luces_delanteras", "luces_traseras", "direccionales", "intermitentes", "claxon", "frenos", "aire", "limpiaparabrisas", "arranque", "refaccion", "herramienta", "extintor"];
// fotos: las 4 primeras obligatorias; "golpes" obligatoria si tiene golpes
const FOTOS = ["frente", "trasera", "izquierdo", "derecho", "tablero", "interior", "golpes"];
const OBLIGATORIAS = ["frente", "trasera", "izquierdo", "derecho"];

function registrarVehiculos(app, { sesion, jwt, SECRETO, subirFotosDrive, bajarImagen, urlDrive, fallo }) {
  const sqlV = neon(process.env.DATABASE_URL_VEHICULOS || (() => { const u = new URL(process.env.DATABASE_URL); u.pathname = "/vehiculos"; return u.href; })());
  sqlV.query(`CREATE TABLE IF NOT EXISTS vehiculos (
    id SERIAL PRIMARY KEY, regimen TEXT NOT NULL CHECK (regimen IN ('Arrendado', 'Propio', 'Comodato')),
    ${Object.keys(CAMPOS).map(k => k + " TEXT").join(", ")},
    kilometraje INT, golpes BOOLEAN NOT NULL DEFAULT false, revision JSONB NOT NULL DEFAULT '{}', fotos JSONB NOT NULL DEFAULT '{}',
    quien TEXT NOT NULL, cuando TIMESTAMPTZ NOT NULL DEFAULT now(), actualizo TEXT, actualizado TIMESTAMPTZ, registro_op TEXT)`)
    .catch(e => console.error("vehiculos:", e.message));

  const acceso = (req, res, next) => (req.usuario.rol === "vehiculos" || req.usuario.usuario === "moy_aispuro") ? next()
    : res.status(403).json({ ok: false, mensaje: "Tu usuario no tiene acceso a Vehículos." });
  const aFront = (v) => { const { registro_op, ...x } = v; return { ...x, cuando: new Date(v.cuando).toISOString(), actualizado: v.actualizado ? new Date(v.actualizado).toISOString() : null,
    fotos_url: Object.fromEntries(Object.entries(v.fotos || {}).map(([k, id]) => [k, urlDrive(id)])) }; };

  // valida y limpia lo que llega del formulario
  function limpiar(d) {
    const x = {};
    for (const [k, max] of Object.entries(CAMPOS)) x[k] = String(d[k] ?? "").trim().slice(0, max) || null;
    if (x.placas) x.placas = x.placas.toUpperCase().replace(/\s+/g, "");
    if (x.serie_vin) x.serie_vin = x.serie_vin.toUpperCase().replace(/\s+/g, "");
    if (x.no_inventario) x.no_inventario = x.no_inventario.toUpperCase().replace(/\s+/g, "");
    const regimen = String(d.regimen || "");
    if (!REGIMENES.includes(regimen)) return { error: "Elige si es Arrendado, Propio o Comodato." };
    if (!x.placas) return { error: "Faltan las placas (si no tiene, escribe S/P)." };
    if (!x.no_inventario) return { error: "Falta el No. de inventario." };
    if (!/^[A-Z0-9/-]{1,30}$/.test(x.no_inventario)) return { error: "El No. de inventario lleva solo números, letras, guion o diagonal." };
    if (!x.marca) return { error: "Falta la marca." };
    if (x.modelo_anio && !/^\d{4}$/.test(x.modelo_anio)) return { error: "El modelo (año) lleva 4 números." };
    const km = String(d.kilometraje ?? "").replace(/[,\s]/g, "");
    if (km && !/^\d{1,7}$/.test(km)) return { error: "El kilometraje lleva solo números." };
    const revision = Object.fromEntries(REVISION.map(k => [k, ["Sí", "No"].includes(d.revision?.[k]) ? d.revision[k] : null]));
    return { regimen, ...x, kilometraje: km ? Number(km) : null, golpes: d.golpes === true || d.golpes === "Sí", revision };
  }
  function fotosValidas(fotos) {
    const out = {};
    for (const k of FOTOS) {
      const f = fotos?.[k]; if (!f) continue;
      const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(f));
      const b = m && Buffer.from(m[1], "base64");
      if (!b || b.length < 2000 || b.length > 4 * 1024 * 1024 || b[0] !== 0xff || b[1] !== 0xd8) return { error: "Alguna foto no es válida." };
      out[k] = b;
    }
    return { fotos: out };
  }
  async function subir(bufs) {   // { tipo: Buffer } -> { tipo: driveId }
    const tipos = Object.keys(bufs); if (!tipos.length) return {};
    const ids = await subirFotosDrive(tipos.map(t => bufs[t]));
    return Object.fromEntries(tipos.map((t, i) => [t, ids[i]]));
  }
  const placasRepetidas = async (placas, id) => placas && placas !== "S/P"
    ? (await sqlV`SELECT id FROM vehiculos WHERE placas = ${placas} AND id <> ${id || 0}`).length > 0 : false;

  const inventarioRepetido = async (inv, id) => (await sqlV`SELECT id FROM vehiculos WHERE no_inventario = ${inv} AND id <> ${id || 0}`).length > 0;

  app.get("/api/vehiculos", sesion, acceso, async (req, res) => {
    try { res.json({ ok: true, vehiculos: (await sqlV`SELECT * FROM vehiculos ORDER BY cuando DESC`).map(aFront) }); }
    catch (e) { fallo(res, e, "No se pudieron cargar los vehículos."); }
  });

  app.post("/api/vehiculos", sesion, acceso, async (req, res) => {
    try {
      const opId = String(req.body?.opId || "").slice(0, 80);
      if (opId) { const [ya] = await sqlV`SELECT * FROM vehiculos WHERE registro_op = ${opId}`; if (ya) return res.json({ ok: true, repetido: true, vehiculo: aFront(ya) }); }
      const v = limpiar(req.body?.datos || {}); if (v.error) return res.status(400).json({ ok: false, mensaje: v.error });
      const f = fotosValidas(req.body?.fotos); if (f.error) return res.status(400).json({ ok: false, mensaje: f.error });
      const faltan = OBLIGATORIAS.filter(k => !f.fotos[k]).concat(v.golpes && !f.fotos.golpes ? ["golpes"] : []);
      if (faltan.length) return res.status(400).json({ ok: false, mensaje: "Faltan fotos: " + faltan.join(", ") + "." });
      if (await placasRepetidas(v.placas)) return res.status(400).json({ ok: false, mensaje: `Ya hay un vehículo con las placas ${v.placas}.` });
      if (await inventarioRepetido(v.no_inventario)) return res.status(400).json({ ok: false, mensaje: `Ya hay un vehículo con el No. de inventario ${v.no_inventario}.` });
      const fotos = await subir(f.fotos);
      const [fila] = await sqlV.query(
        `INSERT INTO vehiculos (regimen, ${Object.keys(CAMPOS).join(", ")}, kilometraje, golpes, revision, fotos, quien, registro_op)
         VALUES (${Array.from({ length: Object.keys(CAMPOS).length + 7 }, (_, i) => "$" + (i + 1)).join(", ")}) RETURNING *`,
        [v.regimen, ...Object.keys(CAMPOS).map(k => v[k]), v.kilometraje, v.golpes, JSON.stringify(v.revision), JSON.stringify(fotos), req.usuario.usuario || "—", opId || null]);
      res.json({ ok: true, vehiculo: aFront(fila) });
    } catch (e) { fallo(res, e, "No se pudo registrar el vehículo."); }
  });

  app.post("/api/vehiculos/:id", sesion, acceso, async (req, res) => {
    try {
      const id = Number(req.params.id) || 0;
      const [prev] = await sqlV`SELECT * FROM vehiculos WHERE id = ${id}`; if (!prev) return res.status(404).json({ ok: false, mensaje: "Ese vehículo ya no existe." });
      const v = limpiar(req.body?.datos || {}); if (v.error) return res.status(400).json({ ok: false, mensaje: v.error });
      const f = fotosValidas(req.body?.fotos); if (f.error) return res.status(400).json({ ok: false, mensaje: f.error });
      const quitar = (Array.isArray(req.body?.quitar) ? req.body.quitar : []).filter(k => FOTOS.includes(k) && !OBLIGATORIAS.includes(k));
      const fotos = { ...(prev.fotos || {}) }; quitar.forEach(k => delete fotos[k]);
      if (v.golpes && !fotos.golpes && !f.fotos.golpes) return res.status(400).json({ ok: false, mensaje: "Falta la foto de los golpes." });
      if (await placasRepetidas(v.placas, id)) return res.status(400).json({ ok: false, mensaje: `Ya hay otro vehículo con las placas ${v.placas}.` });
      if (await inventarioRepetido(v.no_inventario, id)) return res.status(400).json({ ok: false, mensaje: `Ya hay otro vehículo con el No. de inventario ${v.no_inventario}.` });
      Object.assign(fotos, await subir(f.fotos));
      const [fila] = await sqlV.query(
        `UPDATE vehiculos SET regimen = $1, ${Object.keys(CAMPOS).map((k, i) => `${k} = $${i + 2}`).join(", ")},
           kilometraje = $${Object.keys(CAMPOS).length + 2}, golpes = $${Object.keys(CAMPOS).length + 3}, revision = $${Object.keys(CAMPOS).length + 4},
           fotos = $${Object.keys(CAMPOS).length + 5}, actualizo = $${Object.keys(CAMPOS).length + 6}, actualizado = now()
         WHERE id = $${Object.keys(CAMPOS).length + 7} RETURNING *`,
        [v.regimen, ...Object.keys(CAMPOS).map(k => v[k]), v.kilometraje, v.golpes, JSON.stringify(v.revision), JSON.stringify(fotos), req.usuario.usuario || "—", id]);
      cache.delete(id);
      res.json({ ok: true, vehiculo: aFront(fila) });
    } catch (e) { fallo(res, e, "No se pudieron guardar los cambios."); }
  });

  app.post("/api/vehiculos/:id/eliminar", sesion, acceso, async (req, res) => {
    try {
      const id = Number(req.params.id) || 0;
      const r = await sqlV`DELETE FROM vehiculos WHERE id = ${id} RETURNING id`;
      cache.delete(id);
      res.json({ ok: r.length > 0, mensaje: r.length ? undefined : "Ese vehículo ya no existe." });
    } catch (e) { fallo(res, e, "No se pudo eliminar."); }
  });

  // Ficha en PDF: enlace de 5 min (con sesión) y el PDF armado al momento con sus datos y fotos
  const cache = new Map();
  app.get("/api/vehiculos/:id/ficha/enlace", sesion, acceso, (req, res) => {
    const id = Number(req.params.id) || 0;
    res.json({ ok: true, url: `/api/vehiculos/${id}/ficha/pdf?t=${jwt.sign({ proposito: "ficha-veh", id }, SECRETO, { expiresIn: "5m" })}` });
  });
  app.get("/api/vehiculos/:id/ficha/pdf", async (req, res) => {
    let t;
    try { t = jwt.verify(String(req.query.t || ""), SECRETO); } catch (e) { return res.status(401).send("El enlace de la ficha venció. Vuelve a abrirla desde el sistema."); }
    const id = Number(req.params.id) || 0;
    if (t.proposito !== "ficha-veh" || t.id !== id) return res.status(401).send("Enlace no válido.");
    try {
      let pdf = cache.get(id)?.hasta > Date.now() ? cache.get(id).bytes : null;
      if (!pdf) {
        const [v] = await sqlV`SELECT * FROM vehiculos WHERE id = ${id}`;
        if (!v) return res.status(404).send("Ese vehículo ya no existe.");
        const fotos = {};
        await Promise.all(Object.entries(v.fotos || {}).map(async ([k, did]) => { fotos[k] = await bajarImagen(urlDrive(did)).catch(() => null); }));
        pdf = await fichaVehiculoPdf(v, fotos);
        if (cache.size > 60) cache.delete(cache.keys().next().value);
        cache.set(id, { bytes: pdf, hasta: Date.now() + 10 * 60000 });
      }
      res.set({ "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="FICHA_VEHICULO_${id}.pdf"`, "Cache-Control": "no-store" }).send(pdf);
    } catch (e) { console.error("Ficha vehículo", id, e.message); res.status(502).send("No se pudo armar la ficha. Intenta de nuevo en unos segundos."); }
  });
}

module.exports = { registrarVehiculos, REVISION, FOTOS };
