/** Lo que se ve: qué pantalla mostrar, zoom, ventana flotante y pantalla completa. */
import { $, sala, en, esMovil, avisar } from "./estado.js";
import { mandar } from "./pares.js";

const escenario = $("escenario");
const ZOOM_MAX = 6;
let elegida = null;       // id de la pantalla que estoy mirando
let ayudaMostrada = false;
let despierta = null;     // bloqueo para que el celular no se apague

/* ---------- qué pantalla se ve ---------- */
export function pintarPantallas() {
  const ver = $("recibir").checked;
  const activas = [...sala.pares.values()].filter((p) => p.vista && p.activa);
  if (!activas.some((p) => p.id === elegida)) {
    elegida = activas[0]?.id ?? null;
    acomodar(true);
  }
  for (const p of sala.pares.values()) if (p.vista) p.vista.hidden = !(ver && p.activa && p.id === elegida);

  pintarPestanas(ver ? activas : []);
  pedirVideo(ver);

  const visible = ver && elegida ? sala.pares.get(elegida)?.vista : null;
  if (visible && $("vacio").hidden === false && !ayudaMostrada && esMovil) {
    ayudaMostrada = true;
    avisar("Toca dos veces para acercar, o gira el celular");
  }
  $("vacio").hidden = !!visible;
  $("zoom").hidden = !visible;
  if (!visible) $("sala").classList.remove("limpia");
  else mostrarControles();
  seguirEnFlotante(visible);
  mantenerDespierta(!!visible);

  $("vacio-titulo").textContent = sala.pantalla ? "Estás compartiendo tu pantalla" : !ver ? "No estás viendo pantallas" : "Nadie está compartiendo";
  $("vacio-ayuda").textContent = sala.pantalla
    ? "Cambia a la ventana que quieres mostrar. Comparte solo el editor para que se lea más grande."
    : !ver ? "Actívalo en Opciones."
    : esMovil ? "Cuando alguien comparta, toca dos veces para acercar." : "Pulsa «Compartir» y elige la ventana de tu editor.";
}

function pintarPestanas(activas) {
  const nav = $("pestanas");
  nav.hidden = activas.length < 2;
  const firma = activas.map((p) => p.id + p.nombre).join() + elegida;
  if (nav.dataset.firma === firma) return;
  nav.dataset.firma = firma;
  nav.replaceChildren(...activas.map((p) => {
    const boton = Object.assign(document.createElement("button"), { type: "button", textContent: `Pantalla de ${p.nombre}` });
    boton.setAttribute("aria-pressed", p.id === elegida);
    boton.onclick = () => { elegida = p.id; acomodar(true); pintarPantallas(); };
    return boton;
  }));
}

/** Solo recibo la pantalla que miro: las demás no gastan datos. */
function pedirVideo(ver) {
  for (const p of sala.pares.values()) {
    const si = ver && (!elegida || p.id === elegida);
    if (p.pedido !== si && mandar(p, { tipo: "recibir", si })) p.pedido = si;
  }
}

async function mantenerDespierta(si) {
  if (!navigator.wakeLock || document.hidden) return;
  if (si && (!despierta || despierta.released)) despierta = await navigator.wakeLock.request("screen").catch(() => null);
  else if (!si && despierta) { despierta.release(); despierta = null; }
}

$("recibir").onchange = pintarPantallas;
en("cambio", pintarPantallas);
document.addEventListener("visibilitychange", () => !document.hidden && !$("sala").hidden && pintarPantallas());

/* ---------- ventana flotante: ver la pantalla encima de tu editor ---------- */
$("flotante").hidden = esMovil || !document.pictureInPictureEnabled;
$("flotante").onclick = async () => {
  if (document.pictureInPictureElement) return document.exitPictureInPicture().catch(() => {});
  const video = sala.pares.get(elegida)?.vista;
  await video?.requestPictureInPicture().catch(() => avisar("No se pudo abrir la ventana flotante"));
};
function seguirEnFlotante(visible) {
  const actual = document.pictureInPictureElement;
  if (!actual || actual === visible) return;
  if (visible) visible.requestPictureInPicture().catch(() => {});
  else document.exitPictureInPicture().catch(() => {});
}
for (const [evento, texto] of [["enterpictureinpicture", "Cerrar flotante"], ["leavepictureinpicture", "Flotante"]]) {
  document.addEventListener(evento, () => ($("flotante").textContent = texto), true);
}

/* ---------- zoom: doble toque, pellizco, rueda o botones ---------- */
let escala = 1, x = 0, y = 0;

function acomodar(reiniciar) {
  if (reiniciar === true) { escala = 1; x = 0; y = 0; }
  const w = escenario.clientWidth, h = escenario.clientHeight;
  x = Math.min(0, Math.max(w - w * escala, x));
  y = Math.min(0, Math.max(h - h * escala, y));
  $("pantallas").style.transform = `translate(${x}px, ${y}px) scale(${escala})`;
}

function zoomEn(nueva, px = escenario.clientWidth / 2, py = escenario.clientHeight / 2) {
  nueva = Math.min(ZOOM_MAX, Math.max(1, nueva));
  x = px - ((px - x) * nueva) / escala;
  y = py - ((py - y) * nueva) / escala;
  escala = nueva;
  acomodar();
}

/** Al acercar con doble toque, el video llena el alto disponible. */
function escalaComoda() {
  const video = sala.pares.get(elegida)?.vista;
  if (!video?.videoWidth) return 2.5;
  const alto = Math.min(escenario.clientHeight, (escenario.clientWidth * video.videoHeight) / video.videoWidth);
  return Math.min(4, Math.max(2, escenario.clientHeight / alto));
}

const punto = (e) => { const r = escenario.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
const dedos = new Map();
let ultimoToque = 0;

escenario.addEventListener("pointerdown", (e) => {
  if (e.target.closest("button")) return;
  escenario.setPointerCapture(e.pointerId);
  dedos.set(e.pointerId, { ...punto(e), inicio: punto(e) });
});
escenario.addEventListener("pointermove", (e) => {
  const d = dedos.get(e.pointerId);
  if (!d) return;
  const p = punto(e);
  if (dedos.size === 1) {
    x += p.x - d.x; y += p.y - d.y;
    acomodar();
  } else if (dedos.size === 2) {
    const otro = [...dedos].find(([id]) => id !== e.pointerId)[1];
    const antes = Math.hypot(d.x - otro.x, d.y - otro.y), ahora = Math.hypot(p.x - otro.x, p.y - otro.y);
    x += (p.x - d.x) / 2; y += (p.y - d.y) / 2;
    if (antes) zoomEn(escala * (ahora / antes), (p.x + otro.x) / 2, (p.y + otro.y) / 2);
  }
  Object.assign(d, p);
});
function soltar(e) {
  const d = dedos.get(e.pointerId);
  dedos.delete(e.pointerId);
  if (!d || e.type !== "pointerup" || Math.hypot(d.x - d.inicio.x, d.y - d.inicio.y) > 10) return;
  if (Date.now() - ultimoToque < 350) {
    if (escala > 1) acomodar(true); else zoomEn(escalaComoda(), d.x, d.y);
    ultimoToque = 0;
  } else {
    ultimoToque = Date.now();
  }
}
escenario.addEventListener("pointerup", soltar);
escenario.addEventListener("pointercancel", soltar);
escenario.addEventListener("wheel", (e) => {
  e.preventDefault();
  const p = punto(e);
  zoomEn(escala * Math.exp(-e.deltaY / 500), p.x, p.y);
}, { passive: false });
$("mas").onclick = () => zoomEn(escala * 1.4);
$("menos").onclick = () => zoomEn(escala / 1.4);
$("ajustar").onclick = () => acomodar(true);
new ResizeObserver(() => acomodar()).observe(escenario);

/* ---------- pantalla completa ---------- */
function pantallaCompleta(si) {
  $("sala").classList.toggle("limpia", si);
  $("completa").textContent = si ? "Salir" : "Pantalla completa";
  // El iPhone no permite pantalla completa en páginas: ahí solo se ocultan las barras
  if (si) document.documentElement.requestFullscreen?.().catch(() => {});
  else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}
$("completa").onclick = () => pantallaCompleta(!$("sala").classList.contains("limpia"));
document.addEventListener("fullscreenchange", () => {
  if (!document.fullscreenElement && $("sala").classList.contains("limpia")) pantallaCompleta(false);
});
document.addEventListener("keydown", (e) => e.key === "Escape" && $("sala").classList.contains("limpia") && pantallaCompleta(false));

/* ---------- los botones sobre el video se esconden solos para no tapar código ---------- */
let relojControles = 0;
function mostrarControles() {
  escenario.classList.remove("quieto");
  clearTimeout(relojControles);
  relojControles = setTimeout(() => escenario.classList.add("quieto"), 3500);
}
for (const tipo of ["pointerdown", "pointermove", "wheel"]) escenario.addEventListener(tipo, mostrarControles, { passive: true });
document.addEventListener("focusin", (e) => e.target.closest("#zoom, #pestanas") && mostrarControles());
