/**
 * Conexiones directas (WebRTC) con cada aparato de la sala.
 * Regla fija: el aparato con id mayor es quien propone la conexión; así nunca chocan dos propuestas.
 */
import { sala, emitir, avisar } from "./estado.js";
import { enviarSenal } from "./senal.js";

const PERFILES = {
  nitido: { maxBitrate: 1_500_000, maxFramerate: 12 },
  ahorro: { maxBitrate: 300_000, maxFramerate: 4 },
};
// VP9 deja el texto más nítido con la misma señal; RED repite el audio para que se corte menos
const CODECS_VIDEO = ["video/VP9", "video/H264"];
const CODECS_AUDIO = ["audio/red", "audio/opus"];
const ESPERA_ANTES_DE_REINTENTAR_MS = 4000;

/* ---------- mensajes por el canal de datos ---------- */
export const canalAbierto = (par) => par.canal?.readyState === "open";
export function mandar(par, mensaje) {
  if (!canalAbierto(par)) return false;
  par.canal.send(JSON.stringify(mensaje));
  return true;
}
export const mandarATodos = (mensaje) => sala.pares.forEach((par) => mandar(par, mensaje));

/* ---------- las señales se procesan una por una, en orden ---------- */
let fila = Promise.resolve();
const enFila = (tarea) => (fila = fila.then(tarea).catch((e) => console.error(e)));

/* ---------- ciclo de vida de una conexión ---------- */
function crearPar(id, nombre, conexion = crypto.randomUUID()) {
  cerrarPar(id);
  const pc = new RTCPeerConnection({ iceServers: sala.ice });
  const par = {
    id, nombre, pc, conexion,
    ofrezco: sala.miId > id,
    presente: true,      // el servidor dice que sigue en la sala
    canal: null, audio: null, video: null,
    cola: [],            // candidatos que llegaron antes de tiempo
    activa: false,       // está compartiendo pantalla
    quiereVideo: true,   // quiere recibir mi pantalla
    pedido: null,        // lo último que le pedí sobre su pantalla
    vista: null, sonido: null, entrante: null,
    bytes: 0, reloj: 0,
  };
  sala.pares.set(id, par);

  pc.onicecandidate = ({ candidate }) => candidate && enviarSenal(id, { candidato: candidate, conexion });
  pc.ontrack = ({ track }) => (track.kind === "audio" ? ponerSonido(par, track) : ponerVista(par, track));
  pc.ondatachannel = ({ channel }) => prepararCanal(par, channel);
  pc.onconnectionstatechange = () => vigilar(par);
  return par;
}

async function proponer(par) {
  const { pc } = par;
  par.audio = pc.addTransceiver("audio", { direction: sala.visor ? "inactive" : "sendrecv" });
  par.video = pc.addTransceiver("video", { direction: "sendrecv" });
  preferirCodecs(par);
  prepararCanal(par, pc.createDataChannel("datos"));
  await ponerPistas(par);
  await pc.setLocalDescription();
  enviarSenal(par.id, { sdp: pc.localDescription, conexion: par.conexion });
}

export function cerrarPar(id) {
  const par = sala.pares.get(id);
  if (!par) return;
  clearTimeout(par.reloj);
  sala.bytesCerrados += par.bytes;
  par.pc.close();
  if (par.sonido) par.sonido.srcObject = null;
  par.vista?.remove();
  sala.pares.delete(id);
  emitir("par-cerrado", par);
  emitir("cambio");
}

export const cerrarTodos = () => [...sala.pares.keys()].forEach(cerrarPar);

/** Avisa a los demás que me voy, para que no esperen a que se corte. */
export const despedirse = () => mandarATodos({ tipo: "adios" });

/* ---------- reacción a la señal ---------- */
function vigilar(par) {
  emitir("cambio");
  clearTimeout(par.reloj);
  const estado = par.pc.connectionState;
  if (estado !== "disconnected" && estado !== "failed") return;
  par.reloj = setTimeout(() => {
    if (!par.presente) return cerrarPar(par.id);
    enFila(() => reiniciar(par));
  }, estado === "failed" ? 0 : ESPERA_ANTES_DE_REINTENTAR_MS);
}

async function reiniciar(par) {
  if (sala.pares.get(par.id) !== par || par.pc.connectionState === "connected") return;
  if (!par.ofrezco) return enviarSenal(par.id, { reiniciar: true });
  if (par.pc.signalingState !== "stable") await par.pc.setLocalDescription({ type: "rollback" }).catch(() => {});
  par.pc.restartIce();
  await par.pc.setLocalDescription();
  enviarSenal(par.id, { sdp: par.pc.localDescription, conexion: par.conexion });
}

/**
 * Llegué (o volví) a la sala. Las conexiones que siguen vivas se conservan:
 * un corte breve del servidor no interrumpe la voz ni la pantalla.
 */
export function alEntrar(ice, presentes) {
  sala.ice = ice;
  const ids = new Set(presentes.map((p) => p.id));
  for (const par of sala.pares.values()) {
    par.pc.setConfiguration({ ...par.pc.getConfiguration(), iceServers: ice });
    if (!ids.has(par.id)) alSalir(par.id);
  }
  for (const { id, nombre } of presentes) {
    const par = sala.pares.get(id);
    if (par?.pc.connectionState === "connected") {
      Object.assign(par, { presente: true, nombre });
      continue;
    }
    enFila(() => (sala.miId > id ? proponer(crearPar(id, nombre)) : enviarSenal(id, { pide: true })));
  }
  emitir("cambio");
}

export function alEntrarOtro({ id, nombre }) {
  const par = sala.pares.get(id);
  if (par) Object.assign(par, { presente: true, nombre });
}

export function alSalir(id) {
  const par = sala.pares.get(id);
  if (!par) return;
  par.presente = false;
  // Si la conexión directa sigue viva, puede ser solo un corte del servidor: se espera
  if (par.pc.connectionState !== "connected") cerrarPar(id);
}

export function recibirSenal({ de, nombre, datos }) {
  enFila(() => procesar(de, nombre, datos ?? {}));
}

async function procesar(de, nombre, d) {
  let par = sala.pares.get(de);
  if (par) par.presente = true;

  if (d.pide) {
    if (sala.miId > de) await proponer(crearPar(de, nombre));
    return;
  }
  if (d.reiniciar) return par && reiniciar(par);

  if (d.candidato) {
    if (!par || par.conexion !== d.conexion) return;
    if (par.pc.remoteDescription) await par.pc.addIceCandidate(d.candidato).catch(() => {});
    else par.cola.push(d.candidato);
    return;
  }

  if (d.sdp?.type === "offer") {
    if (!par || par.conexion !== d.conexion) par = crearPar(de, nombre, d.conexion);
    await par.pc.setRemoteDescription(d.sdp);
    if (!par.audio) {
      for (const t of par.pc.getTransceivers()) {
        t.direction = t.receiver.track.kind === "audio" && sala.visor ? "inactive" : "sendrecv";
        par[t.receiver.track.kind] = t;
      }
      preferirCodecs(par);
      await ponerPistas(par);
    }
    await par.pc.setLocalDescription();
    enviarSenal(de, { sdp: par.pc.localDescription, conexion: par.conexion });
  } else if (d.sdp?.type === "answer") {
    if (!par || par.conexion !== d.conexion || par.pc.signalingState !== "have-local-offer") return;
    await par.pc.setRemoteDescription(d.sdp);
    await ajustar(par);
  } else {
    return;
  }
  for (const c of par.cola.splice(0)) await par.pc.addIceCandidate(c).catch(() => {});
}

/* ---------- medios ---------- */
function preferirCodecs(par) {
  ordenarCodecs(par.audio, "audio", CODECS_AUDIO);
  ordenarCodecs(par.video, "video", CODECS_VIDEO);
}

function ordenarCodecs(transceptor, tipo, primeros) {
  const codecs = RTCRtpReceiver.getCapabilities?.(tipo)?.codecs;
  if (!transceptor?.setCodecPreferences || !codecs) return;
  const rango = (c) => { const i = primeros.indexOf(c.mimeType); return i < 0 ? primeros.length : i; };
  try { transceptor.setCodecPreferences([...codecs].sort((a, b) => rango(a) - rango(b))); } catch {}
}

export async function ponerPistas(par) {
  await par.audio?.sender.replaceTrack(sala.visor ? null : sala.mic);
  await par.video?.sender.replaceTrack(sala.pantalla);
  await ajustar(par);
}
export const ponerPistasEnTodos = () => Promise.all([...sala.pares.values()].map(ponerPistas));

/** Voz primero; la pantalla conserva la nitidez y sacrifica fluidez. */
export async function ajustar(par) {
  await cambiarEnvio(par.audio, { priority: "high", networkPriority: "high" });
  await cambiarEnvio(par.video, { ...PERFILES[sala.calidad], priority: "low", networkPriority: "low", active: par.quiereVideo }, "maintain-resolution");
}
export const ajustarTodos = () => sala.pares.forEach(ajustar);

async function cambiarEnvio(transceptor, valores, degradacion) {
  if (!transceptor) return;
  const parametros = transceptor.sender.getParameters();
  if (!parametros.encodings?.length) return;
  Object.assign(parametros.encodings[0], valores);
  if (degradacion) parametros.degradationPreference = degradacion;
  try {
    await transceptor.sender.setParameters(parametros);
  } catch {
    // Algunos navegadores no aceptan la preferencia de degradación: se aplica el resto
    delete parametros.degradationPreference;
    await transceptor.sender.setParameters(parametros).catch(() => {});
  }
}

function ponerSonido(par, pista) {
  if (sala.visor) return;
  par.sonido = new Audio();
  par.sonido.autoplay = true;
  par.sonido.srcObject = new MediaStream([pista]);
  par.sonido.play().catch(() => avisar("Toca la pantalla para oír"));
}

export const reanudarSonidos = () => sala.pares.forEach((p) => p.sonido?.paused && p.sonido.play().catch(() => {}));

function ponerVista(par, pista) {
  par.vista?.remove();
  const video = document.createElement("video");
  Object.assign(video, { autoplay: true, muted: true, playsInline: true, hidden: true });
  video.setAttribute("playsinline", "");
  video.srcObject = new MediaStream([pista]);
  video.addEventListener("loadedmetadata", () => emitir("cambio"));
  document.getElementById("pantallas").append(video);
  par.vista = video;
  emitir("cambio");
}

/* ---------- canal de datos: chat, archivos y avisos entre aparatos ---------- */
function prepararCanal(par, canal) {
  par.canal = canal;
  canal.binaryType = "arraybuffer";
  canal.onopen = () => { emitir("canal-abierto", par); emitir("cambio"); };
  canal.onmessage = ({ data }) => {
    if (typeof data !== "string") return emitir("binario", par, data);
    let m;
    try { m = JSON.parse(data); } catch { return; }
    if (m.tipo === "adios") return cerrarPar(par.id);
    emitir("mensaje", par, m);
  };
}

/* ---------- medición: datos usados y diagnóstico ---------- */
const LIMITES = { cpu: "procesador", bandwidth: "señal", other: "otro" };

export async function medir() {
  let total = sala.bytesCerrados;
  const lineas = [];
  for (const par of sala.pares.values()) {
    const stats = await par.pc.getStats().catch(() => null);
    if (!stats) continue;
    let ruta = "", envio = "";
    stats.forEach((r) => {
      if (r.type === "transport") {
        par.bytes = (r.bytesSent ?? 0) + (r.bytesReceived ?? 0);
        const pareja = stats.get(r.selectedCandidatePairId);
        const local = pareja && stats.get(pareja.localCandidateId);
        const remoto = pareja && stats.get(pareja.remoteCandidateId);
        if (local) ruta = [local, remoto].some((c) => c?.candidateType === "relay") ? "por TURN" : "directa";
      }
      if (r.type === "outbound-rtp" && r.kind === "video" && r.framesPerSecond) {
        const codec = stats.get(r.codecId)?.mimeType.split("/")[1] ?? "?";
        const limite = LIMITES[r.qualityLimitationReason];
        envio = `envío ${codec} a ${Math.round(r.framesPerSecond)} fps${limite ? ` (frenado por ${limite})` : ""}`;
      }
    });
    total += par.bytes;
    lineas.push(`${par.nombre}: conexión ${ruta || "—"}${envio ? ` · ${envio}` : ""}`);
  }
  return { total, diagnostico: lineas.join("\n") };
}
