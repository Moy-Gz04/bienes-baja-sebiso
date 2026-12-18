const crypto = require("crypto");
// API del Sistema de Bienes en propuesta de baja (Render). Datos en Neon; PDF de las fichas en Drive (Apps Script).
// El front vive en Netlify y le pasa /api/* a este servidor (netlify.toml), así que todo es mismo origen.
// Variables de entorno: DATABASE_URL, JWT_SECRET, APPS_SCRIPT_FICHAS_URL, APPS_SCRIPT_FICHAS_CLAVE, PORT
// En local, si existe ../public, también sirve el front (node server.js -> http://localhost:4310).
const fs = require("fs");
const path = require("path");
const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { neon } = require("@neondatabase/serverless");
const { fichaPdf } = require("./ficha-pdf");
const { registrarVehiculos } = require("./vehiculos");

// En local lee el .env del proyecto; en Render las variables vienen del panel
const ENV_LOCAL = path.join(__dirname, "..", ".env");
if (fs.existsSync(ENV_LOCAL)) {
  for (const l of fs.readFileSync(ENV_LOCAL, "utf8").split(/\r?\n/)) {
    const i = l.indexOf("=");
    if (i > 0 && !process.env[l.slice(0, i)]) process.env[l.slice(0, i)] = l.slice(i + 1).trim();
  }
}
for (const k of ["DATABASE_URL", "JWT_SECRET"]) if (!process.env[k]) { console.error(`Falta la variable ${k}`); process.exit(1); }

const sql = neon(process.env.DATABASE_URL);
// Bienes para Baja (2026-12-09): base aparte en el mismo proyecto de Neon (DATABASE_URL_PARA_BAJA o la misma URL con la base bienes_para_baja)
const sqlPB = neon(process.env.DATABASE_URL_PARA_BAJA || (() => { const u = new URL(process.env.DATABASE_URL); u.pathname = "/bienes_para_baja"; return u.href; })());
const SECRETO = process.env.JWT_SECRET;
const ESTATUS_VALIDOS = ["Baja definitiva", "Para reaprovechamiento", "Propuesta DIF"];

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);
// las fotos capturadas desde el celular llegan en un cuerpo grande; lo demás, pequeño
const jsonChico = express.json({ limit: "100kb" }), jsonFotos = express.json({ limit: "15mb" });
app.use((req, res, next) => (/^\/api\/(vehiculos(\/\d+)?|para-baja\/(nuevo|editar)|bienes\/[^/]+\/fotos|(mudanza|general)(\/\d+)?|(mudanza|general)\/\d+\/foto\/\w+|resguardos\/\d+\/foto|resguardos\/bien|nuevo)$/.test(req.path) ? jsonFotos : jsonChico)(req, res, next));
app.use((req, res, next) => { res.set("Cache-Control", "no-store"); next(); });

// Fotos tomadas en el sistema para los bienes que no tenían (3 por bien): el archivo vive en Drive, aquí solo su id
sql`CREATE TABLE IF NOT EXISTS fotos_capturadas (
  no_inventario TEXT NOT NULL REFERENCES bienes ON DELETE CASCADE, orden INT NOT NULL CHECK (orden BETWEEN 1 AND 3),
  drive_id TEXT NOT NULL, quien TEXT NOT NULL, cuando TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (no_inventario, orden))`
  .catch(e => console.error("No se pudo preparar fotos_capturadas:", e.message));

// Comprobación física de cada bien: palomita (sí) o equis (no)
sql`CREATE TABLE IF NOT EXISTS comprobaciones (
  no_inventario TEXT PRIMARY KEY REFERENCES bienes ON DELETE CASCADE, valor BOOLEAN NOT NULL, quien TEXT NOT NULL, cuando TIMESTAMPTZ NOT NULL DEFAULT now())`
  .catch(e => console.error("No se pudo preparar comprobaciones:", e.message));

// Bienes dados de alta desde el sistema (rol existencia): quién, cuándo y el id de la operación (para no duplicar reintentos)
sql`ALTER TABLE bienes ADD COLUMN IF NOT EXISTS registrado_por TEXT, ADD COLUMN IF NOT EXISTS registrado_en TIMESTAMPTZ, ADD COLUMN IF NOT EXISTS registro_op TEXT`
  .catch(e => console.error("registro:", e.message));

// Confirmación de existencia física (rol "existencia"): si hay fila, el bien está confirmado
sql`CREATE TABLE IF NOT EXISTS existencias (
  no_inventario TEXT PRIMARY KEY REFERENCES bienes ON DELETE CASCADE, quien TEXT NOT NULL, cuando TIMESTAMPTZ NOT NULL DEFAULT now())`
  .catch(e => console.error("No se pudo preparar existencias:", e.message));

// Bienes agregados por el rol existencia (2026-11-20): lista independiente, NO se mezcla con los 1,073 confirmados
sql`CREATE TABLE IF NOT EXISTS bienes_nuevos (
  no_inventario TEXT PRIMARY KEY, descripcion TEXT, marca TEXT, modelo TEXT, serie TEXT, material TEXT, color TEXT, ubicacion TEXT, unidad_presupuestal TEXT, adscripcion TEXT,
  estado_fisico TEXT, caracteristicas TEXT, clasificacion TEXT NOT NULL DEFAULT 'Baja definitiva', foto_ids TEXT[] NOT NULL DEFAULT '{}',
  quien TEXT NOT NULL, cuando TIMESTAMPTZ NOT NULL DEFAULT now(), registro_op TEXT)`.then(() => sql`CREATE SEQUENCE IF NOT EXISTS bienes_nuevos_consecutivo`)
  // 2026-11-26: origen 'alta' = registrados por el rol alta con su No. de inventario real (lista aparte, no la ve existencia)
  .then(() => sql`ALTER TABLE bienes_nuevos ADD COLUMN IF NOT EXISTS origen TEXT NOT NULL DEFAULT 'existencia'`).catch(e => console.error("bienes_nuevos:", e.message));
// Bienes sin inventario: el sistema les asigna un consecutivo SI-0001, SI-0002… (va como No. de inventario en la ficha)

// Fichas escaneadas con firma: si bienes.pdf_drive_id coincide con drive_id, la ficha vigente es la firmada
// ficha_pendiente: la ficha de Drive quedó vieja; mientras se resube, el sistema la arma al momento desde la BD
sql`ALTER TABLE bienes ADD COLUMN IF NOT EXISTS ficha_pendiente BOOLEAN NOT NULL DEFAULT false`.catch(e => console.error("ficha_pendiente:", e.message));
// Fichas ya entregadas juntas en los PDF "FICHAS NUEVAS": el monitor pinta su casilla en verde
sql`CREATE TABLE IF NOT EXISTS fichas_en_pdf (no_inventario TEXT PRIMARY KEY, lote TEXT, cuando TIMESTAMPTZ NOT NULL DEFAULT now())`.catch(e => console.error("fichas_en_pdf:", e.message));
sql`CREATE TABLE IF NOT EXISTS fichas_firmadas (no_inventario TEXT PRIMARY KEY, drive_id TEXT NOT NULL)`
  .catch(e => console.error("fichas_firmadas:", e.message));

sql`CREATE TABLE IF NOT EXISTS fotos_drive (nombre TEXT PRIMARY KEY, drive_id TEXT NOT NULL, cuando TIMESTAMPTZ NOT NULL DEFAULT now())`
  .catch(e => console.error("fotos_drive:", e.message));

// Datos de la ficha completados en el sistema (cargar_db.js no toca esta tabla): se ponen por encima de los de origen
sql`CREATE TABLE IF NOT EXISTS ficha_capturas (
  no_inventario TEXT PRIMARY KEY REFERENCES bienes ON DELETE CASCADE, datos JSONB NOT NULL DEFAULT '{}', quien TEXT NOT NULL, cuando TIMESTAMPTZ NOT NULL DEFAULT now())`
  .catch(e => console.error("No se pudo preparar ficha_capturas:", e.message));
const CAMPOS_FICHA = ["estado_fisico", "descripcion", "marca", "modelo", "serie", "material", "color", "agrupados", "organo_superior", "unidad_presupuestal",
  "adscripcion", "ubicacion", "fecha_adquisicion", "moi", "cog", "clave_armonizada", "resguardo", "estatus_contable"];

sql`CREATE TABLE IF NOT EXISTS captura_omitida (
  no_inventario TEXT PRIMARY KEY REFERENCES bienes ON DELETE CASCADE, quien TEXT NOT NULL, cuando TIMESTAMPTZ NOT NULL DEFAULT now())`
  .catch(e => console.error("No se pudo preparar captura_omitida:", e.message));

// rol "captura": solo ve los bienes sin fotos y solo puede tomarlas
sql`ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS rol TEXT NOT NULL DEFAULT 'completo'`.catch(e => console.error("rol:", e.message));

const fallo = (res, e, mensaje) => { console.error(mensaje, e); res.status(500).json({ ok: false, mensaje }); };

app.get("/api/salud", (req, res) => res.json({ ok: true, roles: ["mudanza-por-unidad", "resguardos", "existencia", "monitor", "entrega"], version: "mudanza-empate-2026-12-03" }));

// ── Inicio de sesión (con freno a intentos repetidos por IP)
const intentos = new Map();
app.post("/api/auth/login", async (req, res) => {
  // El freno cuenta solo fallos por IP + usuario (varios equipos en la misma red/NAT no se bloquean entre sí)
  const ahora = Date.now(), ip = req.ip + "|" + String(req.body?.usuario || "").trim().toLowerCase();
  const reg = (intentos.get(ip) || []).filter(t => ahora - t < 15 * 60000);
  if (reg.length >= 20) return res.status(429).json({ error: "Demasiados intentos. Espera unos minutos." });
  try {
    const usuario = String(req.body?.usuario || "").trim();
    const [u] = await sql`SELECT id, usuario, password_hash, area, rol, unidad FROM usuarios WHERE usuario = ${usuario}`;
    if (!u || !bcrypt.compareSync(String(req.body?.password || ""), u.password_hash)) {
      intentos.set(ip, [...reg, ahora]);
      return res.status(401).json({ error: "Usuario o contraseña incorrectos" });
    }
    intentos.delete(ip);
    if (u.rol === "mudanza") return res.status(403).json({ error: "El acceso a Inventario - Mudanza está cerrado." });
    res.json({ token: jwt.sign({ id: u.id, usuario: u.usuario, area: u.area, rol: u.rol, ...(u.unidad ? { unidad: u.unidad } : {}) }, SECRETO, { expiresIn: ["existencia", "alta", "para-baja"].includes(u.rol) ? "30d" : "8h" }), area: u.area, rol: u.rol });
  } catch (e) { fallo(res, e, "No se pudo iniciar sesión."); }
});

function sesion(req, res, next) {
  try {
    req.usuario = jwt.verify(String(req.headers.authorization || "").replace(/^Bearer\s+/i, ""), SECRETO);
    if (req.usuario.proposito) throw new Error("token de otro tipo");
    req.soloCaptura = req.usuario.rol === "captura";
    req.soloComprobar = req.usuario.rol === "comprobar";   // solo ve Propuesta DIF y marca palomita / equis
    req.soloMudanza = req.usuario.rol === "mudanza";       // solo entra a Inventario · Mudanza y solo de su unidad presupuestal
    if (req.soloMudanza) return res.status(403).json({ ok: false, mensaje: "El acceso a Inventario - Mudanza está cerrado." });
    // rol "general": solo el apartado Captura general (todas las unidades)
    if (req.usuario.rol === "general" && !/^\/api\/general(\/|$)/.test(req.path)) return res.status(403).json({ ok: false, mensaje: "Tu usuario solo tiene acceso a Captura general." });
    // rol "existencia": solo consulta bienes, ve su ficha y confirma su existencia (trabaja sin internet: sesión de 30 días)
    // rol "alta": registra bienes nuevos con su No. de inventario; usa la misma pantalla que existencia pero solo ve lo que se registra ahí
    req.soloAlta = req.usuario.rol === "alta";
    if (req.soloAlta && !(req.path === "/api/bienes" || req.path === "/api/nuevo" || /^\/api\/ficha\/[A-Za-z0-9-]+\/(enlace|estado)$/.test(req.path)))
      return res.status(403).json({ ok: false, mensaje: "Tu usuario solo registra bienes nuevos." });
    // rol "vehiculos": solo el apartado Vehículos
    if (req.usuario.rol === "vehiculos" && !/^\/api\/vehiculos(\/|$)/.test(req.path)) return res.status(403).json({ ok: false, mensaje: "Tu usuario solo tiene acceso a Vehículos." });
    // rol "para-baja": solo su apartado Bienes para Baja (base aparte)
    if (req.usuario.rol === "para-baja" && !/^\/api\/para-baja\//.test(req.path)) return res.status(403).json({ ok: false, mensaje: "Tu usuario solo tiene acceso a Bienes para Baja." });
    req.soloExistencia = req.usuario.rol === "existencia" || req.soloAlta;
    if (req.soloExistencia && !(req.path === "/api/bienes" || req.path === "/api/existencia" || req.path === "/api/clasificacion" || req.path === "/api/nuevo" || req.path === "/api/monitor-existencias" || /^\/api\/ficha\/[A-Za-z0-9-]+\/(enlace|estado)$/.test(req.path)))
      return res.status(403).json({ ok: false, mensaje: "Tu usuario solo consulta bienes y confirma su existencia." });
    // rol "entrega": solo su mini sistema
    if (req.usuario.rol === "entrega" && !(req.path === "/api/entregas" || req.path === "/api/entregas/recientes" || req.path === "/api/entregas/bitacora" || req.path === "/api/entrega" || /^\/api\/ficha\/\d+\/(enlace|estado)$/.test(req.path))) return res.status(403).json({ ok: false, mensaje: "Tu usuario solo tiene acceso a Entrega." });
    // rol "monitor": solo ve en tiempo real las existencias confirmadas
    if (req.usuario.rol === "monitor" && !(req.path === "/api/monitor-existencias" || /^\/api\/ficha\/\d+\/(enlace|estado)$/.test(req.path))) return res.status(403).json({ ok: false, mensaje: "Tu usuario solo consulta el monitor de existencias." });
    if (req.usuario.rol === "resguardos" && !/^\/api\/resguardos(\/|$)/.test(req.path)) return res.status(403).json({ ok: false, mensaje: "Tu usuario solo tiene acceso a Resguardos." });
    next();
  } catch (e) { res.status(401).json({ ok: false, mensaje: "Tu sesión venció. Vuelve a iniciar sesión." }); }
}

// ── Bienes con sus fotos y el estatus capturado
app.get("/api/bienes", sesion, async (req, res) => {
  try {
    if (req.soloAlta) {   // solo sus registros (empieza vacío)
      const agregados = await sql`SELECT * FROM bienes_nuevos WHERE origen = 'alta' ORDER BY cuando DESC`;
      return res.json({ ok: true, rol: "existencia", alta: true, bienes: agregados.map(({ foto_ids, quien, cuando, registro_op, origen, ...a }) => ({ ...a, moi: 0, independiente: true, registrado_por: quien, registrado_en: new Date(cuando).toISOString(),
        fotos: (foto_ids || []).map(id => `https://lh3.googleusercontent.com/d/${id}=w1400`), clasificacion_bien: a.clasificacion, existencia: null, tiene_pdf: true, puede_capturar_fotos: false, avisos: [], filas: [] })) });
    }
    const filas = await sql`
      SELECT b.*, to_char(b.fecha_adquisicion, 'YYYY-MM-DD') AS fecha_adquisicion, to_char(b.revisado_en, 'YYYY-MM-DD') AS revisado_en,
        COALESCE((SELECT array_agg(COALESCE('https://lh3.googleusercontent.com/d/' || d.drive_id || '=w1400', f.ruta || '?v=20261104') ORDER BY f.orden) FROM fotos f LEFT JOIN fotos_drive d ON d.nombre = substring(f.ruta from '[^/]+$') WHERE f.no_inventario = b.no_inventario), '{}') AS fotos,
        k.valor AS comp_valor, k.quien AS comp_quien, to_char(k.cuando, 'YYYY-MM-DD HH24:MI') AS comp_cuando,
        e.clasificacion AS capturado, e.quien AS capturo, e.cuando AS capturado_en,
        (SELECT count(*) FROM fotos_capturadas c WHERE c.no_inventario = b.no_inventario)::int AS n_capturadas,
        (SELECT max(c.quien || '|' || to_char(c.cuando, 'YYYY-MM-DD')) FROM fotos_capturadas c WHERE c.no_inventario = b.no_inventario) AS foto_captura,
        fc.datos AS fc_datos, fc.quien AS fc_quien, to_char(fc.cuando, 'YYYY-MM-DD HH24:MI') AS fc_cuando,
        EXISTS (SELECT 1 FROM captura_omitida o WHERE o.no_inventario = b.no_inventario) AS captura_omitida,
        (SELECT x.quien || '|' || to_char(x.cuando AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD HH24:MI') FROM existencias x WHERE x.no_inventario = b.no_inventario) AS existencia
      FROM bienes b LEFT JOIN estatus_capturas e USING (no_inventario) LEFT JOIN comprobaciones k USING (no_inventario) LEFT JOIN ficha_capturas fc USING (no_inventario)
      ORDER BY length(b.no_inventario), b.no_inventario`;
    const tf = jwt.sign({ proposito: "fotos" }, SECRETO, { expiresIn: "8h" });
    const bienes = filas.map(({ fc_datos, fc_quien, fc_cuando, ...f }) => ({ ...f, ...(fc_datos || {}),
      datos_completados: fc_quien ? { quien: fc_quien, cuando: fc_cuando, campos: Object.keys(fc_datos || {}) } : null,
      ficha_generando: generacion.get(f.no_inventario) || null })).map(({ capturado, capturo, capturado_en, reviso, ficha_previa, origen, pdf, pdf_drive_id, actualizado, n_capturadas, foto_captura, comp_valor, comp_quien, comp_cuando, ...b }) => ({
      comprobado: comp_valor === null || comp_valor === undefined ? null : { valor: comp_valor, quien: comp_quien, cuando: comp_cuando },
      ...b, "revisó": reviso,
      // sin fotos de origen: se usan las tomadas en el sistema
      fotos: b.fotos.length ? b.fotos : Array.from({ length: n_capturadas }, (_, i) => `api/foto/${b.no_inventario}/${i + 1}?t=${tf}`),
      fotos_capturadas: !b.fotos.length && n_capturadas > 0 ? { quien: foto_captura.split("|")[0], cuando: foto_captura.split("|")[1] } : null,
      puede_capturar_fotos: !b.fotos.length, ficha: ficha_previa, filas: origen, moi: Number(b.moi) || 0,
      tiene_pdf: !!(pdf_drive_id || pdf || b.ficha_pendiente), pdf_en_drive: !!pdf_drive_id && !b.ficha_pendiente,
      clasificacion: capturado || b.clasificacion,
      estatus_capturado: capturado ? { clasificacion: capturado, quien: capturo, cuando: new Date(capturado_en).toISOString() } : null,
    }));
    if (req.soloExistencia) {
      const CAMPOS = ["no_inventario", "descripcion", "marca", "modelo", "serie", "material", "color", "ubicacion", "edificio", "unidad_presupuestal", "adscripcion", "organo_superior",
        "clave_armonizada", "cog", "moi", "fecha_adquisicion", "estado_fisico", "estado_ficha", "condicion_foto", "caracteristicas", "folio_fiscal", "propuesta_dif", "fotos", "tiene_pdf", "ficha", "clasificacion", "registrado_por"];
      // 2026-11-20: solo los 1,073 con existencia confirmada + la lista independiente de agregados
      const agregados = await sql`SELECT * FROM bienes_nuevos WHERE origen = 'existencia' ORDER BY cuando DESC`;
      return res.json({ ok: true, rol: "existencia", bienes: bienes.filter(b => b.existencia).map(b => {
        const x = Object.fromEntries(CAMPOS.map(k => [k, b[k]]));
        const [quien, cuando] = b.existencia.split("|");
        return { ...x, nuevo: !!b.registrado_por, registrado_en: b.registrado_en ? new Date(b.registrado_en).toISOString() : null, clasificacion_bien: b.clasificacion, existencia: { quien, cuando }, clasificacion: b.clasificacion, puede_capturar_fotos: false, avisos: [], filas: [] };
      }).concat(agregados.map(({ foto_ids, quien, cuando, registro_op, origen, ...a }) => ({ ...a, moi: 0, independiente: true, registrado_por: quien, registrado_en: new Date(cuando).toISOString(),
        fotos: (foto_ids || []).map(id => `https://lh3.googleusercontent.com/d/${id}=w1400`), clasificacion_bien: a.clasificacion, existencia: null, tiene_pdf: true, puede_capturar_fotos: false, avisos: [], filas: [] }))) });
    }
    if (req.soloComprobar) {
      const grupo = (k) => !k ? "Por comprobar" : k.valor ? "Comprobado" : "No comprobado";
      return res.json({ ok: true, rol: "comprobar", bienes: bienes.filter(b => b.clasificacion === "Propuesta DIF")
        .map(b => ({ ...b, clasificacion: grupo(b.comprobado), puede_capturar_fotos: false, avisos: [], filas: [] })) });
    }
    if (req.soloCaptura) {
      // solo lo necesario para identificar el bien y fotografiarlo
      const CAMPOS = ["no_inventario", "descripcion", "marca", "modelo", "serie", "material", "color", "ubicacion", "edificio", "unidad_presupuestal", "adscripcion", "fotos", "fotos_capturadas", "puede_capturar_fotos"];
      return res.json({ ok: true, rol: "captura", bienes: bienes.filter(b => b.puede_capturar_fotos).map(b => Object.fromEntries(CAMPOS.map(k => [k, b[k]]))).map(b => ({ ...b, clasificacion: b.fotos_capturadas ? "Fotos tomadas" : "Faltan fotos", avisos: [], filas: [] })) });
    }
    res.json({ ok: true, bienes });
  } catch (e) { fallo(res, e, "No se pudieron cargar los bienes."); }
});

// ── Captura del estatus de un bien "Pendiente de estatus" (null = regresarlo a pendiente)
app.post("/api/estatus", sesion, async (req, res) => {
  if (req.soloCaptura || req.soloComprobar) return res.status(403).json({ ok: false, mensaje: "Tu usuario solo captura fotos." });
  try {
    const inv = String(req.body?.no_inventario || "");
    const [b] = await sql`SELECT pendiente FROM bienes WHERE no_inventario = ${inv}`;
    if (!b || !b.pendiente) return res.status(400).json({ ok: false, mensaje: "Ese bien no está pendiente de estatus." });
    const valor = req.body?.clasificacion;
    if (valor === null) {
      await sql`DELETE FROM estatus_capturas WHERE no_inventario = ${inv}`;
      return res.json({ ok: true, estatus: null });
    }
    if (!ESTATUS_VALIDOS.includes(valor)) return res.status(400).json({ ok: false, mensaje: "Elige Baja definitiva, Reaprovechamiento o Propuesta DIF." });
    const [e] = await sql`INSERT INTO estatus_capturas (no_inventario, clasificacion, quien) VALUES (${inv}, ${valor}, ${req.usuario.usuario || "—"})
      ON CONFLICT (no_inventario) DO UPDATE SET clasificacion = EXCLUDED.clasificacion, quien = EXCLUDED.quien, cuando = now()
      RETURNING clasificacion, quien, cuando`;
    res.json({ ok: true, estatus: { ...e, cuando: new Date(e.cuando).toISOString() } });
  } catch (e) { fallo(res, e, "No se pudo guardar el estatus."); }
});

// ── Marcar un bien como comprobado (true = palomita, false = equis, null = quitar la marca)
app.post("/api/comprobado", sesion, async (req, res) => {
  if (req.soloCaptura) return res.status(403).json({ ok: false, mensaje: "Tu usuario solo captura fotos." });
  try {
    const inv = String(req.body?.no_inventario || ""), valor = req.body?.valor;
    const [b] = await sql`SELECT COALESCE(e.clasificacion, b.clasificacion) AS c FROM bienes b LEFT JOIN estatus_capturas e USING (no_inventario) WHERE b.no_inventario = ${inv}`;
    if (req.soloComprobar && b && b.c !== "Propuesta DIF") return res.status(403).json({ ok: false, mensaje: "Ese bien no está en Propuesta DIF." });
    if (!b) return res.status(404).json({ ok: false, mensaje: "Ese bien no existe." });
    if (valor === null) { await sql`DELETE FROM comprobaciones WHERE no_inventario = ${inv}`; return res.json({ ok: true, comprobado: null }); }
    if (typeof valor !== "boolean") return res.status(400).json({ ok: false, mensaje: "Marca palomita o equis." });
    const [k] = await sql`INSERT INTO comprobaciones (no_inventario, valor, quien) VALUES (${inv}, ${valor}, ${req.usuario.usuario || "—"})
      ON CONFLICT (no_inventario) DO UPDATE SET valor = EXCLUDED.valor, quien = EXCLUDED.quien, cuando = now()
      RETURNING valor, quien, to_char(cuando, 'YYYY-MM-DD HH24:MI') AS cuando`;
    res.json({ ok: true, comprobado: k });
  } catch (e) { fallo(res, e, "No se pudo guardar la comprobación."); }
});

// ── Confirmar existencia (confirmado = true) o regresarlo a "Por confirmar" (false). Llega también desde la cola sin internet
// con la hora en que se hizo en el equipo (cuando); se respeta esa hora si es razonable.
app.post("/api/existencia", sesion, async (req, res) => {
  if (!req.soloExistencia && req.usuario.rol !== "completo") return res.status(403).json({ ok: false, mensaje: "Tu usuario no confirma existencias." });
  try {
    const inv = String(req.body?.no_inventario || ""), conf = req.body?.confirmado;
    if (typeof conf !== "boolean") return res.status(400).json({ ok: false, mensaje: "Indica si se confirma o se regresa." });
    const [b] = await sql`SELECT 1 FROM bienes WHERE no_inventario = ${inv}`;
    if (!b) return res.status(404).json({ ok: false, mensaje: `El bien ${inv} ya no existe en el sistema.` });
    if (!conf) { await sql`DELETE FROM existencias WHERE no_inventario = ${inv}`; return res.json({ ok: true, existencia: null }); }
    let cuando = new Date(req.body?.cuando || Date.now());
    if (isNaN(cuando) || cuando > new Date(Date.now() + 5 * 60000) || cuando < new Date(Date.now() - 60 * 86400000)) cuando = new Date();
    const [x] = await sql`INSERT INTO existencias (no_inventario, quien, cuando) VALUES (${inv}, ${req.usuario.usuario || "—"}, ${cuando.toISOString()})
      ON CONFLICT (no_inventario) DO UPDATE SET quien = EXCLUDED.quien, cuando = EXCLUDED.cuando
      RETURNING quien, to_char(cuando AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD HH24:MI') AS cuando`;
    res.json({ ok: true, existencia: x });
  } catch (e) { fallo(res, e, "No se pudo guardar la confirmación."); }
});

// ── Entrega (rol "entrega"): mini sistema aparte. Sobre los bienes con existencia confirmada se marca "Entregado".
sql`CREATE TABLE IF NOT EXISTS entregas (no_inventario TEXT PRIMARY KEY REFERENCES bienes ON DELETE CASCADE, quien TEXT NOT NULL, cuando TIMESTAMPTZ NOT NULL DEFAULT now())`
  .then(() => sql`CREATE TABLE IF NOT EXISTS entrega_bitacora (id SERIAL PRIMARY KEY, no_inventario TEXT NOT NULL, accion TEXT NOT NULL, quien TEXT NOT NULL, cuando TIMESTAMPTZ NOT NULL DEFAULT now(), detalle TEXT)`)
  // primera vez: las entregas ya hechas entran a la bitácora con su usuario y hora
  .then(() => sql`INSERT INTO entrega_bitacora (no_inventario, accion, quien, cuando) SELECT no_inventario, 'entrega', quien, cuando FROM entregas WHERE NOT EXISTS (SELECT 1 FROM entrega_bitacora)`)
  .catch(e => console.error("No se pudo preparar entregas:", e.message));
// Bitácora: cada acción (entrega / regreso) con quién y cuándo, y resumen por usuario
app.get("/api/entregas/bitacora", sesion, async (req, res) => {
  if (!["entrega", "completo"].includes(req.usuario.rol)) return res.status(403).json({ ok: false, mensaje: "Tu usuario no ve Entrega." });
  try {
    const acciones = await sql`
      SELECT k.no_inventario, k.accion, k.quien, k.detalle, b.descripcion,
        to_char(k.cuando AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD HH24:MI:SS') AS cuando
      FROM entrega_bitacora k LEFT JOIN bienes b USING (no_inventario) ORDER BY k.cuando DESC, k.id DESC LIMIT 2000`;
    const usuarios = await sql`
      SELECT quien,
        count(*) FILTER (WHERE accion = 'entrega')::int AS entregas,
        count(*) FILTER (WHERE accion = 'regreso')::int AS regresos,
        count(*) FILTER (WHERE accion = 'entrega' AND (cuando AT TIME ZONE 'America/Mexico_City')::date = (now() AT TIME ZONE 'America/Mexico_City')::date)::int AS hoy,
        (SELECT count(*) FROM entregas n WHERE n.quien = k.quien)::int AS vigentes
      FROM entrega_bitacora k GROUP BY quien ORDER BY entregas DESC`;
    res.set("Cache-Control", "no-store").json({ ok: true, acciones, usuarios });
  } catch (e) { fallo(res, e, "No se pudo cargar la bitácora."); }
});
app.get("/api/entregas", sesion, async (req, res) => {
  if (!["entrega", "completo"].includes(req.usuario.rol)) return res.status(403).json({ ok: false, mensaje: "Tu usuario no ve Entrega." });
  try {
    const filas = await sql`
      SELECT b.no_inventario, b.descripcion, b.marca, b.modelo, b.serie, b.estado_fisico, b.adscripcion, b.unidad_presupuestal, b.ubicacion, b.edificio, b.color, b.material, COALESCE(e.clasificacion, b.clasificacion) AS clasificacion,
        COALESCE((SELECT array_agg(COALESCE('https://lh3.googleusercontent.com/d/' || d.drive_id || '=w1400', f.ruta || '?v=20261104') ORDER BY f.orden) FROM fotos f LEFT JOIN fotos_drive d ON d.nombre = substring(f.ruta from '[^/]+$') WHERE f.no_inventario = b.no_inventario), '{}') AS fotos,
        (SELECT count(*) FROM fotos_capturadas c WHERE c.no_inventario = b.no_inventario)::int AS n_capturadas,
        n.quien AS entregado_por, to_char(n.cuando AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD HH24:MI') AS entregado_en
      FROM existencias x JOIN bienes b USING (no_inventario) LEFT JOIN estatus_capturas e USING (no_inventario) LEFT JOIN entregas n USING (no_inventario)
      ORDER BY b.no_inventario`;
    const tf = jwt.sign({ proposito: "fotos" }, SECRETO, { expiresIn: "8h" });
    res.json({ ok: true, bienes: filas.map(({ n_capturadas, ...f }) => ({ ...f, fotos: f.fotos.length ? f.fotos : Array.from({ length: n_capturadas }, (_, i) => `api/foto/${f.no_inventario}/${i + 1}?t=${tf}`), entregado: !!f.entregado_por })) });
  } catch (e) { fallo(res, e, "No se pudo cargar Entrega."); }
});
// Monitor en vivo (cada 3 s): solo las últimas entregas, consulta ligera
app.get("/api/entregas/recientes", sesion, async (req, res) => {
  if (!["entrega", "completo"].includes(req.usuario.rol)) return res.status(403).json({ ok: false, mensaje: "Tu usuario no ve Entrega." });
  try {
    const filas = await sql`
      SELECT n.no_inventario, b.descripcion, n.quien,
        to_char(n.cuando AT TIME ZONE 'America/Mexico_City', 'HH24:MI:SS') AS hora,
        to_char(n.cuando AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD') AS fecha,
        (SELECT count(*) FROM entregas WHERE (cuando AT TIME ZONE 'America/Mexico_City')::date = (now() AT TIME ZONE 'America/Mexico_City')::date)::int AS hoy
      FROM entregas n JOIN bienes b USING (no_inventario) ORDER BY n.cuando DESC LIMIT 8`;
    res.json({ ok: true, hoy: filas[0]?.hoy || 0, recientes: filas.map(({ hoy, ...f }) => f) });
  } catch (e) { fallo(res, e, "No se pudo leer el monitor."); }
});
app.post("/api/entrega", sesion, async (req, res) => {
  if (!["entrega", "completo"].includes(req.usuario.rol)) return res.status(403).json({ ok: false, mensaje: "Tu usuario no registra entregas." });
  try {
    const inv = String(req.body?.no_inventario || "").trim(), ent = req.body?.entregado;
    if (typeof ent !== "boolean") return res.status(400).json({ ok: false, mensaje: "Indica si se entrega o se regresa." });
    const [x] = await sql`SELECT 1 FROM existencias WHERE no_inventario = ${inv}`;
    if (!x) return res.status(404).json({ ok: false, mensaje: `El bien ${inv} no tiene la existencia confirmada.` });
    const yo = req.usuario.usuario || "—";
    if (!ent) {
      const [d] = await sql`DELETE FROM entregas WHERE no_inventario = ${inv} RETURNING quien, to_char(cuando AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD HH24:MI') AS cuando`;
      if (d) await sql`INSERT INTO entrega_bitacora (no_inventario, accion, quien, detalle) VALUES (${inv}, 'regreso', ${yo}, ${"Lo había entregado " + d.quien + " el " + d.cuando})`;
      return res.json({ ok: true, entregado: false });
    }
    const [n] = await sql`INSERT INTO entregas (no_inventario, quien) VALUES (${inv}, ${yo}) ON CONFLICT (no_inventario) DO NOTHING RETURNING 1`;
    if (n) await sql`INSERT INTO entrega_bitacora (no_inventario, accion, quien) VALUES (${inv}, 'entrega', ${yo})`;
    res.json({ ok: true, entregado: true });
  } catch (e) { fallo(res, e, "No se pudo guardar la entrega."); }
});

// ── Monitor en tiempo real de las existencias confirmadas (rol monitor o completo); la ventana consulta cada pocos segundos.
app.get("/api/monitor-existencias", sesion, async (req, res) => {
  if (!["monitor", "completo", "existencia"].includes(req.usuario.rol)) return res.status(403).json({ ok: false, mensaje: "Tu usuario no ve el monitor." });
  try {
    const filas = await sql`
      SELECT x.no_inventario, x.quien, x.cuando, b.descripcion, b.marca, b.modelo, b.serie, b.estado_fisico, b.registrado_por IS NOT NULL AS nuevo, b.pdf_drive_id IS NOT NULL AS tiene_ficha, (ff.drive_id IS NOT NULL AND ff.drive_id = b.pdf_drive_id) AS firmada, (fp.no_inventario IS NOT NULL) AS en_pdf,
        COALESCE(e.clasificacion, b.clasificacion) AS clasificacion,
        to_char(x.cuando AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD HH24:MI:SS') AS hora
      FROM existencias x JOIN bienes b USING (no_inventario) LEFT JOIN estatus_capturas e USING (no_inventario) LEFT JOIN fichas_firmadas ff USING (no_inventario) LEFT JOIN fichas_en_pdf fp USING (no_inventario)
      ORDER BY x.cuando DESC`;
    const [t] = await sql`SELECT count(*)::int AS total FROM bienes`;
    // confirmados sin ficha: se genera sola (de 3 en 3 para no saturar Drive)
    filas.filter(f => !f.tiene_ficha && !generacion.has(f.no_inventario)).slice(0, 3).forEach(f => programarFicha(f.no_inventario));
    res.set("Cache-Control", "no-store").json({ ok: true, total: t.total, confirmados: filas.map(f => ({ ...f, cuando: new Date(f.cuando).toISOString(), ficha_generando: generacion.get(f.no_inventario)?.estado === "generando" })) });
  } catch (e) { fallo(res, e, "No se pudo cargar el monitor."); }
});

// ── Cambiar la clasificación entre Baja definitiva y Para reaprovechamiento (rol existencia o completo).
// Se guarda en estatus_capturas, que manda sobre bienes.clasificacion. También llega desde la cola sin internet.
const CAMBIABLES = ["Baja definitiva", "Para reaprovechamiento"];
app.post("/api/clasificacion", sesion, async (req, res) => {
  if (!req.soloExistencia && req.usuario.rol !== "completo") return res.status(403).json({ ok: false, mensaje: "Tu usuario no cambia la clasificación." });
  try {
    const inv = String(req.body?.no_inventario || ""), valor = req.body?.clasificacion;
    if (!CAMBIABLES.includes(valor)) return res.status(400).json({ ok: false, mensaje: "Solo se cambia entre Baja definitiva y Reaprovechamiento." });
    const [b] = await sql`SELECT COALESCE(e.clasificacion, b.clasificacion) AS c FROM bienes b LEFT JOIN estatus_capturas e USING (no_inventario) WHERE b.no_inventario = ${inv}`;
    if (!b) return res.status(404).json({ ok: false, mensaje: `El bien ${inv} ya no existe en el sistema.` });
    if (!CAMBIABLES.includes(b.c)) return res.status(409).json({ ok: false, mensaje: `El bien ${inv} está en ${b.c}; solo se cambian Baja definitiva y Reaprovechamiento.` });
    const [e] = await sql`INSERT INTO estatus_capturas (no_inventario, clasificacion, quien) VALUES (${inv}, ${valor}, ${req.usuario.usuario || "—"})
      ON CONFLICT (no_inventario) DO UPDATE SET clasificacion = EXCLUDED.clasificacion, quien = EXCLUDED.quien, cuando = now()
      RETURNING clasificacion, quien`;
    res.json({ ok: true, clasificacion: e.clasificacion });
  } catch (e) { fallo(res, e, "No se pudo cambiar la clasificación."); }
});

// ── Registrar un bien nuevo (rol existencia). Estado físico y las 3 fotos obligatorios. Queda con su existencia confirmada.
// Llega también desde la cola sin internet: si ya existe con el mismo opId se responde ok (reintento).
app.post("/api/nuevo", sesion, async (req, res) => {
  if (!req.soloExistencia && req.usuario.rol !== "completo") return res.status(403).json({ ok: false, mensaje: "Tu usuario no registra bienes." });
  try {
    const d = req.body?.datos || {}, opId = String(req.body?.opId || "").slice(0, 80);
    const t = (k, max = 300) => String(d[k] ?? "").trim().slice(0, max) || null;
    if (!t("descripcion")) return res.status(400).json({ ok: false, mensaje: "Falta la descripción." });
    if (!["Bueno", "Regular", "Malo", "Inservible"].includes(t("estado_fisico", 40))) return res.status(400).json({ ok: false, mensaje: "Falta el estado físico." });
    // 2026-11-21: sin No. de inventario; el consecutivo se asigna al guardar. Reintento sin internet (mismo opId) = ok
    if (opId) { const [ya] = await sql`SELECT no_inventario FROM bienes_nuevos WHERE registro_op = ${opId}`; if (ya) return res.json({ ok: true, repetido: true, no_inventario: ya.no_inventario }); }
    const fotos = (Array.isArray(req.body?.fotos) ? req.body.fotos : []).filter(Boolean).slice(0, 3);
    if (fotos.length < 3) return res.status(400).json({ ok: false, mensaje: "Faltan fotos: se necesitan las 3." });
    const bytes = fotos.map(f => { const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(f)); return m ? Buffer.from(m[1], "base64") : null; });
    if (bytes.some(x => !x || x.length < 2000 || x.length > 4 * 1024 * 1024 || x[0] !== 0xff || x[1] !== 0xd8)) return res.status(400).json({ ok: false, mensaje: "Alguna foto no es válida." });
    const quien = req.usuario.usuario || "—";
    // rol alta: trae su No. de inventario (no debe existir ya) y elige Baja definitiva o Reaprovechamiento
    let inv = null, clas = "Baja definitiva";
    if (req.soloAlta) {
      inv = String(d.no_inventario ?? "").trim().toUpperCase().replace(/\s+/g, "");
      if (!/^[A-Z0-9-]{1,30}$/.test(inv)) return res.status(400).json({ ok: false, mensaje: "Falta el No. de inventario (solo números, letras y guion)." });
      // 2026-11-26: estatus automático (Baja definitiva) y si el No. ya existe se reescribe con lo nuevo
      clas = CAMBIABLES.includes(t("clasificacion", 40)) ? t("clasificacion", 40) : "Baja definitiva";
    }
    const ids = bytes.length ? await subirFotosDrive(bytes) : [];
    if (!inv) { const [{ n }] = await sql`SELECT nextval('bienes_nuevos_consecutivo') AS n`; inv = "SI-" + String(n).padStart(4, "0"); }
    if (req.soloAlta) await sql`DELETE FROM bienes_nuevos WHERE no_inventario = ${inv}`;
    await sql`INSERT INTO bienes_nuevos (no_inventario, descripcion, marca, modelo, serie, material, color, ubicacion, unidad_presupuestal, adscripcion, estado_fisico, caracteristicas, foto_ids, quien, registro_op, clasificacion, origen)
      VALUES (${inv}, ${t("descripcion")}, ${t("marca")}, ${t("modelo")}, ${t("serie")}, ${t("material")}, ${t("color")}, ${t("ubicacion")}, ${t("unidad_presupuestal")}, ${t("adscripcion")}, ${t("estado_fisico", 40)}, ${t("caracteristicas", 1000)},
        ${ids}, ${quien}, ${opId || null}, ${clas}, ${req.soloAlta ? "alta" : "existencia"})`;
    res.json({ ok: true, no_inventario: inv, fotos: ids.length });
  } catch (e) { fallo(res, e, "No se pudo registrar el bien."); }
});

// ── Captura de las 3 fotos de un bien que no tenía (desde el celular). Se pueden volver a tomar.
app.post("/api/bienes/:inv/fotos", sesion, async (req, res) => {
  if (req.soloComprobar) return res.status(403).json({ ok: false, mensaje: "Tu usuario solo marca la comprobación." });
  try {
    const inv = String(req.params.inv);
    const [b] = await sql`SELECT (SELECT count(*) FROM fotos f WHERE f.no_inventario = b.no_inventario)::int AS n FROM bienes b WHERE no_inventario = ${inv}`;
    if (!b) return res.status(404).json({ ok: false, mensaje: "Ese bien no existe." });
    if (b.n > 0) return res.status(409).json({ ok: false, mensaje: "Este bien ya tiene fotos." });
    const fotos = Array.isArray(req.body?.fotos) ? req.body.fotos : [];
    if (fotos.length !== 3) return res.status(400).json({ ok: false, mensaje: "Se necesitan las 3 fotos." });
    const bytes = fotos.map(f => { const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(f)); return m ? Buffer.from(m[1], "base64") : null; });
    if (bytes.some(x => !x || x.length < 2000 || x.length > 4 * 1024 * 1024 || x[0] !== 0xff || x[1] !== 0xd8)) {
      return res.status(400).json({ ok: false, mensaje: "Alguna foto no es válida. Vuelve a tomarla." });
    }
    const quien = req.usuario.usuario || "—";
    const ids = await subirFotosDrive(bytes);
    await sql.transaction(ids.map((x, i) => sql`INSERT INTO fotos_capturadas (no_inventario, orden, drive_id, quien) VALUES (${inv}, ${i + 1}, ${x}, ${quien})
      ON CONFLICT (no_inventario, orden) DO UPDATE SET drive_id = EXCLUDED.drive_id, quien = EXCLUDED.quien, cuando = now()`));
    const tf = jwt.sign({ proposito: "fotos" }, SECRETO, { expiresIn: "8h" });
    programarFicha(inv);
    res.json({ ok: true, ficha_generando: generacion.get(inv), fotos: [1, 2, 3].map(i => `api/foto/${inv}/${i}?t=${tf}&v=${Date.now()}`), fotos_capturadas: { quien, cuando: new Date().toISOString().slice(0, 10) } });
  } catch (e) { fallo(res, e, "No se pudieron guardar las fotos."); }
});

// ── Resguardos de Mobiliario Nuevo Edificio (personas por área, sus bienes y su foto; se cargan con cargar_resguardos.js)
// Cambios hechos desde el sistema (mover bien, foto, registrar en vacante). cargar_resguardos.js no recarga si hay cambios aquí.
sql`CREATE TABLE IF NOT EXISTS resguardo_cambios (id SERIAL PRIMARY KEY, persona_id INT NOT NULL, tipo TEXT NOT NULL, detalle JSONB NOT NULL DEFAULT '{}', quien TEXT NOT NULL, cuando TIMESTAMPTZ NOT NULL DEFAULT now())`
  .catch(e => console.error("resguardo_cambios:", e.message));
sql`ALTER TABLE resguardo_personas ADD COLUMN IF NOT EXISTS foto_v INT NOT NULL DEFAULT 0`.catch(e => console.error("resguardo foto_v:", e.message));
sql`CREATE TABLE IF NOT EXISTS resguardo_correctos (no_inventario TEXT PRIMARY KEY, quien TEXT NOT NULL, cuando TIMESTAMPTZ NOT NULL DEFAULT now())`
  .catch(e => console.error("resguardo_correctos:", e.message));
// Operaciones hechas sin internet se reenvían con un opId: si ya se aplicaron (la respuesta se perdió), se responde ok sin repetirlas.
// Computadoras con resguardo escaneado (se cargan con _resguardos/computadoras/subir.js; el PDF vive en Drive)
sql`CREATE TABLE IF NOT EXISTS resguardo_computadoras (no_inventario TEXT PRIMARY KEY, persona_id INT NOT NULL, descripcion TEXT, marca TEXT, modelo TEXT, serie TEXT, hojas INT[])`.catch(e => console.error("resguardo_computadoras:", e.message));
sql`CREATE TABLE IF NOT EXISTS resguardo_compu_pdfs (persona_id INT PRIMARY KEY, nombre TEXT NOT NULL, pdf_drive_id TEXT NOT NULL, cuando TIMESTAMPTZ NOT NULL DEFAULT now())`.catch(e => console.error("resguardo_compu_pdfs:", e.message));
// Teléfonos por persona (inventario_telefonos2.xlsx; se cargan con _resguardos/telefonos/subir.js)
sql`CREATE TABLE IF NOT EXISTS resguardo_telefonos (no_inventario TEXT PRIMARY KEY, persona_id INT NOT NULL, descripcion TEXT, marca TEXT, modelo TEXT, serie TEXT, agrupado TEXT)`.then(() => sql`ALTER TABLE resguardo_telefonos ADD COLUMN IF NOT EXISTS resguardo TEXT`).catch(e => console.error("resguardo_telefonos:", e.message));
// Teléfonos y cafés de mudanza quitados de un resguardo: no se borra su origen (Excel de teléfonos / captura de mudanza), solo se ocultan aquí
sql`CREATE TABLE IF NOT EXISTS resguardo_quitados (tipo TEXT NOT NULL, clave TEXT NOT NULL, persona_id INT, datos JSONB, quien TEXT, cuando TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (tipo, clave))`.catch(e => console.error("resguardo_quitados:", e.message));
// Color elegido a mano para un bien (manda sobre el color automático). clave = b:inv · c:inv · t:inv · m:id de mudanza
sql`CREATE TABLE IF NOT EXISTS resguardo_colores (clave TEXT PRIMARY KEY, color TEXT NOT NULL, quien TEXT, cuando TIMESTAMPTZ NOT NULL DEFAULT now())`.catch(e => console.error("resguardo_colores:", e.message));
const COLORES_BIEN = ["verde", "azul", "amarillo", "cafe", "gris"];
sql`CREATE TABLE IF NOT EXISTS resguardo_ops (op_id TEXT PRIMARY KEY, cuando TIMESTAMPTZ NOT NULL DEFAULT now())`.catch(e => console.error("resguardo_ops:", e.message));
app.use("/api/resguardos", async (req, res, next) => {
  const op = req.method === "POST" ? String(req.body?.opId ?? "").slice(0, 80) : "";
  if (!op) return next();
  try {
    const [ya] = await sql`SELECT 1 FROM resguardo_ops WHERE op_id = ${op}`;
    if (ya) return res.json({ ok: true, repetida: true });
    const json = res.json.bind(res);
    res.json = (cuerpo) => { if (cuerpo?.ok) sql`INSERT INTO resguardo_ops (op_id) VALUES (${op}) ON CONFLICT DO NOTHING`.catch(() => {}); return json(cuerpo); };
    next();
  } catch (e) { next(); }
});
const { emparejar: emparejarMudanza } = require("./mudanza-personas");
sql`ALTER TABLE resguardo_bienes ADD COLUMN IF NOT EXISTS nuevo BOOLEAN NOT NULL DEFAULT FALSE, ADD COLUMN IF NOT EXISTS foto_ids TEXT[]`.catch(e => console.error("resguardo_bienes nuevo:", e.message));
const accesoResguardos = (req, res) => {
  if (req.soloCaptura || req.soloComprobar) { res.status(403).json({ ok: false, mensaje: "Tu usuario no tiene acceso a este apartado." }); return false; }
  return true;
};
const cambio = (persona, tipo, detalle, quien) => sql`INSERT INTO resguardo_cambios (persona_id, tipo, detalle, quien) VALUES (${persona}, ${tipo}, ${JSON.stringify(detalle)}::jsonb, ${quien || "—"})`;

app.get("/api/resguardos", sesion, async (req, res) => {
  if (!accesoResguardos(req, res)) return;
  try {
    const personas = await sql`SELECT p.id, p.orden, p.area, p.area_orden, p.seccion, p.nombre, p.vacante, p.cargo, p.jefe, p.foto_v, (p.foto_drive_id IS NOT NULL) AS tiene_foto, (d.pdf_drive_id IS NOT NULL) AS tiene_pdf, EXISTS (SELECT 1 FROM resguardo_compu_pdfs k WHERE k.persona_id = p.id) AS tiene_pdf_pc,
      EXISTS (SELECT 1 FROM resguardo_cambios c WHERE c.persona_id = p.id AND c.tipo NOT IN ('foto', 'color', 'alta_vacante', 'quita_tel', 'quita_mud', 'inv_tel', 'inv_mud', 'sale_c', 'entra_c', 'sale_t', 'entra_t') AND c.cuando > COALESCE(d.cuando, 'epoch')) AS por_actualizar
      FROM resguardo_personas p LEFT JOIN resguardo_pdfs d ON d.persona_id = p.id ORDER BY p.orden`;
    const bienes = await sql`SELECT b.persona_id, b.no_inventario, b.tipo, b.modelo, b.descripcion, b.serie, b.observaciones, b.marca, b.caracteristicas, b.nuevo, COALESCE(cardinality(b.foto_ids), 0) AS nfotos, (c.no_inventario IS NOT NULL) AS correcto
      FROM resguardo_bienes b LEFT JOIN resguardo_correctos c ON c.no_inventario = b.no_inventario ORDER BY b.persona_id, b.orden`;
    const tf = jwt.sign({ proposito: "fotos" }, SECRETO, { expiresIn: "8h" }), tr = jwt.sign({ proposito: "resguardo" }, SECRETO, { expiresIn: "8h" });
    const pcs = await sql`SELECT persona_id, no_inventario, descripcion, marca, modelo, serie FROM resguardo_computadoras ORDER BY persona_id, no_inventario`;
    const tels = await sql`SELECT persona_id, no_inventario, descripcion, marca, modelo, serie, agrupado, resguardo FROM resguardo_telefonos ORDER BY persona_id, no_inventario`.catch(() => []);
    const quitados = new Set((await sql`SELECT tipo, clave FROM resguardo_quitados`.catch(() => [])).map(q => q.tipo + ":" + q.clave));
    const colores = new Map((await sql`SELECT clave, color FROM resguardo_colores`.catch(() => [])).map(c => [c.clave, c.color]));
    const conColor = (k, o) => (colores.has(k) ? { ...o, color: colores.get(k) } : o);
    const porTel = new Map();
    for (const t of tels) { if (quitados.has("t:" + t.no_inventario)) continue; if (!porTel.has(t.persona_id)) porTel.set(t.persona_id, []); porTel.get(t.persona_id).push(conColor("t:" + t.no_inventario, { inv: t.no_inventario, desc: t.descripcion, marca: t.marca, modelo: t.modelo, serie: t.serie, agrupado: t.agrupado, resguardo: t.resguardo })); }
    const muds = await sql`SELECT id, no_inventario, descripcion, serie, persona, unidad FROM mudanza_inventario ORDER BY id`.catch(() => []);
    const quienMud = emparejarMudanza(personas), porMud = new Map();
    for (const m of muds) { if (quitados.has("m:" + m.id)) continue; const pid = quienMud(m.persona, UNIDADES[m.unidad]); if (!pid) continue; if (!porMud.has(pid)) porMud.set(pid, []); porMud.get(pid).push(conColor("m:" + m.id, { id: m.id, inv: m.no_inventario, desc: m.descripcion, serie: m.serie })); }
    const porPc = new Map();
    for (const c of pcs) { if (!porPc.has(c.persona_id)) porPc.set(c.persona_id, []); porPc.get(c.persona_id).push(conColor("c:" + c.no_inventario, { inv: c.no_inventario, desc: c.descripcion, marca: c.marca, modelo: c.modelo, serie: c.serie })); }
    const por = new Map();
    for (const b of bienes) { if (!por.has(b.persona_id)) por.set(b.persona_id, []); por.get(b.persona_id).push(conColor("b:" + b.no_inventario, { inv: b.no_inventario, ok: b.correcto, tipo: b.tipo, modelo: b.modelo, desc: b.descripcion, serie: b.serie, obs: b.observaciones, marca: b.marca, carac: b.caracteristicas, ...(b.nuevo ? { nuevo: true, fotos: Array.from({ length: b.nfotos }, (_, i) => `api/resguardos/bien-foto/${encodeURIComponent(b.no_inventario)}/${i}?t=${tf}`) } : {}) })); }
    res.json({ ok: true, personas: personas.map(({ tiene_foto, tiene_pdf, tiene_pdf_pc, foto_v, ...p }) => ({ ...p, resguardo: tiene_pdf ? `api/resguardos/${p.id}/pdf?t=${tr}` : null, resguardo_pc: tiene_pdf_pc ? `api/resguardos/${p.id}/pdf-computo?t=${tr}` : null, computadoras: porPc.get(p.id) || [], telefonos: porTel.get(p.id) || [], mudanza: porMud.get(p.id) || [], foto: tiene_foto ? `api/resguardos/${p.id}/foto?t=${tf}&v=${foto_v}` : null, bienes: por.get(p.id) || [] })) });
  } catch (e) { fallo(res, e, "No se pudieron cargar los resguardos."); }
});

// Mover un No. de inventario de una persona a otra (queda al final de la lista del destino)
app.post("/api/resguardos/mover", sesion, async (req, res) => {
  if (!accesoResguardos(req, res)) return;
  try {
    const origen = Number(req.body?.origen) || 0, destino = Number(req.body?.destino) || 0, inv = String(req.body?.inv ?? "").trim(), tipo = ["c", "t"].includes(req.body?.tipo) ? req.body.tipo : "b";
    if (!inv || !origen || !destino || origen === destino) return res.status(400).json({ ok: false, mensaje: "Elige a la persona que recibirá el bien." });
    const [o] = await sql`SELECT nombre FROM resguardo_personas WHERE id = ${origen}`, [d] = await sql`SELECT nombre FROM resguardo_personas WHERE id = ${destino}`;
    if (!o || !d) return res.status(404).json({ ok: false, mensaje: "La persona ya no existe. Recarga la página." });
    if (tipo !== "b") {   // computadora o teléfono: cambia de dueño en su propia tabla
      const [x] = tipo === "c" ? await sql`UPDATE resguardo_computadoras SET persona_id = ${destino} WHERE no_inventario = ${inv} AND persona_id = ${origen} RETURNING 1`
        : await sql`UPDATE resguardo_telefonos SET persona_id = ${destino} WHERE no_inventario = ${inv} AND persona_id = ${origen} RETURNING 1`;
      if (!x) return res.status(404).json({ ok: false, mensaje: "Ese equipo ya no está con esta persona. Recarga la página." });
      const quien = req.usuario.usuario, det = { inv, tipo, de: origen, a: destino, de_nombre: o.nombre, a_nombre: d.nombre };
      await cambio(origen, "sale_" + tipo, det, quien); await cambio(destino, "entra_" + tipo, det, quien);
      return res.json({ ok: true });
    }
    const [b] = await sql`UPDATE resguardo_bienes SET persona_id = ${destino}, orden = (SELECT COALESCE(max(orden), -1) + 1 FROM resguardo_bienes WHERE persona_id = ${destino})
      WHERE id = (SELECT id FROM resguardo_bienes WHERE persona_id = ${origen} AND no_inventario = ${inv} ORDER BY orden LIMIT 1) RETURNING id`;
    if (!b) return res.status(404).json({ ok: false, mensaje: "Ese bien ya no está con esta persona. Recarga la página." });
    const quien = req.usuario.usuario, det = { inv, de: origen, a: destino, de_nombre: o.nombre, a_nombre: d.nombre };
    await cambio(origen, "sale", det, quien); await cambio(destino, "entra", det, quien);
    res.json({ ok: true });
  } catch (e) { fallo(res, e, "No se pudo mover el bien."); }
});

// Quitar un No. de inventario del resguardo de una persona (la fila completa queda en resguardo_cambios para poder recuperarla)
app.post("/api/resguardos/quitar", sesion, async (req, res) => {
  if (!accesoResguardos(req, res)) return;
  try {
    const persona = Number(req.body?.persona) || 0, tipo = ["t", "m"].includes(req.body?.tipo) ? req.body.tipo : "b", inv = String(req.body?.clave ?? req.body?.inv ?? "").trim();
    if (!persona || !inv) return res.status(400).json({ ok: false, mensaje: "Falta el No. de inventario." });
    if (tipo !== "b") {   // teléfono o café de mudanza: se oculta del resguardo
      const [d] = tipo === "t" ? await sql`SELECT * FROM resguardo_telefonos WHERE no_inventario = ${inv}`
        : await sql`SELECT id, no_inventario, descripcion, serie, persona FROM mudanza_inventario WHERE id = ${Number(inv) || 0}`;
      if (!d) return res.json({ ok: true });
      await sql`INSERT INTO resguardo_quitados (tipo, clave, persona_id, datos, quien) VALUES (${tipo}, ${inv}, ${persona}, ${JSON.stringify(d)}::jsonb, ${req.usuario.usuario}) ON CONFLICT DO NOTHING`;
      const [p] = await sql`SELECT nombre FROM resguardo_personas WHERE id = ${persona}`;
      await cambio(persona, tipo === "t" ? "quita_tel" : "quita_mud", { inv: d.no_inventario, de: persona, de_nombre: p?.nombre }, req.usuario.usuario);
      return res.json({ ok: true });
    }
    const [b] = await sql`DELETE FROM resguardo_bienes WHERE id = (SELECT id FROM resguardo_bienes WHERE persona_id = ${persona} AND no_inventario = ${inv} ORDER BY orden LIMIT 1) RETURNING *`;
    if (!b) return res.json({ ok: true });   // ya no estaba: nada que hacer
    const [otro] = await sql`SELECT 1 FROM resguardo_bienes WHERE no_inventario = ${inv} LIMIT 1`;
    if (!otro) await sql`DELETE FROM resguardo_correctos WHERE no_inventario = ${inv}`;
    const [p] = await sql`SELECT nombre FROM resguardo_personas WHERE id = ${persona}`;
    await cambio(persona, "quita", { inv, de: persona, de_nombre: p?.nombre, bien: b }, req.usuario.usuario);
    res.json({ ok: true });
  } catch (e) { fallo(res, e, "No se pudo eliminar el bien."); }
});

// Corregir el No. de inventario de un bien, teléfono (tipo "t") o café de mudanza (tipo "m", clave = id de la captura)
app.post("/api/resguardos/inventario", sesion, async (req, res) => {
  if (!accesoResguardos(req, res)) return;
  try {
    const persona = Number(req.body?.persona) || 0, tipo = ["t", "m"].includes(req.body?.tipo) ? req.body.tipo : "b";
    const clave = String(req.body?.clave ?? "").trim(), nuevo = String(req.body?.nuevo ?? "").trim().replace(/\s+/g, " ").slice(0, 40);
    if (!persona || !clave || !nuevo) return res.status(400).json({ ok: false, mensaje: "Escribe el nuevo No. de inventario." });
    const [p] = await sql`SELECT nombre FROM resguardo_personas WHERE id = ${persona}`;
    let antes;
    if (tipo === "b") {
      if (nuevo === clave) return res.json({ ok: true });
      const [ya] = await sql`SELECT r.nombre FROM resguardo_bienes b JOIN resguardo_personas r ON r.id = b.persona_id WHERE b.no_inventario = ${nuevo} LIMIT 1`;
      if (ya) return res.status(409).json({ ok: false, mensaje: `El ${nuevo} ya está en el resguardo de ${ya.nombre}.` });
      const [b] = await sql`UPDATE resguardo_bienes SET no_inventario = ${nuevo} WHERE id = (SELECT id FROM resguardo_bienes WHERE persona_id = ${persona} AND no_inventario = ${clave} ORDER BY orden LIMIT 1) RETURNING id`;
      if (!b) return res.status(404).json({ ok: false, mensaje: "Ese bien ya no está con esta persona. Recarga la página." });
      const [otro] = await sql`SELECT 1 FROM resguardo_bienes WHERE no_inventario = ${clave} LIMIT 1`;
      if (!otro) await sql`UPDATE resguardo_correctos SET no_inventario = ${nuevo} WHERE no_inventario = ${clave} AND NOT EXISTS (SELECT 1 FROM resguardo_correctos WHERE no_inventario = ${nuevo})`;
      if (!otro) await sql`UPDATE resguardo_colores SET clave = ${"b:" + nuevo} WHERE clave = ${"b:" + clave}`.catch(() => {});
      antes = clave;
    } else if (tipo === "t") {
      if (nuevo === clave) return res.json({ ok: true });
      const [ya] = await sql`SELECT 1 FROM resguardo_telefonos WHERE no_inventario = ${nuevo}`;
      if (ya) return res.status(409).json({ ok: false, mensaje: `Ya hay un teléfono con el ${nuevo}.` });
      const [t] = await sql`UPDATE resguardo_telefonos SET no_inventario = ${nuevo} WHERE no_inventario = ${clave} RETURNING 1`;
      if (!t) return res.status(404).json({ ok: false, mensaje: "Ese teléfono ya no existe. Recarga la página." });
      await sql`UPDATE resguardo_colores SET clave = ${"t:" + nuevo} WHERE clave = ${"t:" + clave}`.catch(() => {});
      antes = clave;
    } else {
      const [m] = await sql`SELECT no_inventario FROM mudanza_inventario WHERE id = ${Number(clave) || 0}`;
      if (!m) return res.status(404).json({ ok: false, mensaje: "Ese bien de mudanza ya no existe. Recarga la página." });
      if (m.no_inventario === nuevo) return res.json({ ok: true });
      await sql`UPDATE mudanza_inventario SET no_inventario = ${nuevo} WHERE id = ${Number(clave)}`;
      antes = m.no_inventario;
    }
    await cambio(persona, tipo === "b" ? "inventario" : tipo === "t" ? "inv_tel" : "inv_mud", { antes, nuevo, persona_nombre: p?.nombre }, req.usuario.usuario);
    res.json({ ok: true });
  } catch (e) { fallo(res, e, "No se pudo cambiar el No. de inventario."); }
});

// Marcar / desmarcar un No. de inventario como correcto
// Cambiar el color de un bien a mano ("" = regresar al color automático)
app.post("/api/resguardos/color", sesion, async (req, res) => {
  if (!accesoResguardos(req, res)) return;
  try {
    const clave = String(req.body?.clave ?? "").trim(), color = String(req.body?.color ?? "").trim(), persona = Number(req.body?.persona) || 0;
    if (!/^[bctm]:.+/.test(clave) || (color && !COLORES_BIEN.includes(color))) return res.status(400).json({ ok: false, mensaje: "Color no válido." });
    if (color) await sql`INSERT INTO resguardo_colores (clave, color, quien) VALUES (${clave}, ${color}, ${req.usuario.usuario}) ON CONFLICT (clave) DO UPDATE SET color = EXCLUDED.color, quien = EXCLUDED.quien, cuando = now()`;
    else await sql`DELETE FROM resguardo_colores WHERE clave = ${clave}`;
    if (persona) await cambio(persona, "color", { clave, color: color || "automático" }, req.usuario.usuario).catch(() => {});
    res.json({ ok: true, color });
  } catch (e) { fallo(res, e, "No se pudo guardar el color."); }
});

app.post("/api/resguardos/correcto", sesion, async (req, res) => {
  if (!accesoResguardos(req, res)) return;
  try {
    const inv = String(req.body?.inv ?? "").trim(), marcar = req.body?.correcto !== false;
    if (!inv) return res.status(400).json({ ok: false, mensaje: "Falta el No. de inventario." });
    const [b] = await sql`SELECT persona_id FROM resguardo_bienes WHERE no_inventario = ${inv} LIMIT 1`;
    if (!b) return res.status(404).json({ ok: false, mensaje: "Ese bien ya no existe. Recarga la página." });
    if (marcar) await sql`INSERT INTO resguardo_correctos (no_inventario, quien) VALUES (${inv}, ${req.usuario.usuario}) ON CONFLICT (no_inventario) DO UPDATE SET quien = EXCLUDED.quien, cuando = now()`;
    else await sql`DELETE FROM resguardo_correctos WHERE no_inventario = ${inv}`;
    res.json({ ok: true, correcto: marcar });
  } catch (e) { fallo(res, e, "No se pudo guardar la marca."); }
});

// Editar nombre, cargo y jefe de una persona o de una vacante; el nombre "Vacante N" marca la plaza como vacante y otro nombre la ocupa
app.post("/api/resguardos/:id/editar", sesion, async (req, res) => {
  if (!accesoResguardos(req, res)) return;
  try {
    const id = Number(req.params.id) || 0, t = (k, max) => String(req.body?.[k] ?? "").trim().replace(/\s+/g, " ").slice(0, max);
    const nombre = t("nombre", 120), cargo = t("cargo", 120), jefe = t("jefe", 120);
    if (nombre.length < 3) return res.status(400).json({ ok: false, mensaje: "Escribe el nombre." });
    const [antes] = await sql`SELECT nombre, cargo, jefe FROM resguardo_personas WHERE id = ${id}`;
    if (!antes) return res.status(404).json({ ok: false, mensaje: "La persona ya no existe. Recarga la página." });
    const vacante = /^vacante(\s+\d+)?$/i.test(nombre);
    await sql`UPDATE resguardo_personas SET nombre = ${nombre}, cargo = ${cargo || null}, jefe = ${jefe || null}, vacante = ${vacante} WHERE id = ${id}`;
    await cambio(id, "edicion", { antes, nombre, cargo, jefe, vacante }, req.usuario.usuario);
    res.json({ ok: true, vacante });
  } catch (e) { fallo(res, e, "No se pudo guardar el cambio."); }
});

// Agregar una vacante a un área (el id lo propone el navegador para que funcione sin internet; la cola es idempotente)
// Agregar un bien nuevo al resguardo de una persona (persona obligatoria)
app.post("/api/resguardos/bien", sesion, async (req, res) => {
  if (!accesoResguardos(req, res)) return;
  try {
    const t = (k, max) => String(req.body?.[k] ?? "").trim().replace(/\s+/g, " ").slice(0, max);
    const persona = Number(req.body?.persona) || 0, inv = t("inv", 40), desc = t("desc", 200), marca = t("marca", 80), modelo = t("modelo", 80), serie = t("serie", 80), obs = t("obs", 200);
    if (!persona) return res.status(400).json({ ok: false, mensaje: "Elige a la persona que tendrá el bien en resguardo." });
    if (!inv || !desc) return res.status(400).json({ ok: false, mensaje: "Faltan el No. de inventario y la descripción." });
    const [p] = await sql`SELECT nombre FROM resguardo_personas WHERE id = ${persona}`;
    if (!p) return res.status(404).json({ ok: false, mensaje: "La persona ya no existe. Recarga la página." });
    const [ya] = await sql`SELECT r.nombre FROM resguardo_bienes b JOIN resguardo_personas r ON r.id = b.persona_id WHERE b.no_inventario = ${inv} LIMIT 1`;
    if (ya) return res.status(409).json({ ok: false, mensaje: `El ${inv} ya está en el resguardo de ${ya.nombre}. Usa «Mover» para cambiarlo.` });
    const bufs = [];
    for (const f of (Array.isArray(req.body?.fotos) ? req.body.fotos : []).slice(0, 3)) {
      const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(f || "")), b = m ? Buffer.from(m[1], "base64") : null;
      if (!b || b.length > 4 * 1024 * 1024 || b[0] !== 0xff || b[1] !== 0xd8) return res.status(400).json({ ok: false, mensaje: "Una de las fotos no es válida. Vuelve a tomarla." });
      bufs.push(b);
    }
    const ids = bufs.length ? await subirFotosDrive(bufs) : [];
    await sql`INSERT INTO resguardo_bienes (persona_id, orden, no_inventario, descripcion, marca, modelo, serie, observaciones, nuevo, foto_ids)
      VALUES (${persona}, (SELECT COALESCE(max(orden), -1) + 1 FROM resguardo_bienes WHERE persona_id = ${persona}), ${inv}, ${desc}, ${marca || null}, ${modelo || null}, ${serie || null}, ${obs || null}, TRUE, ${ids})`;
    await cambio(persona, "entra", { inv, nuevo: true, a: persona, a_nombre: p.nombre }, req.usuario.usuario);
    res.json({ ok: true });
  } catch (e) { fallo(res, e, "No se pudo agregar el bien."); }
});

app.get("/api/resguardos/bien-foto/:inv/:i", async (req, res) => {
  try { if (jwt.verify(String(req.query.t || ""), SECRETO).proposito !== "fotos") throw 0; } catch (e) { return res.status(401).end(); }
  try {
    const [b] = await sql`SELECT foto_ids[${(Number(req.params.i) || 0) + 1}] AS id FROM resguardo_bienes WHERE no_inventario = ${req.params.inv} AND nuevo LIMIT 1`;
    if (!b?.id) return res.status(404).end();
    res.set("Cache-Control", "private, max-age=86400").redirect(302, urlDrive(b.id));
  } catch (e) { fallo(res, e, "No se pudo cargar la foto."); }
});

app.post("/api/resguardos/vacante", sesion, async (req, res) => {
  if (!accesoResguardos(req, res)) return;
  try {
    const id = Number(req.body?.id) || 0, area = String(req.body?.area ?? "").trim(), seccion = String(req.body?.seccion ?? "").trim(), nombre = String(req.body?.nombre ?? "").trim().slice(0, 120) || "Vacante";
    if (!Number.isInteger(id) || id < 1000000 || id > 2000000000) return res.status(400).json({ ok: false, mensaje: "Identificador inválido." });
    const [ref] = await sql`SELECT area_orden, seccion FROM resguardo_personas WHERE area = ${area} ORDER BY (seccion = ${seccion}) DESC, orden DESC LIMIT 1`;
    if (!ref) return res.status(404).json({ ok: false, mensaje: "El área no existe. Recarga la página." });
    const [ya] = await sql`SELECT area FROM resguardo_personas WHERE id = ${id}`;
    if (ya) return res.json({ ok: true });
    await sql`INSERT INTO resguardo_personas (id, orden, area, area_orden, seccion, nombre, vacante) VALUES
      (${id}, (SELECT COALESCE(max(orden), 0) + 1 FROM resguardo_personas), ${area}, ${ref.area_orden}, ${ref.seccion}, ${nombre}, TRUE)`;
    await cambio(id, "alta_vacante", { area, seccion: ref.seccion, nombre }, req.usuario.usuario);
    res.json({ ok: true });
  } catch (e) { fallo(res, e, "No se pudo agregar la vacante."); }
});

// Eliminar una vacante (solo si no tiene bienes)
app.post("/api/resguardos/:id/eliminar", sesion, async (req, res) => {
  if (!accesoResguardos(req, res)) return;
  try {
    const id = Number(req.params.id) || 0;
    const [p] = await sql`SELECT area, seccion, nombre, vacante, (SELECT count(*)::int FROM resguardo_bienes WHERE persona_id = ${id}) AS n FROM resguardo_personas WHERE id = ${id}`;
    if (!p) return res.json({ ok: true });
    if (!p.vacante) return res.status(400).json({ ok: false, mensaje: "Solo se pueden eliminar plazas vacantes." });
    if (p.n) return res.status(400).json({ ok: false, mensaje: `La vacante tiene ${p.n} ${p.n === 1 ? "bien" : "bienes"}; muévelos antes de eliminarla.` });
    await sql`DELETE FROM resguardo_personas WHERE id = ${id} AND vacante`;
    await cambio(id, "baja_vacante", { area: p.area, seccion: p.seccion, nombre: p.nombre }, req.usuario.usuario);
    res.json({ ok: true });
  } catch (e) { fallo(res, e, "No se pudo eliminar la vacante."); }
});

// Registrar a una persona en una vacante
app.post("/api/resguardos/:id/persona", sesion, async (req, res) => {
  if (!accesoResguardos(req, res)) return;
  try {
    const id = Number(req.params.id) || 0, t = (k, max) => String(req.body?.[k] ?? "").trim().replace(/\s+/g, " ").slice(0, max);
    const nombre = t("nombre", 120), cargo = t("cargo", 120), jefe = t("jefe", 120);
    if (nombre.length < 5 || !cargo) return res.status(400).json({ ok: false, mensaje: "Escribe el nombre completo y el cargo." });
    const [antes] = await sql`SELECT nombre FROM resguardo_personas WHERE id = ${id} AND vacante`;
    if (!antes) return res.status(404).json({ ok: false, mensaje: "Esta plaza ya no está vacante. Recarga la página." });
    await sql`UPDATE resguardo_personas SET nombre = ${nombre}, cargo = ${cargo}, jefe = ${jefe || null}, vacante = FALSE WHERE id = ${id}`;
    await cambio(id, "registro", { antes: antes.nombre, nombre, cargo, jefe }, req.usuario.usuario);
    res.json({ ok: true, persona: { nombre, cargo, jefe: jefe || null, vacante: false } });
  } catch (e) { fallo(res, e, "No se pudo registrar a la persona."); }
});

// Cambiar la foto de la persona (JPEG reducido en el navegador)
app.post("/api/resguardos/:id/foto", sesion, async (req, res) => {
  if (!accesoResguardos(req, res)) return;
  try {
    const id = Number(req.params.id) || 0;
    const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(req.body?.foto ?? "")), b = m ? Buffer.from(m[1], "base64") : null;
    if (!b || b.length < 2000 || b.length > 4 * 1024 * 1024 || b[0] !== 0xff || b[1] !== 0xd8) return res.status(400).json({ ok: false, mensaje: "La foto no es válida. Elige otra." });
    const [fid] = await subirFotosDrive([b]);
    const [r] = await sql`UPDATE resguardo_personas SET foto_drive_id = ${fid}, foto_v = foto_v + 1 WHERE id = ${id} RETURNING foto_v`;
    if (!r) return res.status(404).json({ ok: false, mensaje: "La persona ya no existe." });
    await cambio(id, "foto", {}, req.usuario.usuario);
    const tf = jwt.sign({ proposito: "fotos" }, SECRETO, { expiresIn: "8h" });
    res.json({ ok: true, foto: `api/resguardos/${id}/foto?t=${tf}&v=${r.foto_v}` });
  } catch (e) { fallo(res, e, "No se pudo guardar la foto."); }
});

app.get("/api/resguardos/:id/pdf", async (req, res) => {
  try { if (jwt.verify(String(req.query.t || ""), SECRETO).proposito !== "resguardo") throw 0; } catch (e) { return res.status(401).send("El enlace venció. Vuelve a abrirlo desde el sistema."); }
  try {
    const [f] = await sql`SELECT nombre, pdf_drive_id FROM resguardo_pdfs WHERE persona_id = ${Number(req.params.id) || 0}`;
    if (!f || !f.pdf_drive_id) return res.status(404).send("Esta persona todavía no tiene resguardo.");
    res.set({ "Content-Type": "application/pdf", "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(f.nombre)}`, "Cache-Control": "private, max-age=300" }).send(await bajarDrive(f.pdf_drive_id));
  } catch (e) { fallo(res, e, "No se pudo cargar el resguardo."); }
});

// Resguardo escaneado (firmado) de las computadoras de la persona
app.get("/api/resguardos/:id/pdf-computo", async (req, res) => {
  try { if (jwt.verify(String(req.query.t || ""), SECRETO).proposito !== "resguardo") throw 0; } catch (e) { return res.status(401).send("El enlace venció. Vuelve a abrirlo desde el sistema."); }
  try {
    const [f] = await sql`SELECT nombre, pdf_drive_id FROM resguardo_compu_pdfs WHERE persona_id = ${Number(req.params.id) || 0}`;
    if (!f) return res.status(404).send("Esta persona no tiene resguardo de computadora.");
    res.set({ "Content-Type": "application/pdf", "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(f.nombre)}`, "Cache-Control": "private, max-age=300" }).send(await bajarDrive(f.pdf_drive_id));
  } catch (e) { fallo(res, e, "No se pudo cargar el resguardo de la computadora."); }
});

app.get("/api/resguardos/:id/foto", async (req, res) => {
  try { if (jwt.verify(String(req.query.t || ""), SECRETO).proposito !== "fotos") throw 0; } catch (e) { return res.status(401).end(); }
  try {
    const [f] = await sql`SELECT foto_drive_id FROM resguardo_personas WHERE id = ${Number(req.params.id) || 0}`;
    if (!f || !f.foto_drive_id) return res.status(404).end();
    res.set("Cache-Control", "private, max-age=86400").redirect(302, urlDrive(f.foto_drive_id));
  } catch (e) { fallo(res, e, "No se pudo cargar la foto."); }
});

// ── Inventario · Mudanza (cerrado desde 2026-12-15: solo moy_aispuro, para mover registros) y Captura general (tabla aparte,
//    un solo usuario de rol "general" para todas las unidades). Captura libre: inventario, descripción, serie, persona, cargo, 3 fotos opcionales.
sql`CREATE TABLE IF NOT EXISTS mudanza_inventario (
  id SERIAL PRIMARY KEY, no_inventario TEXT NOT NULL, descripcion TEXT NOT NULL, serie TEXT NOT NULL DEFAULT '', persona TEXT NOT NULL, cargo TEXT NOT NULL DEFAULT '',
  foto_frente TEXT NOT NULL, foto_lado TEXT NOT NULL, foto_etiqueta TEXT NOT NULL, quien TEXT NOT NULL, cuando TIMESTAMPTZ NOT NULL DEFAULT now())`
  .then(() => sql`ALTER TABLE mudanza_inventario ADD COLUMN IF NOT EXISTS unidad TEXT`)
  .then(() => sql`ALTER TABLE mudanza_inventario ALTER COLUMN foto_frente DROP NOT NULL, ALTER COLUMN foto_lado DROP NOT NULL, ALTER COLUMN foto_etiqueta DROP NOT NULL`)
  .catch(e => console.error("No se pudo preparar mudanza_inventario:", e.message));
sql`CREATE TABLE IF NOT EXISTS captura_general (
  id SERIAL PRIMARY KEY, no_inventario TEXT NOT NULL, descripcion TEXT NOT NULL, serie TEXT NOT NULL DEFAULT '', persona TEXT NOT NULL, cargo TEXT NOT NULL DEFAULT '',
  foto_frente TEXT, foto_lado TEXT, foto_etiqueta TEXT, quien TEXT NOT NULL, unidad TEXT, cuando TIMESTAMPTZ NOT NULL DEFAULT now())`
  .catch(e => console.error("No se pudo preparar captura_general:", e.message));
const fotoMudanza = (v) => { const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(v ?? "")), b = m ? Buffer.from(m[1], "base64") : null; return b && b.length >= 2000 && b.length <= 4 * 1024 * 1024 && b[0] === 0xff && b[1] === 0xd8 ? b : null; };
sql`ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS unidad TEXT`.catch(e => console.error("usuarios unidad:", e.message));
const FOTOS_MUDANZA = { frente: "foto_frente", lado: "foto_lado", etiqueta: "foto_etiqueta" };
const UNIDADES = {
  "01": "Secretaría de Bienestar e Inclusión Social", "04": "Dirección General de Fomento Artesanal", "05": "Subsecretaría de Inclusión y Desarrollo",
  "06": "Dirección General de Operación y Logística de Programas", "07": "Dirección General de Atención al Migrante", "08": "Dirección General de Asistencia, Atención y Protección",
  "12": "Dirección General de Prospectiva Planeación y Evaluación de los Programas Sociales", "13": "Subsecretaría de Participación Social y Fomento Artesanal",
  "14": "Dirección General de Inclusión para las Personas con Discapacidad", "15": "Subsecretaría de Desarrollo Social y Humano", "16": "Dirección General de Servidores del Pueblo", "CC": "Contact Center" };

// ¿El No. de inventario ya está en Resguardos (bienes, cómputo, teléfonos, cafés de mudanza) o en Captura general? Devuelve el aviso o null.
// Números de puros ceros / sin dígitos no se revisan (son "sin inventario").
async function yaEnResguardos(inv, excluirGeneral) {
  const n = String(inv || "").trim().toUpperCase();
  if (!/[1-9A-Z]/.test(n.replace(/^S\/?N$/, ""))) return null;
  const [r] = await sql`SELECT origen, quien FROM (
      SELECT 1 AS o, 'Resguardos' AS origen, p.nombre AS quien FROM resguardo_bienes b JOIN resguardo_personas p ON p.id = b.persona_id WHERE upper(trim(b.no_inventario)) = ${n}
      UNION ALL SELECT 2, 'Resguardos (cómputo)', p.nombre FROM resguardo_computadoras c JOIN resguardo_personas p ON p.id = c.persona_id WHERE upper(trim(c.no_inventario)) = ${n}
      UNION ALL SELECT 3, 'Resguardos (teléfono)', p.nombre FROM resguardo_telefonos t JOIN resguardo_personas p ON p.id = t.persona_id WHERE upper(trim(t.no_inventario)) = ${n}
        AND NOT EXISTS (SELECT 1 FROM resguardo_quitados q WHERE q.tipo = 't' AND q.clave = t.no_inventario)
      UNION ALL SELECT 4, 'Inventario - Mudanza', m.persona FROM mudanza_inventario m WHERE upper(trim(m.no_inventario)) = ${n}
        AND NOT EXISTS (SELECT 1 FROM resguardo_quitados q WHERE q.tipo = 'm' AND q.clave = m.id::text)
      UNION ALL SELECT 5, 'Captura general', g.persona FROM captura_general g WHERE upper(trim(g.no_inventario)) = ${n} AND g.id <> ${Number(excluirGeneral) || 0}
    ) x ORDER BY o LIMIT 1`;
  return r ? `El No. de inventario ${inv} ya está registrado en ${r.origen}${r.quien ? " (" + r.quien + ")" : ""}. No se puede volver a registrar.` : null;
}

function rutasCaptura(nombre, tabla, permitido, revisarDuplicado, soloAgrega = () => false) {
  // soloAgrega(usuario): captura y completa fotos faltantes, pero no edita, no borra y no reemplaza fotos
  const base = "/api/" + nombre, q = (texto, params) => sql.query(texto.replace(/\bTABLA\b/g, tabla), params);
  const acceso = (req, res) => { if (permitido(req.usuario)) return true; res.status(403).json({ ok: false, mensaje: "Tu usuario no tiene acceso a este apartado." }); return false; };
  const leerDatos = (req) => {
    const t = (k, max) => String(req.body?.[k] ?? "").trim().slice(0, max);
    return { unidad: t("unidad", 4), inv: t("no_inventario", 40), descripcion: t("descripcion", 200), serie: t("serie", 80) || "S/S", persona: t("persona", 120), cargo: t("cargo", 120) };
  };
  const leerFotos = (req) => {
    const bytes = {};
    for (const k of Object.keys(FOTOS_MUDANZA)) {
      if (!req.body?.fotos?.[k]) continue;   // sin foto: se agrega después (o se conserva la actual al editar)
      const b = fotoMudanza(req.body.fotos[k]);
      if (!b) return { error: `La foto de ${k} no es válida. Vuelve a tomarla.` };
      bytes[k] = b;
    }
    return { bytes };
  };
  const subir = async (bytes) => { const llevan = Object.keys(bytes), ids = llevan.length ? await subirFotosDrive(llevan.map(k => bytes[k])) : []; return (k) => { const i = llevan.indexOf(k); return i < 0 ? null : ids[i]; }; };
  const faltan = (d) => !d.inv || !d.descripcion || !d.persona || !d.cargo;
  const FALTAN = "Faltan datos: No. de inventario, descripción, persona y cargo son obligatorios.";

  app.get(base, sesion, async (req, res) => {
    if (!acceso(req, res)) return;
    try {
      const filas = await q(`SELECT id, no_inventario, descripcion, serie, persona, cargo, unidad, quien, to_char(cuando, 'YYYY-MM-DD HH24:MI') AS cuando, foto_frente IS NOT NULL AS f_frente, foto_lado IS NOT NULL AS f_lado, foto_etiqueta IS NOT NULL AS f_etiqueta FROM TABLA ORDER BY id DESC`);
      const tf = jwt.sign({ proposito: "captura-fotos", tabla }, SECRETO, { expiresIn: "8h" });
      res.json({ ok: true, propia: null, yo: null, soloAgrega: soloAgrega(req.usuario), unidades: UNIDADES, registros: filas.map(({ f_frente, f_lado, f_etiqueta, ...f }) => { const hay = { frente: f_frente, lado: f_lado, etiqueta: f_etiqueta }; return { ...f, fotos: Object.fromEntries(Object.keys(FOTOS_MUDANZA).filter(k => hay[k]).map(k => [k, `api/${nombre}/${f.id}/foto/${k}?t=${tf}`])) }; }) });
    } catch (e) { fallo(res, e, "No se pudo cargar el inventario."); }
  });

  app.post(base, sesion, async (req, res) => {
    if (!acceso(req, res)) return;
    try {
      const d = leerDatos(req);
      if (!UNIDADES[d.unidad]) return res.status(400).json({ ok: false, mensaje: "Elige la unidad presupuestal." });
      if (faltan(d)) return res.status(400).json({ ok: false, mensaje: FALTAN });
      const dup = revisarDuplicado ? await yaEnResguardos(d.inv, 0) : null; if (dup) return res.status(409).json({ ok: false, mensaje: dup });
      const f = leerFotos(req); if (f.error) return res.status(400).json({ ok: false, mensaje: f.error });
      const nf = await subir(f.bytes);
      const [r] = await q(`INSERT INTO TABLA (no_inventario, descripcion, serie, persona, cargo, foto_frente, foto_lado, foto_etiqueta, quien, unidad) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
        [d.inv, d.descripcion, d.serie, d.persona, d.cargo, nf("frente"), nf("lado"), nf("etiqueta"), req.usuario.usuario || "—", d.unidad]);
      res.json({ ok: true, id: r.id });
    } catch (e) { fallo(res, e, "No se pudo guardar el registro."); }
  });

  app.delete(base + "/:id", sesion, async (req, res) => {
    if (!acceso(req, res)) return;
    if (soloAgrega(req.usuario)) return res.status(403).json({ ok: false, mensaje: "Tu usuario solo puede capturar: no edita ni borra registros." });
    try {
      const r = await q(`DELETE FROM TABLA WHERE id = $1 RETURNING id`, [Number(req.params.id) || 0]);
      if (!r.length) return res.status(404).json({ ok: false, mensaje: "Ese registro ya no existe." });
      res.json({ ok: true });
    } catch (e) { fallo(res, e, "No se pudo borrar el registro."); }
  });

  // Editar: datos, unidad y fotos (null = conservar la actual)
  app.put(base + "/:id", sesion, async (req, res) => {
    if (!acceso(req, res)) return;
    if (soloAgrega(req.usuario)) return res.status(403).json({ ok: false, mensaje: "Tu usuario solo puede capturar: no edita ni borra registros." });
    try {
      const id = Number(req.params.id) || 0;
      const [ya] = await q(`SELECT unidad FROM TABLA WHERE id = $1`, [id]);
      if (!ya) return res.status(404).json({ ok: false, mensaje: "Ese registro ya no existe." });
      const d = leerDatos(req); d.unidad = d.unidad || ya.unidad || "";
      if (!UNIDADES[d.unidad]) return res.status(400).json({ ok: false, mensaje: "Elige la unidad presupuestal." });
      if (faltan(d)) return res.status(400).json({ ok: false, mensaje: FALTAN });
      const dup = revisarDuplicado ? await yaEnResguardos(d.inv, id) : null; if (dup) return res.status(409).json({ ok: false, mensaje: dup });
      const f = leerFotos(req); if (f.error) return res.status(400).json({ ok: false, mensaje: f.error });
      const nf = await subir(f.bytes);
      await q(`UPDATE TABLA SET no_inventario = $1, descripcion = $2, serie = $3, persona = $4, cargo = $5, unidad = $6,
        foto_frente = COALESCE($7, foto_frente), foto_lado = COALESCE($8, foto_lado), foto_etiqueta = COALESCE($9, foto_etiqueta) WHERE id = $10`,
        [d.inv, d.descripcion, d.serie, d.persona, d.cargo, d.unidad, nf("frente"), nf("lado"), nf("etiqueta"), id]);
      res.json({ ok: true });
    } catch (e) { fallo(res, e, "No se pudo guardar el cambio."); }
  });

  // Agregar (o cambiar) una foto de un bien ya capturado
  app.post(base + "/:id/foto/:tipo", sesion, async (req, res) => {
    if (!acceso(req, res)) return;
    const col = FOTOS_MUDANZA[req.params.tipo]; if (!col) return res.status(404).json({ ok: false, mensaje: "Tipo de foto desconocido." });
    try {
      const id = Number(req.params.id) || 0, b = fotoMudanza(req.body?.foto);
      if (!b) return res.status(400).json({ ok: false, mensaje: "La foto no es válida. Vuelve a tomarla." });
      const [ya] = await q(`SELECT ${col} AS img FROM TABLA WHERE id = $1`, [id]);
      if (!ya) return res.status(404).json({ ok: false, mensaje: "Ese registro ya no existe." });
      if (ya.img && soloAgrega(req.usuario)) return res.status(403).json({ ok: false, mensaje: "Esa foto ya está guardada; tu usuario no la puede cambiar." });
      const [fid] = await subirFotosDrive([b]);
      await q(`UPDATE TABLA SET ${col} = $1 WHERE id = $2`, [fid, id]);
      res.json({ ok: true });
    } catch (e) { fallo(res, e, "No se pudo guardar la foto."); }
  });

  app.get(base + "/:id/foto/:tipo", async (req, res) => {
    try { const t = jwt.verify(String(req.query.t || ""), SECRETO); if (!(t.proposito === "fotos" || (t.proposito === "captura-fotos" && t.tabla === tabla))) throw 0; } catch (e) { return res.status(401).end(); }
    const col = FOTOS_MUDANZA[req.params.tipo]; if (!col) return res.status(404).end();
    try {
      const [f] = await q(`SELECT ${col} AS img FROM TABLA WHERE id = $1`, [Number(req.params.id) || 0]);
      if (!f || !f.img) return res.status(404).end();
      res.set("Cache-Control", "private, max-age=86400").redirect(302, urlDrive(f.img));
    } catch (e) { fallo(res, e, "No se pudo cargar la foto."); }
  });
}
const esMoy = (u) => u.usuario === "moy_aispuro";
rutasCaptura("mudanza", "mudanza_inventario", esMoy);
// Aviso inmediato al escribir el No. de inventario en Captura general
app.get("/api/general/revisar", sesion, async (req, res) => {
  if (!(esMoy(req.usuario) || req.usuario.rol === "general")) return res.status(403).json({ ok: false, mensaje: "Tu usuario no tiene acceso a este apartado." });
  try { res.json({ ok: true, aviso: await yaEnResguardos(String(req.query.inv || "").slice(0, 40), req.query.id) }); } catch (e) { fallo(res, e, "No se pudo revisar."); }
});
rutasCaptura("general", "captura_general", (u) => esMoy(u) || u.rol === "general", true, (u) => u.rol === "general");

// ── Quitar (o regresar) un bien del apartado "Capturar datos"
app.post("/api/bienes/:inv/omitir-captura", sesion, async (req, res) => {
  if (req.soloCaptura || req.soloComprobar) return res.status(403).json({ ok: false, mensaje: "Tu usuario no puede cambiar este apartado." });
  try {
    const inv = String(req.params.inv), quitar = req.body?.quitar !== false;
    if (quitar) await sql`INSERT INTO captura_omitida (no_inventario, quien) VALUES (${inv}, ${req.usuario.usuario || "—"}) ON CONFLICT (no_inventario) DO NOTHING`;
    else await sql`DELETE FROM captura_omitida WHERE no_inventario = ${inv}`;
    res.json({ ok: true, captura_omitida: quitar });
  } catch (e) { fallo(res, e, "No se pudo actualizar el apartado."); }
});

// ── Completar los datos de la ficha (solo rol completo). Se guarda solo lo que difiere del origen.
app.post("/api/bienes/:inv/datos", sesion, async (req, res) => {
  if (req.soloCaptura || req.soloComprobar) return res.status(403).json({ ok: false, mensaje: "Tu usuario no puede completar fichas." });
  try {
    const inv = String(req.params.inv);
    const [b] = await sql`SELECT *, to_char(fecha_adquisicion, 'YYYY-MM-DD') AS fecha_adquisicion FROM bienes WHERE no_inventario = ${inv}`;
    if (!b) return res.status(404).json({ ok: false, mensaje: "Ese bien no existe." });
    const entrada = req.body?.datos || {}, datos = {};
    for (const c of CAMPOS_FICHA) {
      let v = entrada[c];
      if (v === undefined || v === null) continue;
      v = String(v).trim().slice(0, 300);
      if (!v) continue;
      if (c === "fecha_adquisicion" && !/^\d{4}-\d{2}-\d{2}$/.test(v)) return res.status(400).json({ ok: false, mensaje: "La fecha de adquisición no es válida." });
      if (c === "moi") { const n = Number(v.replace(/[$,\s]/g, "")); if (!isFinite(n) || n < 0) return res.status(400).json({ ok: false, mensaje: "El monto original no es válido." }); v = n; }
      const orig = c === "moi" ? Number(b.moi) || 0 : String(b[c] ?? "").trim();
      if (v !== orig) datos[c] = v;
    }
    const quien = req.usuario.usuario || "—";
    if (!Object.keys(datos).length) await sql`DELETE FROM ficha_capturas WHERE no_inventario = ${inv}`;
    else await sql`INSERT INTO ficha_capturas (no_inventario, datos, quien) VALUES (${inv}, ${JSON.stringify(datos)}::jsonb, ${quien})
      ON CONFLICT (no_inventario) DO UPDATE SET datos = EXCLUDED.datos, quien = EXCLUDED.quien, cuando = now()`;
    programarFicha(inv);
    res.json({ ok: true, datos, ficha_generando: generacion.get(inv),
      datos_completados: Object.keys(datos).length ? { quien, cuando: new Date().toISOString().slice(0, 16).replace("T", " "), campos: Object.keys(datos) } : null });
  } catch (e) { fallo(res, e, "No se pudieron guardar los datos de la ficha."); }
});

// ── Generación de la ficha en segundo plano: PDF -> Drive (guardarVarios) -> carpeta del bien (guardarCarpeta)
const generacion = new Map();   // inv -> { estado: "generando"|"lista"|"error", cuando, error? }
const pendientes = new Set(), enCurso = new Set();
function programarFicha(inv) {
  generacion.set(inv, { estado: "generando", cuando: new Date().toISOString() });
  if (enCurso.has(inv)) { pendientes.add(inv); return; }
  enCurso.add(inv);
  (async () => {
    do {
      pendientes.delete(inv);
      try { await generarFicha(inv); generacion.set(inv, { estado: "lista", cuando: new Date().toISOString() }); }
      catch (e) { console.error("Ficha automática", inv, e); generacion.set(inv, { estado: "error", cuando: new Date().toISOString(), error: e.message }); }
    } while (pendientes.has(inv));
    enCurso.delete(inv);
  })();
}
async function appsScript(cuerpo) {
  if (!process.env.APPS_SCRIPT_FICHAS_URL) throw new Error("Falta APPS_SCRIPT_FICHAS_URL");
  let ultimo;
  for (let k = 1; k <= 3; k++) {
    try {
      const r = await fetch(process.env.APPS_SCRIPT_FICHAS_URL, { method: "POST", headers: { "Content-Type": "application/json" }, redirect: "follow",
        signal: AbortSignal.timeout(120000), body: JSON.stringify({ ...cuerpo, clave: process.env.APPS_SCRIPT_FICHAS_CLAVE }) });
      const t = await r.text(); let d;
      try { d = JSON.parse(t); } catch (e) { throw new Error("Apps Script respondió: " + t.slice(0, 120)); }
      if (!d.ok) throw new Error(d.error || "Apps Script falló");
      return d;
    } catch (e) { ultimo = e; await new Promise(r => setTimeout(r, 2000 * k)); }
  }
  throw ultimo;
}
// Archivos en Drive (la base solo guarda el id). Fotos: acción guardarFotos; otros: guardarArchivos.
const urlDrive = id => "https://lh3.googleusercontent.com/d/" + id + "=w1400";
async function subirFotosDrive(bufs) {
  const d = await appsScript({ accion: "guardarFotos", fotos: bufs.map(b => ({ nombre: crypto.randomBytes(12).toString("hex") + ".jpg", jpg_base64: b.toString("base64") })) });
  return d.resultados.map(r => { if (!r.ok || !r.id) throw new Error(r.error || "Drive no devolvió el id"); return r.id; });
}
async function bajarDrive(id) {
  const r = await fetch("https://drive.google.com/uc?export=download&id=" + encodeURIComponent(id), { redirect: "follow", signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw new Error("Drive " + r.status);
  return Buffer.from(await r.arrayBuffer());
}
async function bajarImagen(url) {
  const r = await fetch(url, { headers: { Accept: "image/jpeg,image/png" }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`Foto ${r.status}: ${url}`);
  return Buffer.from(await r.arrayBuffer());
}
const FRONT_PUBLICO = "https://bienes-baja-sebiso.netlify.app/";
async function armarFicha(inv) {
  const [alta] = await sql`SELECT 1 FROM bienes_nuevos WHERE no_inventario = ${inv} AND origen = 'alta'`;
  const [b] = alta ? [] : await sql`SELECT b.*, to_char(b.fecha_adquisicion, 'YYYY-MM-DD') AS fecha_adquisicion, fc.datos AS fc_datos FROM bienes b LEFT JOIN ficha_capturas fc USING (no_inventario) WHERE b.no_inventario = ${inv}`;
  if (!b) {   // Bienes sin inventario (tabla bienes_nuevos): ficha armada al momento con sus datos y sus 3 fotos de Drive
    const [n] = await sql`SELECT * FROM bienes_nuevos WHERE no_inventario = ${inv}`;
    if (!n) throw new Error("El bien no existe");
    const fotos = await Promise.all((n.foto_ids || []).map(id => bajarImagen(urlDrive(id)).catch(e => { console.error(e.message); return null; })));
    const alta = n.origen === "alta";   // con No. de inventario: padrón = su estatus; estatus contable Baja=M, Reaprovechamiento=B
    return { pdf: await fichaPdf({ ...n, padron: alta ? n.clasificacion : "Bienes sin inventario", estatus_contable: alta && n.clasificacion === "Para reaprovechamiento" ? "B" : "M" }, fotos), fotos };
  }
  const bien = { ...b, ...(b.fc_datos || {}) };
  const origen = await sql`SELECT COALESCE('https://lh3.googleusercontent.com/d/' || d.drive_id || '=w1400', ${FRONT_PUBLICO} || f.ruta) AS url FROM fotos f
    LEFT JOIN fotos_drive d ON d.nombre = substring(f.ruta from '[^/]+$') WHERE f.no_inventario = ${inv} ORDER BY f.orden LIMIT 3`;
  const fotos = origen.length
    ? await Promise.all(origen.map(o => bajarImagen(o.url).catch(e => { console.error(e.message); return null; })))
    : await Promise.all((await sql`SELECT drive_id FROM fotos_capturadas WHERE no_inventario = ${inv} ORDER BY orden`).map(f => bajarImagen(urlDrive(f.drive_id)).catch(e => { console.error(e.message); return null; })));
  return { pdf: await fichaPdf(bien, fotos), fotos };
}
async function generarFicha(inv) {
  const { pdf, fotos } = await armarFicha(inv);
  const d = await appsScript({ accion: "guardarVarios", fichas: [{ no_inventario: inv, pdf_base64: pdf.toString("base64"), origen: "sistema" }] });
  const r = (d.resultados || [])[0];
  if (!r || !r.ok || !r.id) throw new Error((r && r.error) || "Drive no devolvió el id de la ficha");
  await sql`UPDATE bienes SET pdf_drive_id = ${r.id}, ficha_pendiente = false WHERE no_inventario = ${inv}`;
  cachePdf.set(inv, { id: r.id, bytes: pdf, hasta: Date.now() + 30 * 60000 });
  const archivos = fotos.map((f, i) => f && { nombre: `${inv} img ${i + 1}.jpg`, mime: f[0] === 0x89 ? "image/png" : "image/jpeg", base64: f.toString("base64") }).filter(Boolean);
  archivos.push({ nombre: `FICHA_${inv}.pdf`, mime: "application/pdf", base64: pdf.toString("base64") });
  await appsScript({ accion: "guardarCarpeta", inventario: inv, archivos });
}

app.get("/api/ficha/:inv/estado", sesion, (req, res) => res.json({ ok: true, ficha_generando: generacion.get(String(req.params.inv)) || null }));

app.get("/api/foto/:inv/:orden", async (req, res) => {
  try { if (jwt.verify(String(req.query.t || ""), SECRETO).proposito !== "fotos") throw 0; } catch (e) { return res.status(401).end(); }
  try {
    const [f] = await sql`SELECT drive_id FROM fotos_capturadas WHERE no_inventario = ${String(req.params.inv)} AND orden = ${Number(req.params.orden) || 0}`;
    if (!f) return res.status(404).end();
    res.set("Cache-Control", "private, max-age=86400").redirect(302, urlDrive(f.drive_id));
  } catch (e) { fallo(res, e, "No se pudo cargar la foto."); }
});

// ── Ficha técnica en PDF. Paso 1 (con sesión): un enlace que dura 5 min. Paso 2: el PDF, pedido a Drive y guardado un rato en memoria.
app.get("/api/ficha/:inv/enlace", sesion, (req, res) => {
  if (req.soloCaptura) return res.status(403).json({ ok: false, mensaje: "Tu usuario solo captura fotos." });
  const inv = String(req.params.inv).replace(/[^A-Za-z0-9-]/g, "");
  res.json({ ok: true, url: `/api/ficha/${encodeURIComponent(inv)}/pdf?t=${jwt.sign({ proposito: "ficha", inv }, SECRETO, { expiresIn: "5m" })}` });
});

const cachePdf = new Map();   // inv -> { bytes, hasta }
async function pdfDeDrive(inv, id) {
  const c = cachePdf.get(inv);
  if (c && c.hasta > Date.now() && (!id || c.id === id)) return c.bytes;   // la caché vale solo para la versión vigente
  if (id) try {
    const bytes = await bajarDrive(id);
    if (bytes.slice(0, 5).toString() === "%PDF-") {
      if (cachePdf.size > 150) cachePdf.delete(cachePdf.keys().next().value);
      cachePdf.set(inv, { id, bytes, hasta: Date.now() + 30 * 60000 });
      return bytes;
    }
  } catch (e) { console.error("Ficha por id", inv, e.message); }
  if (!process.env.APPS_SCRIPT_FICHAS_URL) throw new Error("Falta APPS_SCRIPT_FICHAS_URL");
  let ultimo;
  for (let intento = 1; intento <= 3; intento++) {
    try {
      const r = await fetch(process.env.APPS_SCRIPT_FICHAS_URL, {
        method: "POST", headers: { "Content-Type": "application/json" }, redirect: "follow", signal: AbortSignal.timeout(40000),
        body: JSON.stringify({ accion: "obtener", no_inventario: inv, clave: process.env.APPS_SCRIPT_FICHAS_CLAVE }),
      });
      const d = await r.json();   // Apps Script a veces responde una página de error HTML: se reintenta
      if (!d.ok) { const e = new Error(d.error || "Drive no devolvió la ficha"); e.definitivo = /no tiene ficha/.test(d.error || ""); throw e; }
      const bytes = Buffer.from(d.pdf_base64, "base64");
      if (cachePdf.size > 150) cachePdf.delete(cachePdf.keys().next().value);
      cachePdf.set(inv, { id, bytes, hasta: Date.now() + 30 * 60000 });
      return bytes;
    } catch (e) {
      ultimo = e;
      if (e.definitivo) break;
      await new Promise(r => setTimeout(r, 1200 * intento));
    }
  }
  throw ultimo;
}

app.get("/api/ficha/:inv/pdf", async (req, res) => {
  let t;
  try { t = jwt.verify(String(req.query.t || ""), SECRETO); } catch (e) { return res.status(401).send("El enlace de la ficha venció. Vuelve a abrirla desde el sistema."); }
  if (t.proposito !== "ficha" || t.inv !== req.params.inv) return res.status(401).send("Enlace no válido.");
  const enviar = (bytes) => {
    res.set({ "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="FICHA_${t.inv}.pdf"`, "Cache-Control": "no-store" });
    res.send(bytes);
  };
  try {
    const [p] = await sql`SELECT ficha_pendiente, pdf_drive_id FROM bienes WHERE no_inventario = ${t.inv}`;
    if (!p || p.ficha_pendiente) {   // Bienes sin inventario, o aún no se resube a Drive: se arma al momento con los datos vigentes
      const c = cachePdf.get(t.inv);
      if (c && c.hasta > Date.now()) return enviar(c.bytes);
      const { pdf } = await armarFicha(t.inv);
      if (cachePdf.size > 150) cachePdf.delete(cachePdf.keys().next().value);
      cachePdf.set(t.inv, { bytes: pdf, hasta: Date.now() + 10 * 60000 });
      return enviar(pdf);
    }
    enviar(await pdfDeDrive(t.inv, p && p.pdf_drive_id));
  } catch (e) {
    // En local, mientras se suben a Drive: el PDF generado en public/p o public/q
    if (fs.existsSync(FRONT)) {
      const [b] = await sql`SELECT pdf FROM bienes WHERE no_inventario = ${t.inv}`.catch(() => []);
      const local = b && b.pdf && path.join(FRONT, b.pdf);
      if (local && fs.existsSync(local)) return enviar(fs.readFileSync(local));
    }
    console.error("Ficha", t.inv, e.message);
    res.status(e.definitivo ? 404 : 502).send(e.definitivo ? "Este bien todavía no tiene su ficha técnica en Drive." : "Drive no respondió. Intenta de nuevo en unos segundos.");
  }
});

// ── Bienes para Baja (2026-12-09): clon del Alta de bienes, en su propia base (bienes_para_baja). Lo usan el rol "para-baja" y moy_aispuro.
// No. de inventario obligatorio (si ya existe se reescribe), descripción y 3 fotos obligatorias; estado físico opcional; siempre Baja definitiva.
sqlPB`CREATE TABLE IF NOT EXISTS bienes_para_baja (
  no_inventario TEXT PRIMARY KEY, descripcion TEXT, marca TEXT, modelo TEXT, serie TEXT, material TEXT, color TEXT, ubicacion TEXT, unidad_presupuestal TEXT, adscripcion TEXT,
  estado_fisico TEXT, caracteristicas TEXT, clasificacion TEXT NOT NULL DEFAULT 'Baja definitiva', foto_ids TEXT[] NOT NULL DEFAULT '{}',
  quien TEXT NOT NULL, cuando TIMESTAMPTZ NOT NULL DEFAULT now(), registro_op TEXT)`.catch(e => console.error("bienes_para_baja:", e.message));
function paraBaja(req, res, next) {
  if (req.usuario.rol === "para-baja" || req.usuario.usuario === "moy_aispuro") return next();
  res.status(403).json({ ok: false, mensaje: "Tu usuario no tiene acceso a Bienes para Baja." });
}
app.get("/api/para-baja/bienes", sesion, paraBaja, async (req, res) => {
  try {
    const filas = await sqlPB`SELECT * FROM bienes_para_baja ORDER BY cuando DESC`;
    res.json({ ok: true, rol: "existencia", alta: true, para_baja: true, bienes: filas.map(({ foto_ids, quien, cuando, registro_op, ...a }) => ({ ...a, moi: 0, independiente: true, registrado_por: quien, registrado_en: new Date(cuando).toISOString(),
      fotos: (foto_ids || []).map(id => `https://lh3.googleusercontent.com/d/${id}=w1400`), clasificacion_bien: a.clasificacion, existencia: null, tiene_pdf: true, puede_capturar_fotos: false, avisos: [], filas: [] })) });
  } catch (e) { fallo(res, e, "No se pudieron cargar los bienes."); }
});
app.post("/api/para-baja/nuevo", sesion, paraBaja, async (req, res) => {
  try {
    const d = req.body?.datos || {}, opId = String(req.body?.opId || "").slice(0, 80);
    const t = (k, max = 300) => String(d[k] ?? "").trim().slice(0, max) || null;
    const inv = String(d.no_inventario ?? "").trim().toUpperCase().replace(/\s+/g, "");
    if (!/^[A-Z0-9-]{1,30}$/.test(inv)) return res.status(400).json({ ok: false, mensaje: "Falta el No. de inventario (solo números, letras y guion)." });
    if (!t("descripcion")) return res.status(400).json({ ok: false, mensaje: "Falta la descripción." });
    const edo = t("estado_fisico", 40);
    if (edo && !["Bueno", "Regular", "Malo", "Inservible"].includes(edo)) return res.status(400).json({ ok: false, mensaje: "Estado físico no válido." });
    if (opId) { const [ya] = await sqlPB`SELECT no_inventario FROM bienes_para_baja WHERE registro_op = ${opId}`; if (ya) return res.json({ ok: true, repetido: true, no_inventario: ya.no_inventario }); }
    const fotos = (Array.isArray(req.body?.fotos) ? req.body.fotos : []).filter(Boolean).slice(0, 3);
    if (fotos.length < 3) return res.status(400).json({ ok: false, mensaje: "Faltan fotos: se necesitan las 3." });
    const bytes = fotos.map(f => { const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(f)); return m ? Buffer.from(m[1], "base64") : null; });
    if (bytes.some(x => !x || x.length < 2000 || x.length > 4 * 1024 * 1024 || x[0] !== 0xff || x[1] !== 0xd8)) return res.status(400).json({ ok: false, mensaje: "Alguna foto no es válida." });
    const ids = await subirFotosDrive(bytes);
    await sqlPB`DELETE FROM bienes_para_baja WHERE no_inventario = ${inv}`;
    await sqlPB`INSERT INTO bienes_para_baja (no_inventario, descripcion, marca, modelo, serie, material, color, ubicacion, unidad_presupuestal, adscripcion, estado_fisico, caracteristicas, foto_ids, quien, registro_op)
      VALUES (${inv}, ${t("descripcion")}, ${t("marca")}, ${t("modelo")}, ${t("serie")}, ${t("material")}, ${t("color")}, ${t("ubicacion")}, ${t("unidad_presupuestal")}, ${t("adscripcion")}, ${edo}, ${t("caracteristicas", 1000)},
        ${ids}, ${req.usuario.usuario || "—"}, ${opId || null})`;
    cachePdf.delete("pb:" + inv);
    res.json({ ok: true, no_inventario: inv, fotos: ids.length });
  } catch (e) { fallo(res, e, "No se pudo registrar el bien."); }
});
// Editar un registro (2026-12-09): datos y, si se mandan, fotos nuevas por casilla (null = se queda la que tenía). Puede cambiar el No. de inventario.
app.post("/api/para-baja/editar", sesion, paraBaja, async (req, res) => {
  try {
    const d = req.body?.datos || {}, orig = String(req.body?.original ?? "").trim().toUpperCase();
    const t = (k, max = 300) => String(d[k] ?? "").trim().slice(0, max) || null;
    const inv = String(d.no_inventario ?? "").trim().toUpperCase().replace(/\s+/g, "");
    if (!/^[A-Z0-9-]{1,30}$/.test(inv)) return res.status(400).json({ ok: false, mensaje: "Falta el No. de inventario (solo números, letras y guion)." });
    if (!t("descripcion")) return res.status(400).json({ ok: false, mensaje: "Falta la descripción." });
    const edo = t("estado_fisico", 40);
    if (edo && !["Bueno", "Regular", "Malo", "Inservible"].includes(edo)) return res.status(400).json({ ok: false, mensaje: "Estado físico no válido." });
    const [actual] = await sqlPB`SELECT foto_ids FROM bienes_para_baja WHERE no_inventario = ${orig}`;
    if (!actual) return res.status(404).json({ ok: false, mensaje: "Ese registro ya no existe." });
    if (inv !== orig) { const [ya] = await sqlPB`SELECT 1 FROM bienes_para_baja WHERE no_inventario = ${inv}`; if (ya) return res.status(409).json({ ok: false, mensaje: `Ya hay un bien registrado con el No. ${inv}.` }); }
    const entrada = (Array.isArray(req.body?.fotos) ? req.body.fotos : []).slice(0, 3);
    const ids = [0, 1, 2].map(i => (actual.foto_ids || [])[i] || null), nuevas = [];
    for (let i = 0; i < 3; i++) {
      if (!entrada[i]) continue;
      const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(entrada[i])), x = m ? Buffer.from(m[1], "base64") : null;
      if (!x || x.length < 2000 || x.length > 4 * 1024 * 1024 || x[0] !== 0xff || x[1] !== 0xd8) return res.status(400).json({ ok: false, mensaje: "Alguna foto no es válida." });
      nuevas.push([i, x]);
    }
    if (nuevas.length) { const sub = await subirFotosDrive(nuevas.map(n => n[1])); nuevas.forEach(([i], k) => { ids[i] = sub[k]; }); }
    if (ids.some(x => !x)) return res.status(400).json({ ok: false, mensaje: "Faltan fotos: se necesitan las 3." });
    await sqlPB`UPDATE bienes_para_baja SET no_inventario = ${inv}, descripcion = ${t("descripcion")}, marca = ${t("marca")}, modelo = ${t("modelo")}, serie = ${t("serie")}, material = ${t("material")}, color = ${t("color")},
      ubicacion = ${t("ubicacion")}, unidad_presupuestal = ${t("unidad_presupuestal")}, adscripcion = ${t("adscripcion")}, estado_fisico = ${edo}, caracteristicas = ${t("caracteristicas", 1000)}, foto_ids = ${ids}
      WHERE no_inventario = ${orig}`;
    cachePdf.delete("pb:" + orig); cachePdf.delete("pb:" + inv);
    res.json({ ok: true, no_inventario: inv, fotos: ids.map(id => `https://lh3.googleusercontent.com/d/${id}=w1400`) });
  } catch (e) { fallo(res, e, "No se pudo guardar el cambio."); }
});
app.get("/api/para-baja/ficha/:inv/estado", sesion, paraBaja, (req, res) => res.json({ ok: true, ficha_generando: null }));
app.get("/api/para-baja/ficha/:inv/enlace", sesion, paraBaja, (req, res) => {
  const inv = String(req.params.inv).replace(/[^A-Za-z0-9-]/g, "");
  res.json({ ok: true, url: `/api/para-baja/ficha/${encodeURIComponent(inv)}/pdf?t=${jwt.sign({ proposito: "ficha-pb", inv }, SECRETO, { expiresIn: "5m" })}` });
});
app.get("/api/para-baja/ficha/:inv/pdf", async (req, res) => {
  let t;
  try { t = jwt.verify(String(req.query.t || ""), SECRETO); } catch (e) { return res.status(401).send("El enlace de la ficha venció. Vuelve a abrirla desde el sistema."); }
  if (t.proposito !== "ficha-pb" || t.inv !== req.params.inv) return res.status(401).send("Enlace no válido.");
  try {
    const k = "pb:" + t.inv, c = cachePdf.get(k);
    let pdf = c && c.hasta > Date.now() ? c.bytes : null;
    if (!pdf) {
      const [n] = await sqlPB`SELECT * FROM bienes_para_baja WHERE no_inventario = ${t.inv}`;
      if (!n) return res.status(404).send("El bien no existe.");
      const fotos = await Promise.all((n.foto_ids || []).map(id => bajarImagen(urlDrive(id)).catch(e => { console.error(e.message); return null; })));
      pdf = await fichaPdf({ ...n, padron: "Baja definitiva", estatus_contable: "M" }, fotos);
      if (cachePdf.size > 150) cachePdf.delete(cachePdf.keys().next().value);
      cachePdf.set(k, { bytes: pdf, hasta: Date.now() + 10 * 60000 });
    }
    res.set({ "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="FICHA_${t.inv}.pdf"`, "Cache-Control": "no-store" }).send(pdf);
  } catch (e) { console.error("Ficha para baja", t.inv, e.message); res.status(502).send("No se pudo armar la ficha. Intenta de nuevo en unos segundos."); }
});

// ── Vehículos (2026-12-09): base aparte (vehiculos), sub-apartados Arrendado / Propio / Comodato. Ver servidor/vehiculos.js
registrarVehiculos(app, { sesion, jwt, SECRETO, subirFotosDrive, bajarImagen, urlDrive, fallo });

// El asistente guarda su apariencia en el navegador; aquí solo se responde para que no marque error
app.all("/api/auth/preferencias", (req, res) => res.json({}));
app.use("/api", (req, res) => res.status(404).json({ ok: false, mensaje: "Ruta no encontrada" }));

// Solo en local: el front
const FRONT = path.join(__dirname, "..", "public");
if (fs.existsSync(FRONT)) app.use(express.static(FRONT));

const PUERTO = process.env.PORT || 4310;
app.listen(PUERTO, () => console.log(`Bienes en http://localhost:${PUERTO}`));
