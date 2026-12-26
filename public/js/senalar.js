/** Señalar: quien mira marca un punto y quien comparte lo recibe con un recorte nítido de su propia pantalla. */
import { sala, en, emitir } from "./estado.js";
import { mandar, mandarPuntero } from "./pares.js";
import { cuadroActual } from "./medios.js";
import { alertar } from "./avisos.js";
import { sonar } from "./audio.js";
import { marcarEnPantalla } from "./escritorio.js";

const RECORTE = { ancho: 480, alto: 270 };
const CADA_CURSOR_MS = 60;
const ENTRE_SENALES_MS = 400;

/* ---------- quien mira ---------- */
/** v: punto del video en fracciones; p: dónde se tocó dentro de la caja, para dibujar la onda. */
export function senalar(par, v, caja, p) {
  if (!par?.activa || par.pausada || !v) return;
  if (mandar(par, { tipo: "senala", x: v.x, y: v.y })) onda(caja, p);
}

/** Manda como mucho uno cada 60 ms, pero la última posición siempre llega. */
let ultimoCursor = 0, relojCursor = 0;
export function moverCursor(par, v) {
  clearTimeout(relojCursor);
  if (!par?.activa) return;
  const falta = CADA_CURSOR_MS - (performance.now() - ultimoCursor);
  if (falta > 0) { relojCursor = setTimeout(moverCursor, falta, par, v); return; }
  ultimoCursor = performance.now();
  mandarPuntero(par, v ? { x: +v.x.toFixed(4), y: +v.y.toFixed(4) } : { fuera: true });
}

function onda(caja, { x, y }) {
  const o = caja.ownerDocument.createElement("div");
  o.className = "onda";
  o.style.cssText = `position:absolute;left:${x - 22}px;top:${y - 22}px;width:44px;height:44px;border:3px solid #ff5c8a;border-radius:50%;pointer-events:none;z-index:4;box-sizing:border-box`;
  caja.append(o);
  o.animate([{ transform: "scale(.2)", opacity: 1 }, { transform: "scale(1.5)", opacity: 0 }], { duration: 700, easing: "ease-out" }).onfinish = () => o.remove();
}

/* ---------- quien comparte ---------- */
const fraccion = (n) => Number.isFinite(n) && n >= 0 && n <= 1;
/** De la imagen que ve la otra persona (quizá una zona) a mi pantalla completa. */
function aMiPantalla({ x, y }) {
  const z = sala.zona;
  return z ? { x: z.x + x * z.ancho, y: z.y + y * z.alto } : { x, y };
}

en("mensaje", async (par, m) => {
  if (m.tipo !== "senala" || !sala.pantalla || !fraccion(m.x) || !fraccion(m.y)) return;
  const ahora = Date.now();
  if (ahora - (par.ultimaSenal ?? 0) < ENTRE_SENALES_MS) return;
  par.ultimaSenal = ahora;
  const lugar = aMiPantalla(m);
  emitir("senalado", par, lugar);
  if (await marcarEnPantalla(par, lugar)) return sonar(); // en la app ya se ve en el lugar exacto
  const imagen = await recortarAlrededor(lugar).catch(() => null);
  alertar(`${par.nombre} señala aquí`, { imagen });
});

en("puntero", (par, m) => {
  if (!sala.pantalla) return;
  emitir("cursor", par, fraccion(m.x) && fraccion(m.y) ? aMiPantalla(m) : null);
});

async function recortarAlrededor({ x, y }) {
  const cuadro = await cuadroActual();
  if (!cuadro) return null;
  const w = Math.min(RECORTE.ancho, cuadro.ancho), h = Math.min(RECORTE.alto, cuadro.alto);
  const px = x * cuadro.ancho, py = y * cuadro.alto;
  const ox = Math.max(0, Math.min(px - w / 2, cuadro.ancho - w)), oy = Math.max(0, Math.min(py - h / 2, cuadro.alto - h));
  const lienzo = Object.assign(document.createElement("canvas"), { width: w, height: h });
  const g = lienzo.getContext("2d");
  g.drawImage(cuadro.imagen, ox, oy, w, h, 0, 0, w, h);
  cuadro.soltar();
  g.strokeStyle = "#ff5c8a";
  g.lineWidth = 4;
  g.beginPath();
  g.arc(px - ox, py - oy, 24, 0, Math.PI * 2);
  g.stroke();
  return lienzo.toDataURL("image/webp", 0.92);
}
