/**
 * Registro de lo que pasa en este aparato, para entender problemas de conexión.
 * Nunca guarda la clave ni el contenido del chat, y no sale del aparato hasta que lo copias.
 */
import { sala } from "./estado.js";

const MAX_EVENTOS = 400;
const MAX_MUESTRAS = 36; // 3 minutos de mediciones cada 5 s
const eventos = [];
const muestras = [];
const inicio = Date.now();

const hora = (t) => new Date(t).toLocaleTimeString("es-CR", { hour12: false });

export function registrar(texto) {
  eventos.push([Date.now(), texto]);
  if (eventos.length > MAX_EVENTOS) eventos.shift();
}

export function guardarMuestra(texto) {
  muestras.push([Date.now(), texto]);
  if (muestras.length > MAX_MUESTRAS) muestras.shift();
}

addEventListener("error", (e) => registrar(`Error: ${e.message} (${String(e.filename).split("/").pop()}:${e.lineno})`));
addEventListener("unhandledrejection", (e) => registrar(`Promesa rechazada: ${e.reason?.message ?? e.reason}`));
addEventListener("online", () => registrar("El aparato recuperó internet"));
addEventListener("offline", () => registrar("El aparato perdió internet"));
document.addEventListener("visibilitychange", () => registrar(document.hidden ? "Pestaña en segundo plano" : "Pestaña visible"));

export function informe() {
  const red = navigator.connection;
  const compartida = sala.pantalla?.getSettings();
  const lineas = [
    "Diagnóstico de Sala de estudio",
    `Fecha: ${new Date().toLocaleString("es-CR")} · en la sala desde ${hora(inicio)}`,
    `Navegador: ${navigator.userAgent}`,
    `Pantalla: ${screen.width}x${screen.height} @${devicePixelRatio}x · ventana ${innerWidth}x${innerHeight}`,
    `Aparato: ${sala.visor ? "solo pantalla" : "con micrófono"} · ${matchMedia("(display-mode: standalone)").matches ? "instalada como app" : "en el navegador"}`,
    red ? `Red según el navegador: ${red.effectiveType ?? "?"} · bajada ~${red.downlink ?? "?"} Mbps · ${red.rtt ?? "?"} ms` : "Red según el navegador: no disponible",
    `Micrófono: ${sala.mic ? `${sala.mic.label || "sin nombre"} · ${sala.mic.enabled ? "encendido" : "silenciado"}` : "ninguno"}`,
    `Compartiendo: ${compartida ? `sí, ${compartida.width}x${compartida.height} (${compartida.displaySurface ?? "?"})` : "no"}${sala.zona ? " · solo una zona" : ""}${sala.pausada ? " · en pausa" : ""} · calidad ${sala.calidad}`,
    `Mi subida: ${sala.yo ? describirYo(sala.yo) : "sin datos"}`,
    "",
    "Personas:",
    ...[...sala.pares.values()].map((p) => `  ${p.nombre}: ${p.pc.connectionState} · ICE ${p.pc.iceConnectionState} · señal ${p.senal}/3 · ${p.activa ? "compartiendo" : "sin compartir"}${p.recibe ? ` · le llego a ${p.recibe.ancho}x${p.recibe.alto} ${p.recibe.fps} fps` : ""}`),
    "",
    "Últimas mediciones (cada 5 s):",
    ...muestras.map(([t, m]) => `  ${hora(t)}  ${m}`),
    "",
    "Eventos:",
    ...eventos.map(([t, e]) => `  ${hora(t)}  ${e}`),
  ];
  return lineas.join("\n");
}

export function describirYo(yo) {
  const partes = [];
  if (yo.subida != null) partes.push(`~${(yo.subida / 1e6).toFixed(1)} Mbps`);
  if (yo.fps != null) partes.push(`tu pantalla llega a ${yo.fps} fps`);
  if (yo.perdida) partes.push(`${Math.round(yo.perdida * 100)}% perdido`);
  if (yo.limitado) partes.push("frenada por tu internet");
  return partes.join(" · ") || "sin datos";
}
