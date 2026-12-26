/** Conexión con el servidor: entrar a la sala e intercambiar señales. Reintenta sola si se cae. */
import { sala } from "./estado.js";
import { registrar } from "./registro.js";

const ESPERA_MIN = 1000;
const ESPERA_MAX = 15000;
const LATIDO_MS = 15000;
const SIN_RESPUESTA_MS = 40000;

let ws = null;
let credenciales = null;
let activa = false;
let latido = 0;
let reintento = 0;
let espera = ESPERA_MIN;
let ultimoPong = 0;
const manejadores = {};

/** Registra qué hacer con cada tipo de mensaje: bienvenida, senal, entro, salio, caida, rechazo. */
export function alRecibir(nuevos) {
  Object.assign(manejadores, nuevos);
}

export function conectar(datos) {
  credenciales = datos;
  activa = true;
  abrir();
}

export function desconectar() {
  activa = false;
  clearTimeout(reintento);
  clearInterval(latido);
  ws?.close(1000);
}

export const senalLista = () => ws?.readyState === WebSocket.OPEN;

export function enviarSenal(para, datos) {
  if (senalLista()) ws.send(JSON.stringify({ tipo: "senal", para, datos }));
}

/** Solo para las pruebas: corta la conexión como si se cayera el internet. */
export function simularCaida() {
  ws?.close();
}

function abrir() {
  clearTimeout(reintento);
  const este = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
  ws = este;

  este.onopen = () => {
    ultimoPong = Date.now();
    este.send(JSON.stringify({ tipo: "entrar", id: sala.miId, ...credenciales }));
    clearInterval(latido);
    latido = setInterval(() => {
      if (Date.now() - ultimoPong > SIN_RESPUESTA_MS) return este.close();
      este.send("ping");
    }, LATIDO_MS);
  };

  este.onmessage = ({ data }) => {
    if (data === "pong") { ultimoPong = Date.now(); return; }
    let m;
    try { m = JSON.parse(data); } catch { return; }
    if (m.tipo === "bienvenida") espera = ESPERA_MIN;
    if (m.tipo === "entro" || m.tipo === "salio") registrar(`Servidor: ${m.tipo} ${m.nombre ?? ""}`.trim());
    manejadores[m.tipo]?.(m);
  };

  este.onclose = (e) => {
    if (este !== ws) return;
    clearInterval(latido);
    if (!activa) return;
    registrar(`Servidor desconectado (código ${e.code})`);
    if (e.code >= 4000 && e.code < 4100) {
      activa = false;
      manejadores.rechazo?.(e.code);
      return;
    }
    manejadores.caida?.();
    reintento = setTimeout(abrir, espera);
    espera = Math.min(espera * 2, ESPERA_MAX);
  };
}

// Volvió el internet: reintentar ya, sin esperar el temporizador
addEventListener("online", () => {
  if (!activa || ws?.readyState === WebSocket.CONNECTING || senalLista()) return;
  espera = ESPERA_MIN;
  abrir();
});

// El celular estuvo en segundo plano: si la conexión quedó muda, se renueva
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && activa && senalLista() && Date.now() - ultimoPong > LATIDO_MS + 5000) ws.close();
});
