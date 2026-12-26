/** Alertas importantes (señales, reacciones, alguien entró): dentro de la sala, en el panel flotante o como notificación del sistema. */
import { $, emitir, esMovil } from "./estado.js";
import { sonar } from "./audio.js";
import { enApp, avisarEncima } from "./escritorio.js";

const DURACION_MS = 6000;
const admite = "Notification" in window && !esMovil && !enApp; // la app muestra los suyos
let panelFlotando = false;

/** ¿La persona está mirando otra ventana? */
const lejos = () => document.hidden || !document.hasFocus();
export const marcarPanelFlotando = (si) => (panelFlotando = si);

export async function pedirPermiso() {
  if (admite && Notification.permission === "default") await Notification.requestPermission().catch(() => {});
  pintarPermiso();
}
function pintarPermiso() {
  $("permitir-avisos").hidden = !admite || Notification.permission !== "default";
}
$("permitir-avisos").onclick = pedirPermiso;
pintarPermiso();

/** imagen: dirección (data: o blob:) de un recorte para mostrar junto al texto. */
export function alertar(titulo, { cuerpo = "", imagen = null } = {}) {
  const tarjeta = document.createElement("div");
  tarjeta.className = "alerta";
  tarjeta.append(Object.assign(document.createElement("strong"), { textContent: titulo }));
  if (cuerpo) tarjeta.append(Object.assign(document.createElement("span"), { textContent: cuerpo }));
  if (imagen) tarjeta.append(Object.assign(document.createElement("img"), { src: imagen, alt: "" }));
  $("avisos").append(tarjeta);
  while ($("avisos").children.length > 4) $("avisos").firstElementChild.remove();
  setTimeout(() => tarjeta.remove(), DURACION_MS);

  emitir("alerta", { titulo, cuerpo, imagen });
  sonar();
  if (!lejos() || panelFlotando) return;
  if (enApp) avisarEncima(titulo, cuerpo);
  else notificarSistema(titulo, cuerpo, imagen);
}

function notificarSistema(titulo, cuerpo, imagen) {
  if (!admite || Notification.permission !== "granted") return;
  try {
    // La etiqueta reemplaza la anterior: no se acumulan en Windows
    const aviso = new Notification(titulo, { body: cuerpo, icon: "icono-192.png", image: imagen ?? undefined, tag: "sala", renotify: true, silent: true });
    aviso.onclick = () => { window.focus(); aviso.close(); };
    setTimeout(() => aviso.close(), DURACION_MS);
  } catch {}
}
