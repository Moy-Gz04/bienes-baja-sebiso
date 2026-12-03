// Empareja el nombre capturado en Inventario · Mudanza con una persona de Resguardos (sin títulos, acentos ni erratas leves)
const TITULOS = new Set(["LIC", "ING", "MTRA", "MTRO", "DR", "DRA", "C", "IF", "I", "F", "ARQ", "PROF", "PROFA", "CP", "MVZ", "LIC.", "DE", "LA", "DEL", "LOS", "Y"]);
const fichas = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z ]/g, " ").split(/\s+/).filter(w => w.length > 1 && !TITULOS.has(w));
const lev = (a, b) => { const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length]; };
const igual = (a, b) => a === b || (a.length >= 5 && b.length >= 5 && lev(a, b) <= 1);
// Si el nombre empata con varias personas (p. ej. alguien registrado en dos áreas), decide el área de la unidad presupuestal capturada
const letras = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z]/g, "");
function emparejar(personas) {
  const lista = personas.filter(p => !p.vacante).map(p => ({ id: p.id, t: fichas(p.nombre), area: letras(p.area) }));
  const memo = new Map();
  return (nombre, area) => {
    const clave = nombre + "|" + (area || "");
    if (memo.has(clave)) return memo.get(clave);
    const t = fichas(nombre); let pm = 0, mejores = [];
    for (const p of lista) {
      const n = t.filter(w => p.t.some(v => igual(w, v))).length;
      if (n < 2 || n < Math.min(t.length, p.t.length) - 1) continue;
      const s = n / Math.max(t.length, p.t.length);
      if (s > pm) { pm = s; mejores = [p]; } else if (s === pm) mejores.push(p);
    }
    if (mejores.length > 1 && area) { const a = letras(area), en = mejores.filter(p => p.area === a); if (en.length) mejores = en; }
    const r = mejores.length === 1 ? mejores[0].id : null; memo.set(clave, r); return r;
  };
}
module.exports = { emparejar };
