/** Compartir pantalla: completa o una zona, pausarla y enviar capturas. */
import { $, sala, en, emitir, avisar, esMovil } from "./estado.js";
import { mandar, mandarATodos, ponerPistasEnTodos, ajustar } from "./pares.js";
import { enviarArchivo } from "./chat.js";
import { ponerIcono } from "./iconos.js";
import { registrar } from "./registro.js";

const PANTALLA = {
  // 1200 de alto: las laptops 16:10 se envían sin reducir y el texto no se emborrona
  video: { width: { max: 1920 }, height: { max: 1200 }, frameRate: { max: 12 } },
  audio: false,
  selfBrowserSurface: "exclude", // no ofrece la pestaña de la sala: evita el efecto túnel
};
const ZONA_MIN = { ancho: 320, alto: 180 };

/** Recortar sin volver a dibujar solo existe en Chrome y Edge. */
export const admiteZona = "MediaStreamTrackProcessor" in window && "MediaStreamTrackGenerator" in window;

const previa = $("previa"); // se guarda la referencia: el panel puede mudarse a la ventana flotante
let recorte = null;

export function prepararBotones() {
  // Los navegadores de celular no permiten compartir pantalla desde una página
  $("compartir").hidden = esMovil || !navigator.mediaDevices?.getDisplayMedia;
  $("compartir").onclick = () => (sala.pantalla ? dejarDeCompartir() : compartir());
  $("captura").onclick = enviarCaptura;
  marcarCompartir(false);
}

/* ---------- empezar y terminar ---------- */
async function compartir() {
  let pista;
  try {
    pista = (await navigator.mediaDevices.getDisplayMedia(PANTALLA)).getVideoTracks()[0];
  } catch {
    return; // canceló la ventana de selección
  }
  pista.contentHint = "detail";
  pista.addEventListener("ended", dejarDeCompartir);
  Object.assign(sala, { pantalla: pista, zona: null, pausada: false });
  previa.srcObject = new MediaStream([pista]);
  previa.play().catch(() => {});
  marcarCompartir(true);
  const { width, height, displaySurface } = pista.getSettings();
  registrar(`Empecé a compartir ${displaySurface ?? "pantalla"} ${width}x${height}`);
  if (displaySurface === "monitor") avisar("Se ve todo, también tus notificaciones: activa «No molestar» en Windows", 8000);
  await actualizarEnvio();
}

async function dejarDeCompartir() {
  if (!sala.pantalla) return;
  registrar("Dejé de compartir");
  sala.pantalla.stop();
  Object.assign(sala, { pantalla: null, zona: null, pausada: false });
  previa.srcObject = null;
  marcarCompartir(false);
  await actualizarEnvio();
}

function marcarCompartir(activo) {
  const boton = $("compartir");
  ponerIcono(boton, activo ? "pantallaParar" : "pantalla");
  boton.classList.toggle("activo", activo);
  boton.title = activo ? "Dejar de compartir" : "Compartir pantalla";
  boton.setAttribute("aria-label", boton.title);
  $("captura").hidden = !activo;
}

/* ---------- pausa y zona ---------- */
export async function pausar(si) {
  if (!sala.pantalla || sala.pausada === si) return;
  sala.pausada = si;
  registrar(si ? "Pantalla en pausa" : "Pantalla reanudada");
  await actualizarEnvio();
}

/** zona: fracciones de la pantalla { x, y, ancho, alto }, o null para enviarla completa. */
export async function elegirZona(zona) {
  if (!sala.pantalla || (zona && !admiteZona)) return;
  if (zona) {
    const w = previa.videoWidth || 1920, h = previa.videoHeight || 1080;
    const ancho = Math.min(1, Math.max(zona.ancho, ZONA_MIN.ancho / w));
    const alto = Math.min(1, Math.max(zona.alto, ZONA_MIN.alto / h));
    zona = { x: Math.max(0, Math.min(zona.x, 1 - ancho)), y: Math.max(0, Math.min(zona.y, 1 - alto)), ancho, alto };
  }
  sala.zona = zona;
  registrar(zona ? `Zona elegida: ${Math.round(zona.ancho * 100)}% x ${Math.round(zona.alto * 100)}%` : "Pantalla completa, sin zona");
  await actualizarEnvio();
}

const estadoPantalla = () => ({ tipo: "pantalla", activa: !!sala.pantalla, pausada: sala.pausada });

/** Decide qué pista sale: nada en pausa, el recorte si hay zona, o la pantalla tal cual. */
async function actualizarEnvio() {
  const viejo = recorte;
  const conZona = !!(sala.pantalla && sala.zona);
  if (conZona && !recorte) recorte = crearRecorte(sala.pantalla);
  else if (conZona) recorte.repetir();
  else recorte = null;
  sala.envio = !sala.pantalla || sala.pausada ? null : recorte?.pista ?? sala.pantalla;
  mandarATodos(estadoPantalla());
  emitir("cambio");
  await ponerPistasEnTodos();
  if (viejo && viejo !== recorte) viejo.cerrar();
}

/**
 * Pista con solo la zona elegida. Va por cuadros y no por temporizadores,
 * así que sigue fluida aunque la sala quede detrás de tu editor.
 */
function crearRecorte(pista) {
  const generador = new MediaStreamTrackGenerator({ kind: "video" });
  generador.contentHint = "detail";
  const escritor = generador.writable.getWriter();
  const lector = new MediaStreamTrackProcessor({ track: pista, maxBufferSize: 2 }).readable.getReader();
  let ultimo = null;
  let lienzo = null; // plan B si este equipo no deja recortar el cuadro directamente

  function recortar(cuadro) {
    const r = rectangulo(cuadro.visibleRect.width, cuadro.visibleRect.height);
    const timestamp = Math.round(performance.now() * 1000);
    if (!lienzo) {
      try {
        const visibleRect = { x: cuadro.visibleRect.x + r.x, y: cuadro.visibleRect.y + r.y, width: r.width, height: r.height };
        return new VideoFrame(cuadro, { visibleRect, displayWidth: r.width, displayHeight: r.height, timestamp });
      } catch (e) {
        registrar(`Recorte directo no disponible (${e.message}); uso lienzo`);
        lienzo = new OffscreenCanvas(r.width, r.height);
      }
    }
    Object.assign(lienzo, { width: r.width, height: r.height });
    lienzo.getContext("2d").drawImage(cuadro, r.x, r.y, r.width, r.height, 0, 0, r.width, r.height);
    return new VideoFrame(lienzo, { timestamp });
  }
  function emitirCuadro(cuadro) {
    if (!sala.zona || escritor.desiredSize <= 0) return;
    escritor.write(recortar(cuadro)).catch(() => {});
  }

  (async () => {
    // Una pantalla quieta puede tardar en dar otro cuadro: se empieza con el que ya se ve
    if (previa.videoWidth) {
      ultimo = new VideoFrame(previa, { timestamp: 0 });
      emitirCuadro(ultimo);
    }
    for (;;) {
      const { value, done } = await lector.read();
      if (done) break;
      ultimo?.close();
      ultimo = value;
      emitirCuadro(value);
    }
  })().catch((e) => registrar(`Se detuvo el recorte: ${e.message}`));

  return {
    pista: generador,
    repetir: () => ultimo && emitirCuadro(ultimo),
    cerrar() {
      lector.cancel().catch(() => {});
      escritor.close().catch(() => {});
      generador.stop();
      ultimo?.close();
      ultimo = null;
    },
  };
}

/** Zona en píxeles pares, como los piden los códecs de video. */
function rectangulo(w, h) {
  const z = sala.zona ?? { x: 0, y: 0, ancho: 1, alto: 1 };
  const par = (n) => Math.floor(n / 2) * 2;
  const x = par(z.x * w), y = par(z.y * h);
  return { x, y, width: Math.max(2, Math.min(par(z.ancho * w), par(w - x))), height: Math.max(2, Math.min(par(z.alto * h), par(h - y))) };
}

/* ---------- imagen fija de mi pantalla ---------- */
/** Cuadro actual en resolución completa; funciona aunque la sala esté en segundo plano. */
export async function cuadroActual() {
  if ("ImageCapture" in window) {
    const pedido = new ImageCapture(sala.pantalla).grabFrame().catch(() => null);
    const tarde = Symbol();
    const imagen = await Promise.race([pedido, new Promise((r) => setTimeout(r, 500, tarde))]);
    if (imagen && imagen !== tarde) return { imagen, ancho: imagen.width, alto: imagen.height, soltar: () => imagen.close() };
    if (imagen === tarde) pedido.then((i) => i?.close());
  }
  return previa.videoWidth ? { imagen: previa, ancho: previa.videoWidth, alto: previa.videoHeight, soltar() {} } : null;
}

/** Captura nítida de lo que comparto (solo la zona, si hay una), para cuando el video no alcanza. */
async function enviarCaptura() {
  if (!sala.pantalla) return;
  if (sala.pausada) return avisar("La pantalla está en pausa: reanúdala para enviar una captura");
  const cuadro = await cuadroActual();
  if (!cuadro) return avisar("Todavía no hay imagen para capturar");
  const r = rectangulo(cuadro.ancho, cuadro.alto);
  const lienzo = Object.assign(document.createElement("canvas"), { width: r.width, height: r.height });
  lienzo.getContext("2d").drawImage(cuadro.imagen, r.x, r.y, r.width, r.height, 0, 0, r.width, r.height);
  cuadro.soltar();
  const hora = new Date().toLocaleTimeString("es-CR", { hour12: false }).replace(/\W+/g, "-");
  // WebP pesa varias veces menos que PNG y el código se sigue leyendo nítido
  lienzo.toBlob((imagen) => {
    if (!imagen) return;
    enviarArchivo(imagen, `captura-${hora}.${imagen.type === "image/webp" ? "webp" : "png"}`);
  }, "image/webp", 0.9);
}

/* ---------- lo que me cuentan los demás ---------- */
en("canal-abierto", (par) => mandar(par, estadoPantalla()));

en("mensaje", (par, m) => {
  if (m.tipo === "pantalla") {
    if (m.activa && !par.activa) avisar(`${par.nombre} está compartiendo`);
    par.activa = !!m.activa;
    par.pausada = !!m.pausada;
    emitir("cambio");
  } else if (m.tipo === "recibir") {
    par.quiereVideo = !!m.si;
    if (!m.si) par.recibe = null;
    ajustar(par);
    emitir("cambio");
  } else if (m.tipo === "recibo") {
    const n = (v) => (Number.isFinite(v) ? Math.round(v) : 0);
    par.recibe = { fps: n(m.fps), ancho: n(m.ancho), alto: n(m.alto) };
  }
});
