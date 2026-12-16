/** Micrófono, compartir pantalla y capturas. */
import { $, sala, en, emitir, avisar, esMovil } from "./estado.js";
import { mandar, mandarATodos, ponerPistasEnTodos, ajustar } from "./pares.js";
import { enviarArchivo } from "./chat.js";

const PANTALLA = {
  video: { width: { max: 1920 }, height: { max: 1080 }, frameRate: { max: 12 } },
  audio: false,
  selfBrowserSurface: "exclude", // no ofrece la pestaña de la sala: evita el efecto túnel
};

export async function pedirMicrofono() {
  try {
    const flujo = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    sala.mic = flujo.getAudioTracks()[0];
    return true;
  } catch {
    return false;
  }
}

export function prepararBotones() {
  $("mic").hidden = !sala.mic;
  // Los navegadores de celular no permiten compartir pantalla desde una página
  $("compartir").hidden = esMovil || !navigator.mediaDevices?.getDisplayMedia;
  $("mic").onclick = alternarMicrofono;
  $("compartir").onclick = () => (sala.pantalla ? dejarDeCompartir() : compartir());
  $("captura").onclick = enviarCaptura;
}

function alternarMicrofono() {
  sala.mic.enabled = !sala.mic.enabled;
  $("mic").classList.toggle("apagado", !sala.mic.enabled);
  $("mic").querySelector("span").textContent = sala.mic.enabled ? "Micrófono" : "Silenciado";
}

async function compartir() {
  try {
    sala.pantalla = (await navigator.mediaDevices.getDisplayMedia(PANTALLA)).getVideoTracks()[0];
  } catch {
    return; // canceló la ventana de selección
  }
  sala.pantalla.contentHint = "detail";
  sala.pantalla.addEventListener("ended", dejarDeCompartir);
  marcarCompartir(true);
  if (sala.pantalla.getSettings().displaySurface === "monitor") avisar("Compartes toda la pantalla: una sola ventana se lee mejor");
  await ponerPistasEnTodos();
  mandarATodos({ tipo: "pantalla", activa: true });
  emitir("cambio");
}

async function dejarDeCompartir() {
  sala.pantalla?.stop();
  sala.pantalla = null;
  marcarCompartir(false);
  mandarATodos({ tipo: "pantalla", activa: false });
  await ponerPistasEnTodos();
  emitir("cambio");
}

function marcarCompartir(activo) {
  $("compartir").classList.toggle("activo", activo);
  $("compartir").querySelector("span").textContent = activo ? "Detener" : "Compartir";
  $("captura").hidden = !activo;
}

/** Imagen fija y sin pérdida de lo que comparto, para cuando el video no alcanza. */
async function enviarCaptura() {
  if (!sala.pantalla) return;
  const video = Object.assign(document.createElement("video"), { muted: true, srcObject: new MediaStream([sala.pantalla]) });
  await video.play();
  const lienzo = Object.assign(document.createElement("canvas"), { width: video.videoWidth, height: video.videoHeight });
  lienzo.getContext("2d").drawImage(video, 0, 0);
  video.srcObject = null;
  const hora = new Date().toLocaleTimeString("es-CR", { hour: "2-digit", minute: "2-digit", second: "2-digit" }).replace(/\W+/g, "-");
  lienzo.toBlob((imagen) => imagen && enviarArchivo(imagen, `captura-${hora}.png`), "image/png");
}

/* ---------- lo que me cuentan los demás ---------- */
en("canal-abierto", (par) => mandar(par, { tipo: "pantalla", activa: !!sala.pantalla }));

en("mensaje", (par, m) => {
  if (m.tipo === "pantalla") {
    const ahora = !!m.activa;
    if (ahora && !par.activa) avisar(`${par.nombre} está compartiendo`);
    par.activa = ahora;
    emitir("cambio");
  } else if (m.tipo === "recibir") {
    par.quiereVideo = !!m.si;
    ajustar(par);
  }
});
