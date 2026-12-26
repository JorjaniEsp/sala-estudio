/** Micrófono: encender y silenciar, elegir aparato, nivel de voz y quién está hablando. */
import { $, sala, en, emitir, avisar, guardado } from "./estado.js";
import { ponerPistasEnTodos } from "./pares.js";
import { ponerIcono } from "./iconos.js";
import { registrar } from "./registro.js";

const UMBRAL_VOZ = 0.02;
const CAIDA = 0.8;           // cuánto tarda en apagarse el indicador
const MEDIR_CADA_MS = 100;
const PREDETERMINADOS = new Set(["default", "communications"]);

let contexto = null;
const medidores = new Map(); // "yo" o id del aparato -> { fuente, analizador, datos, nivel, habla }
let conocidos = null;        // micrófonos que había la última vez

/* ---------- micrófono ---------- */
async function abrirMicrofono(id) {
  const audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  if (id) audio.deviceId = { exact: id };
  return (await navigator.mediaDevices.getUserMedia({ audio })).getAudioTracks()[0];
}

/** Al entrar: usa el micrófono que elegiste la vez pasada, o el predeterminado. */
export async function pedirMicrofono() {
  const guardadoId = guardado.leer("mic");
  try {
    ponerMicrofono(await abrirMicrofono(guardadoId).catch(() => abrirMicrofono(null)));
    return true;
  } catch {
    return false;
  }
}

function ponerMicrofono(pista) {
  const encendido = sala.mic?.enabled ?? true;
  sala.mic?.stop();
  pista.enabled = encendido;
  sala.mic = pista;
  pista.addEventListener("ended", () => {
    if (sala.mic === pista) cambiarMicrofono(null, "Se desconectó el micrófono; ahora uso el predeterminado");
  });
  medir("yo", pista);
  pintarMicrofono();
  registrar(`Micrófono: ${nombreDe(pista)}`);
}

async function cambiarMicrofono(id, aviso) {
  try {
    ponerMicrofono(await abrirMicrofono(id));
  } catch {
    return avisar("No se pudo usar ese micrófono");
  }
  guardado.escribir("mic", id ?? "");
  await ponerPistasEnTodos();
  avisar(aviso ?? `Micrófono: ${nombreDe(sala.mic)}`);
}

function alternarMicrofono() {
  if (!sala.mic) return;
  sala.mic.enabled = !sala.mic.enabled;
  pintarMicrofono();
}

const limpiar = (texto) => (texto || "Micrófono").replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)/i, "").replace(/^(Predeterminado|Default|Comunicaciones|Communications) - /i, "");
const nombreDe = (pista) => limpiar(pista?.label);

function pintarMicrofono() {
  const boton = $("mic");
  const encendido = !!sala.mic?.enabled;
  ponerIcono(boton, encendido ? "mic" : "micApagado");
  boton.classList.toggle("apagado", !encendido);
  boton.setAttribute("aria-pressed", String(!encendido));
  const texto = encendido ? `Silenciar (Ctrl+D) · ${nombreDe(sala.mic)}` : "Activar micrófono (Ctrl+D)";
  boton.title = texto;
  boton.setAttribute("aria-label", texto);
  emitir("microfono");
  $("mic-actual").textContent = sala.mic ? `${encendido ? "Te escuchan por" : "Silenciado ·"} ${nombreDe(sala.mic)}` : "";
}

/* ---------- menú de audio: micrófono y salida ---------- */
const puedeElegirSalida = "setSinkId" in HTMLMediaElement.prototype;

async function llenarMenu() {
  const aparatos = await navigator.mediaDevices.enumerateDevices();
  const opciones = (tipo, actual) => aparatos
    .filter((d) => d.kind === tipo && !PREDETERMINADOS.has(d.deviceId))
    .map((d) => Object.assign(new Option(limpiar(d.label), d.deviceId), { selected: d.deviceId === actual }));
  const micActual = sala.mic?.getSettings().deviceId;
  const mics = opciones("audioinput", micActual);
  // Si usas el predeterminado de Windows, se marca esa opción y no un aparato cualquiera
  const predeterminado = new Option("Predeterminado del sistema", "", false, !mics.some((o) => o.selected));
  $("lista-mic").replaceChildren(predeterminado, ...mics);
  $("fila-salida").hidden = !puedeElegirSalida;
  if (puedeElegirSalida) {
    $("lista-salida").replaceChildren(new Option("Predeterminado del sistema", ""), ...opciones("audiooutput", sala.salida));
  }
}

$("lista-mic").onchange = (e) => cambiarMicrofono(e.target.value || null);
$("lista-salida").onchange = (e) => {
  sala.salida = e.target.value;
  guardado.escribir("salida", sala.salida);
  sala.pares.forEach((p) => p.sonido?.setSinkId?.(sala.salida).catch(() => {}));
};
$("mic-menu").onclick = async () => {
  const abrir = $("menu-audio").hidden;
  if (abrir) await llenarMenu();
  $("menu-audio").hidden = !abrir;
};
$("mic").onclick = alternarMicrofono;

// Ctrl+D silencia, como en Meet
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d" && !$("sala").hidden && sala.mic) {
    e.preventDefault();
    alternarMicrofono();
  }
});

// Conectaste o quitaste un audífono
navigator.mediaDevices?.addEventListener?.("devicechange", async () => {
  const ahora = new Map((await navigator.mediaDevices.enumerateDevices())
    .filter((d) => d.kind === "audioinput" && !PREDETERMINADOS.has(d.deviceId))
    .map((d) => [d.deviceId, limpiar(d.label)]));
  if (conocidos && sala.mic) {
    for (const [id, nombre] of ahora) if (!conocidos.has(id)) registrar(`Se conectó ${nombre}`);
    for (const [id, nombre] of conocidos) if (!ahora.has(id)) registrar(`Se desconectó ${nombre}`);
    for (const [id, nombre] of ahora) if (!conocidos.has(id)) avisar(`Se conectó ${nombre}. Elígelo junto al micrófono.`);
    for (const [id, nombre] of conocidos) if (!ahora.has(id)) avisar(`Se desconectó ${nombre}`);
  }
  conocidos = ahora;
  if (!$("menu-audio").hidden) llenarMenu();
});

export async function prepararAudio() {
  sala.salida = guardado.leer("salida") ?? "";
  contexto ??= new AudioContext(); // se crea al entrar, que cuenta como gesto del usuario
  $("mic-grupo").hidden = !sala.mic;
  if (!sala.mic) return;
  medir("yo", sala.mic);
  pintarMicrofono();
  conocidos = new Map((await navigator.mediaDevices.enumerateDevices())
    .filter((d) => d.kind === "audioinput" && !PREDETERMINADOS.has(d.deviceId)).map((d) => [d.deviceId, limpiar(d.label)]));
  avisar(`Micrófono: ${nombreDe(sala.mic)}`);
}

/* ---------- nivel de voz ---------- */
function medir(clave, pista) {
  if (!contexto) return;
  medidores.get(clave)?.fuente.disconnect();
  const fuente = contexto.createMediaStreamSource(new MediaStream([pista]));
  const analizador = contexto.createAnalyser();
  analizador.fftSize = 512;
  fuente.connect(analizador);
  medidores.set(clave, { fuente, analizador, datos: new Uint8Array(analizador.fftSize), nivel: 0, habla: false });
}

en("pista-audio", (par, pista) => medir(par.id, pista));
en("par-cerrado", (par) => { medidores.get(par.id)?.fuente.disconnect(); medidores.delete(par.id); });
document.addEventListener("click", () => contexto?.state === "suspended" && contexto.resume());

setInterval(() => {
  for (const [clave, m] of medidores) {
    m.analizador.getByteTimeDomainData(m.datos);
    let suma = 0;
    for (const v of m.datos) suma += ((v - 128) / 128) ** 2;
    m.nivel = Math.max(Math.sqrt(suma / m.datos.length), m.nivel * CAIDA);
    const habla = m.nivel > UMBRAL_VOZ;

    if (clave === "yo") {
      const encendido = !!sala.mic?.enabled;
      $("mic").style.setProperty("--nivel", encendido ? Math.min(1, m.nivel * 6).toFixed(2) : 0);
      $("mic").classList.toggle("hablando", encendido && habla);
    } else if (habla !== m.habla) {
      const par = sala.pares.get(clave);
      if (par) { par.hablando = habla; emitir("habla"); }
    }
    m.habla = habla;
  }
}, MEDIR_CADA_MS);

/** Un "ding" suave para avisar de un mensaje cuando miras otra ventana. */
export function sonar() {
  if (!contexto) return;
  const ahora = contexto.currentTime;
  const tono = contexto.createOscillator();
  const volumen = contexto.createGain();
  tono.frequency.setValueAtTime(880, ahora);
  tono.frequency.setValueAtTime(1320, ahora + 0.09);
  volumen.gain.setValueAtTime(0.0001, ahora);
  volumen.gain.exponentialRampToValueAtTime(0.12, ahora + 0.02);
  volumen.gain.exponentialRampToValueAtTime(0.0001, ahora + 0.35);
  tono.connect(volumen).connect(contexto.destination);
  tono.start(ahora);
  tono.stop(ahora + 0.4);
}
