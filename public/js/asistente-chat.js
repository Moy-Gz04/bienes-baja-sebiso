// MiniSEBISO como asistente con chat (mismo diseño que Entrega). Cada apartado lo arma con:
//   AsistenteChat({ subtitulo, saludo, aviso, placeholder, sugerencias, responder(pregunta, ayudas) })
// responder devuelve [html, acciones?]; acciones = [[htmlBoton, fn], …]. Al tocar una acción el chat se cierra.
window.AsistenteChat = function ({ subtitulo, saludo, aviso, placeholder, sugerencias, responder }) {
  const M = window.MiniSEBISO; if (!M) return;
  const e$ = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const nz = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const n = (x) => Number(x || 0).toLocaleString("es-MX");
  const hoy = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
  const diaDe = (iso) => iso ? new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" }) : "";
  const hora = (iso) => iso ? new Date(iso).toLocaleString("es-MX", { timeZone: "America/Mexico_City", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "";

  const panel = document.createElement("section");
  panel.className = "en-chat"; panel.hidden = true; panel.setAttribute("aria-label", "Asistente MiniSEBISO");
  panel.innerHTML = `
    <header><div class="en-chat-ava"><span></span><span></span></div><div><b>MiniSEBISO</b><small>${e$(subtitulo)}</small></div>
      <button type="button" class="en-chat-x" aria-label="Cerrar asistente"><i class="bi bi-x-lg"></i></button></header>
    <div class="en-chat-msgs" aria-live="polite"></div>
    <div class="en-chat-sug"></div>
    <form class="en-chat-form"><input type="text" autocomplete="off" enterkeyhint="send" placeholder="${e$(placeholder)}" aria-label="Escribe tu pregunta">
      <button type="submit" aria-label="Enviar"><i class="bi bi-send-fill"></i></button></form>`;
  document.body.appendChild(panel);
  const msgs = panel.querySelector(".en-chat-msgs"), inp = panel.querySelector("input");

  function cerrar() { panel.hidden = true; }
  function burbuja(html, mio, acciones) {
    const d = document.createElement("div"); d.className = "en-chat-m" + (mio ? " mio" : "");
    d.innerHTML = `<div class="en-chat-b">${html}</div>`;
    if (acciones?.length) {
      const a = document.createElement("div"); a.className = "en-chat-acc";
      acciones.forEach(([txt, fn]) => { const b = document.createElement("button"); b.type = "button"; b.innerHTML = txt; b.onclick = () => { cerrar(); fn(); }; a.appendChild(b); });
      d.appendChild(a);
    }
    msgs.appendChild(d); msgs.scrollTop = msgs.scrollHeight;
  }
  function sugerir() {
    const s = panel.querySelector(".en-chat-sug"); s.innerHTML = "";
    sugerencias.forEach(t => { const b = document.createElement("button"); b.type = "button"; b.textContent = t; b.onclick = () => preguntar(t); s.appendChild(b); });
  }
  const ayudas = { e$, nz, n, hoy, diaDe, hora, tiene: (t, ...p) => p.some(x => t.includes(x)) };
  function preguntar(q) {
    q = String(q || "").trim(); if (!q) return;
    burbuja(e$(q), true); inp.value = "";
    let r; try { r = responder(q, ayudas); } catch (x) { r = ["Algo salió mal al buscar eso. Intenta de nuevo."]; }
    setTimeout(() => burbuja(r[0], false, r[1]), 180);
  }
  function abrir() {
    panel.hidden = false; M.callar && M.callar();
    if (!msgs.children.length) { burbuja(saludo); sugerir(); }
    if (!matchMedia("(pointer: coarse)").matches) inp.focus();
  }
  M.alTocarEsquina = () => (panel.hidden ? abrir() : cerrar());
  panel.querySelector(".en-chat-x").onclick = cerrar;
  panel.querySelector("form").onsubmit = (ev) => { ev.preventDefault(); preguntar(inp.value); };
  panel.addEventListener("keydown", (ev) => { ev.stopPropagation(); if (ev.key === "Escape") cerrar(); });
  if (aviso) setTimeout(() => M.decir && M.decir(aviso, { duracion: 4000 }), 1500);
};
