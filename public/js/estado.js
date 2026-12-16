/** Estado compartido de la sala y utilidades pequeñas que usan todos los módulos. */

export const $ = (id) => document.getElementById(id);

export const esMovil = /Android|iPhone|iPad/i.test(navigator.userAgent)
  || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));

export const guardado = {
  leer(clave) { try { return localStorage.getItem(clave); } catch { return null; } },
  escribir(clave, valor) { try { localStorage.setItem(clave, valor); } catch {} },
};

/** Cada pestaña tiene su id; sobrevive a recargar, así la sala la reconoce al volver. */
function idDePestana() {
  try {
    let id = sessionStorage.getItem("id");
    if (!id) sessionStorage.setItem("id", (id = crypto.randomUUID()));
    return id;
  } catch {
    return crypto.randomUUID();
  }
}

export const sala = {
  miId: idDePestana(),
  visor: false,        // aparato solo para mirar: sin micrófono ni sonido
  mic: null,           // pista de micrófono
  pantalla: null,      // pista de la pantalla que comparto
  calidad: "nitido",
  ice: [],             // servidores STUN/TURN
  pares: new Map(),    // id -> conexión con otro aparato
  bytesCerrados: 0,    // datos de conexiones que ya terminaron
};

/* Eventos internos: así los módulos se avisan sin depender unos de otros. */
const oyentes = new Map();
export function en(evento, fn) {
  if (!oyentes.has(evento)) oyentes.set(evento, []);
  oyentes.get(evento).push(fn);
}
export function emitir(evento, ...args) {
  for (const fn of oyentes.get(evento) ?? []) fn(...args);
}

export function avisar(texto) {
  const aviso = document.createElement("div");
  aviso.textContent = texto;
  $("avisos").append(aviso);
  setTimeout(() => aviso.remove(), 3500);
}

export function ponerEstado(texto, bien = false) {
  $("estado").textContent = texto;
  $("punto").classList.toggle("bien", bien);
}
