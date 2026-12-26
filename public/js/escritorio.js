/**
 * Puente con la app de escritorio para Windows (carpeta escritorio/). En el navegador todo esto queda apagado.
 * La app dibuja los clics sobre la pantalla real, muestra los avisos encima del editor y da atajos globales.
 */
import { $, sala, en, avisar } from "./estado.js";
import { registrar } from "./registro.js";

const app = window.__TAURI_INTERNALS__ ? window.__SALA_APP__ : null;
export const enApp = !!app;

let fallo = false;
async function pedir(funcion, datos) {
  if (!enApp) return null;
  try {
    return await window.__TAURI_INTERNALS__.invoke(funcion, datos);
  } catch (e) {
    if (!fallo) registrar(`La app de escritorio no respondió (${funcion}): ${e?.message ?? e}`);
    fallo = true;
    return null;
  }
}

/** Marca un punto sobre mi pantalla real. Devuelve false si no se pudo, y entonces la sala lo muestra a su manera. */
export const marcarEnPantalla = async (par, { x, y }) => (await pedir("clic", { id: par.id, nombre: par.nombre, x, y })) === true;
export const avisarEncima = (titulo, cuerpo) => pedir("avisar", { titulo, cuerpo });
/** Ventana pequeña siempre encima del editor. */
export const compactar = (si) => pedir("compacta", { si });

if (enApp) {
  registrar(`App de escritorio ${app.version}`);

  /* ---------- lo que la app necesita saber: micrófono, qué comparto y si está en pausa ---------- */
  let enviado = "";
  const contar = async () => {
    const ajustes = sala.pantalla?.getSettings();
    const estado = {
      enSala: !$("sala").hidden,
      microfono: sala.mic ? sala.mic.enabled : null,
      comparte: ajustes ? { etiqueta: sala.pantalla.label, superficie: ajustes.displaySurface ?? "", ancho: ajustes.width ?? 0, alto: ajustes.height ?? 0 } : null,
      pausada: sala.pausada,
    };
    const firma = JSON.stringify(estado);
    if (firma === enviado) return;
    enviado = firma;
    if (estado.comparte) registrar(`Comparto «${estado.comparte.etiqueta}»`);
    for (const nota of (await pedir("estado", { estado })) ?? []) registrar(`App: ${nota}`);
  };
  en("cambio", contar);
  en("microfono", contar);

  /* ---------- cursor de quien mira ---------- */
  const moverCursor = (par, lugar) => pedir("cursor", { id: par.id, nombre: par.nombre, punto: lugar ? [lugar.x, lugar.y] : null });
  en("cursor", moverCursor);
  en("par-cerrado", (par) => moverCursor(par, null));

  /* ---------- atajos globales y menú junto al reloj ---------- */
  addEventListener("escritorio", ({ detail }) => {
    if ($("sala").hidden) return;
    if (detail === "silenciar" && sala.mic) $("mic").click();
    if (detail === "pausar") sala.pantalla ? $("pausar").click() : avisar("No estás compartiendo pantalla");
  });

  pedir("info").then((info) => {
    if (!info) return;
    const { silenciar, pausar, sala: abrir } = info.atajos;
    const lista = [[silenciar, "silenciarte"], [pausar, "pausar tu pantalla"], [abrir, "traer o esconder la sala"]].filter(([teclas]) => teclas);
    $("atajos-app").textContent = `Desde cualquier programa: ${lista.map(([teclas, que]) => `${teclas} para ${que}`).join(" · ")}`;
    $("atajos-app").hidden = !lista.length;
  });
}
