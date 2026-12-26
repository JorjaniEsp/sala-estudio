/** Chat de código, mensajes y archivos. Todo viaja directo entre los aparatos y se borra al salir. */
import { $, sala, en, avisar, guardado } from "./estado.js";
import { mandar, mandarATodos, canalAbierto } from "./pares.js";
import { resaltar, esCodigo, sinCercas } from "./sintaxis.js";
import { anotar, recuperar } from "./historial.js";
import { alertar } from "./avisos.js";
import { sonar } from "./audio.js";

const MAX_ARCHIVO = 10 * 1024 * 1024;
const MAX_TEXTO = 60_000;
const MAX_MENSAJES = 80;
const TROZO = 16 * 1024;
const BUFER_MAX = 512 * 1024;
const IMAGEN = /^image\/(png|jpeg|gif|webp)$/;
const TITULO = document.title;

let sinLeer = 0;      // mensajes sin ver con el chat cerrado
let enOtraVentana = 0; // mensajes que llegaron mientras mirabas otra ventana
const envios = new Map(); // id -> archivo que estoy enviando

/* ---------- abrir y cerrar ---------- */
export const chatVisible = () => $("sala").classList.contains("con-chat") && !$("sala").classList.contains("limpia");

export function abrirChat(si) {
  $("sala").classList.toggle("con-chat", si);
  if (si) {
    $("sala").classList.remove("limpia");
    sinLeer = 0;
    $("avisos").replaceChildren();
    bajarAlFinal();
  }
  $("nuevos").hidden = !sinLeer;
  $("abrir-chat").classList.toggle("activo", si);
}
$("abrir-chat").onclick = () => abrirChat(!chatVisible());
$("cerrar-chat").onclick = () => abrirChat(false);

document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  enOtraVentana = 0;
  document.title = TITULO;
});

const conectados = () => [...sala.pares.values()].filter(canalAbierto);
export const hayAlguien = () => conectados().length > 0;
const bajarAlFinal = () => ($("mensajes").scrollTop = $("mensajes").scrollHeight);

/* ---------- pintar mensajes ---------- */
function agregar(autor, contenido, { accion, resumen, url, callado = false } = {}) {
  const lista = $("mensajes");
  lista.querySelector(".guia")?.remove();
  const pegadoAlFinal = lista.scrollHeight - lista.scrollTop - lista.clientHeight < 40;

  const caja = document.createElement("article");
  caja.className = autor === "Tú" ? "mensaje mio" : "mensaje";
  if (url) caja.dataset.url = url;
  const cabeza = document.createElement("header");
  cabeza.append(Object.assign(document.createElement("span"), { className: "autor", textContent: autor }));
  if (accion) cabeza.append(accion);
  caja.append(cabeza, contenido);
  lista.append(caja);

  // Los mensajes viejos se van y liberan su memoria
  while (lista.children.length > MAX_MENSAJES) {
    const viejo = lista.firstElementChild;
    if (viejo.dataset.url) URL.revokeObjectURL(viejo.dataset.url);
    viejo.remove();
  }
  // Solo baja si ya estabas abajo: no te mueve mientras lees algo de arriba
  if (pegadoAlFinal || autor === "Tú") bajarAlFinal();
  if (autor !== "Tú" && !callado) notificar(autor, resumen);
  return caja;
}

function notificar(autor, resumen) {
  if (!chatVisible()) {
    $("nuevos").textContent = ++sinLeer;
    $("nuevos").hidden = false;
    avisar(`${autor}: ${resumen}`);
  }
  if (document.hidden) {
    document.title = `(${++enOtraVentana}) ${TITULO}`;
    sonar();
  }
}

const LARGO = (texto) => texto.split("\n").length > 12 || texto.length > 700;
const boton = (textContent) => Object.assign(document.createElement("button"), { type: "button", className: "chico", textContent });

async function copiar(texto, pre, aviso) {
  try {
    await navigator.clipboard.writeText(texto);
    getSelection().removeAllRanges();
    if (aviso) { aviso.textContent = "Copiado"; setTimeout(() => (aviso.textContent = "Copiar"), 1500); }
    pre.closest(".mensaje, dialog")?.classList.add("copiado");
    setTimeout(() => pre.closest(".mensaje, dialog")?.classList.remove("copiado"), 600);
  } catch {
    getSelection().selectAllChildren(pre); // sin permiso de portapapeles: queda seleccionado para Ctrl+C
  }
}

function agregarTexto(autor, texto, opciones = {}) {
  const resumen = texto.trim().split("\n")[0].slice(0, 60);
  if (!esCodigo(texto)) {
    const parrafo = Object.assign(document.createElement("p"), { className: "texto", textContent: texto, title: "Doble clic para copiar" });
    parrafo.addEventListener("dblclick", () => copiar(texto, parrafo));
    return agregar(autor, parrafo, { resumen, ...opciones });
  }
  texto = sinCercas(texto);
  const pre = document.createElement("pre");
  pre.append(resaltar(texto));
  pre.title = "Doble clic para copiar";
  const acciones = document.createElement("span");
  acciones.className = "acciones";
  const botonCopiar = boton("Copiar");
  botonCopiar.onclick = () => copiar(texto, pre, botonCopiar);
  pre.addEventListener("dblclick", () => copiar(texto, pre, botonCopiar));
  if (LARGO(texto)) {
    const expandir = boton("Expandir");
    expandir.onclick = () => verEnGrande(autor, texto);
    acciones.append(expandir);
  }
  acciones.append(botonCopiar);
  agregar(autor, pre, { accion: acciones, resumen, ...opciones });
}

/* ---------- ver un código largo en grande ---------- */
function verEnGrande(autor, texto) {
  const dialogo = $("codigo-grande");
  const pre = dialogo.querySelector("pre");
  pre.replaceChildren(resaltar(texto));
  dialogo.querySelector(".autor").textContent = `Código de ${autor}`;
  const botonCopiar = dialogo.querySelector("#copiar-grande");
  botonCopiar.onclick = () => copiar(texto, pre, botonCopiar);
  pre.ondblclick = () => copiar(texto, pre, botonCopiar);
  dialogo.showModal();
}
$("cerrar-grande").onclick = () => $("codigo-grande").close();
// Clic fuera del recuadro cierra
$("codigo-grande").addEventListener("click", (e) => e.target === e.currentTarget && e.currentTarget.close());

function contenidoArchivo(nombre, blob) {
  const url = URL.createObjectURL(blob);
  const bajar = Object.assign(document.createElement("a"), { href: url, download: nombre, textContent: IMAGEN.test(blob.type) ? "Descargar" : `Descargar ${nombre}` });
  if (!IMAGEN.test(blob.type)) return { contenido: bajar, url };
  const img = Object.assign(document.createElement("img"), { src: url, alt: nombre });
  img.onclick = () => window.open(url);
  return { contenido: img, accion: bajar, url };
}

function mostrarArchivo(caja, nombre, blob, nota) {
  const { contenido, accion, url } = contenidoArchivo(nombre, blob);
  caja.querySelector(".progreso").replaceWith(contenido);
  if (accion) caja.firstChild.append(accion);
  if (nota) caja.firstChild.querySelector(".autor").append(Object.assign(document.createElement("span"), { className: "nota", textContent: ` · ${nota}` }));
  caja.dataset.url = url;
}

const progreso = (texto) => Object.assign(document.createElement("span"), { className: "progreso", textContent: texto });

/* ---------- enviar texto: Enter envía, Shift+Enter hace salto de línea ---------- */
$("envio").onsubmit = (e) => {
  e.preventDefault();
  if (enviarTexto($("texto").value)) $("texto").value = "";
};

/** aviso: además del chat, le salta a la otra persona aunque esté en su editor. */
export function enviarTexto(texto, { aviso = false } = {}) {
  const falla = !texto.trim() ? " " : !hayAlguien() ? "Todavía no hay nadie conectado" : new Blob([texto]).size > MAX_TEXTO ? "Es muy largo: envíalo como archivo" : "";
  if (falla) {
    if (falla.trim()) avisar(falla);
    return false;
  }
  mandarATodos({ tipo: "texto", texto, aviso });
  agregarTexto("Tú", texto);
  anotar({ autor: "Tú", texto });
  return true;
}

/** Vuelve a mostrar lo conversado antes de recargar la página. */
export async function restaurarChat() {
  for (const m of (await recuperar()).slice(-MAX_MENSAJES)) {
    if (m.blob) mostrarArchivo(agregar(m.autor, progreso(""), { callado: true }), m.nombre, m.blob);
    else agregarTexto(m.autor, m.texto, { callado: true });
  }
}
$("texto").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    $("envio").requestSubmit();
  }
});

/* ---------- enviar archivos: progreso real y confirmación de entrega ---------- */
export function enviarArchivo(blob, nombre) {
  if (blob.size > MAX_ARCHIVO) return avisar("El archivo pasa de 10 MB");
  const destinos = conectados();
  if (!destinos.length) return avisar("Todavía no hay nadie conectado");

  anotar({ autor: "Tú", nombre, blob });
  const id = crypto.randomUUID();
  const caja = agregar("Tú", progreso(`Enviando ${nombre}…`));
  const envio = { id, nombre, blob, caja, avance: new Map(), pendientes: new Set(destinos.map((p) => p.id)), fallos: 0 };
  envios.set(id, envio);

  for (const par of destinos) {
    envio.avance.set(par.id, 0);
    // Un archivo a la vez por aparato, en orden
    par.colaArchivos = (par.colaArchivos ?? Promise.resolve())
      .then(() => enviarA(par, envio))
      .catch(() => terminarCon(envio, par.id, true));
  }
}

async function enviarA(par, envio) {
  const { canal } = par;
  const { blob } = envio;
  mandar(par, { tipo: "archivo", id: envio.id, nombre: envio.nombre, mime: blob.type, tam: blob.size });
  canal.bufferedAmountLowThreshold = BUFER_MAX / 2;
  for (let i = 0; i < blob.size; i += TROZO) {
    if (canal.readyState !== "open") throw new Error("canal cerrado");
    if (canal.bufferedAmount > BUFER_MAX) await vaciado(canal);
    canal.send(await blob.slice(i, i + TROZO).arrayBuffer());
    // Lo que de verdad salió es lo encolado menos lo que sigue esperando
    envio.avance.set(par.id, Math.max(0, i + TROZO - canal.bufferedAmount) / blob.size);
    pintarEnvio(envio);
  }
}

const vaciado = (canal) => new Promise((listo) => {
  canal.addEventListener("bufferedamountlow", listo, { once: true });
  canal.addEventListener("close", listo, { once: true });
});

function pintarEnvio(envio) {
  const texto = envio.caja.querySelector(".progreso");
  if (!texto) return;
  const pct = Math.min(99, Math.round(Math.min(...envio.avance.values()) * 100));
  texto.textContent = pct >= 99 ? `Entregando ${envio.nombre}…` : `Enviando ${envio.nombre}… ${pct}%`;
}

function terminarCon(envio, parId, fallo = false) {
  if (!envio.pendientes.delete(parId)) return;
  if (fallo) envio.fallos++;
  if (envio.pendientes.size) return;
  envios.delete(envio.id);
  const nota = envio.fallos ? "no le llegó a alguien" : "entregado";
  mostrarArchivo(envio.caja, envio.nombre, envio.blob, nota);
  if (envio.fallos) avisar(`${envio.nombre} no le llegó a alguien`);
}

/* ---------- arrastrar y pegar archivos ---------- */
$("archivo").onchange = (e) => {
  for (const f of e.target.files) enviarArchivo(f, f.name);
  e.target.value = "";
};
$("texto").addEventListener("paste", (e) => {
  const archivo = [...e.clipboardData.files][0];
  if (!archivo) return;
  e.preventDefault();
  enviarArchivo(archivo, archivo.name || "imagen.png");
});

let arrastres = 0;
const llevaArchivos = (e) => [...(e.dataTransfer?.types ?? [])].includes("Files");
$("sala").addEventListener("dragenter", (e) => {
  if (!llevaArchivos(e)) return;
  arrastres++;
  $("soltar").hidden = false;
});
$("sala").addEventListener("dragleave", () => {
  if (--arrastres <= 0) { arrastres = 0; $("soltar").hidden = true; }
});
$("sala").addEventListener("dragover", (e) => llevaArchivos(e) && e.preventDefault());
$("sala").addEventListener("drop", (e) => {
  arrastres = 0;
  $("soltar").hidden = true;
  if (!llevaArchivos(e)) return;
  e.preventDefault();
  abrirChat(true);
  for (const f of e.dataTransfer.files) enviarArchivo(f, f.name);
});

/* ---------- recibir ---------- */
en("mensaje", (par, m) => {
  if (m.tipo === "texto" && typeof m.texto === "string") {
    anotar({ autor: par.nombre, texto: m.texto });
    agregarTexto(par.nombre, m.texto, { callado: !!m.aviso && chatVisible() });
    if (m.aviso) alertar(par.nombre, { cuerpo: m.texto.slice(0, 200) });
    return;
  }
  if (m.tipo === "archivo-ok") {
    const envio = envios.get(m.id);
    return envio && terminarCon(envio, par.id);
  }
  if (m.tipo !== "archivo" || !(m.tam >= 0 && m.tam <= MAX_ARCHIVO)) return;
  const nombre = String(m.nombre ?? "archivo").slice(0, 120);
  const caja = agregar(par.nombre, progreso(`Recibiendo ${nombre}…`), { resumen: `está enviando ${nombre}` });
  par.entrante = { id: m.id, nombre, mime: String(m.mime ?? ""), tam: m.tam, trozos: [], llevo: 0, caja };
  if (!m.tam) terminarRecepcion(par);
});

en("binario", (par, datos) => {
  const f = par.entrante;
  if (!f) return;
  f.trozos.push(datos);
  f.llevo += datos.byteLength;
  if (f.llevo > f.tam) { par.entrante = null; return; }
  f.caja.querySelector(".progreso").textContent = `Recibiendo ${f.nombre}… ${Math.round((f.llevo / f.tam) * 100)}%`;
  if (f.llevo === f.tam) terminarRecepcion(par);
});

function terminarRecepcion(par) {
  const f = par.entrante;
  par.entrante = null;
  const blob = new Blob(f.trozos, { type: f.mime });
  anotar({ autor: par.nombre, nombre: f.nombre, blob });
  mostrarArchivo(f.caja, f.nombre, blob);
  mandar(par, { tipo: "archivo-ok", id: f.id });
}

en("par-cerrado", (par) => {
  if (par.entrante) par.entrante.caja.querySelector(".progreso").textContent = `${par.entrante.nombre} no llegó completo`;
  for (const envio of envios.values()) terminarCon(envio, par.id, true);
});

/* ---------- tamaño del chat: arrastra el borde ---------- */
const tirador = $("tirador");
const ponerTamano = (propiedad, valor) => {
  if (valor) $("sala").style.setProperty(propiedad, valor);
  else $("sala").style.removeProperty(propiedad);
};
ponerTamano("--ancho-chat", guardado.leer("ancho-chat"));
ponerTamano("--alto-chat", guardado.leer("alto-chat"));

tirador.addEventListener("pointerdown", (e) => {
  e.preventDefault();
  tirador.setPointerCapture(e.pointerId);
  const vertical = matchMedia("(max-width: 700px)").matches;
  const zona = $("centro").getBoundingClientRect();
  const mover = (ev) => {
    if (vertical) {
      const alto = Math.min(0.85, Math.max(0.25, (zona.bottom - ev.clientY) / zona.height));
      ponerTamano("--alto-chat", `${(alto * 100).toFixed(1)}%`);
    } else {
      const ancho = Math.min(zona.width * 0.7, Math.max(260, zona.right - ev.clientX));
      ponerTamano("--ancho-chat", `${Math.round(ancho)}px`);
    }
  };
  const soltar = () => {
    tirador.removeEventListener("pointermove", mover);
    guardado.escribir("ancho-chat", $("sala").style.getPropertyValue("--ancho-chat"));
    guardado.escribir("alto-chat", $("sala").style.getPropertyValue("--alto-chat"));
  };
  tirador.addEventListener("pointermove", mover);
  tirador.addEventListener("pointerup", soltar, { once: true });
  tirador.addEventListener("pointercancel", soltar, { once: true });
});
// Doble clic en el borde: vuelve al tamaño normal
tirador.addEventListener("dblclick", () => {
  ponerTamano("--ancho-chat", ""); ponerTamano("--alto-chat", "");
  guardado.escribir("ancho-chat", ""); guardado.escribir("alto-chat", "");
});
