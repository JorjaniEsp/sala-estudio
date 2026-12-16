/** Chat de código y archivos. Todo viaja directo entre los aparatos y se borra al salir. */
import { $, sala, en, avisar } from "./estado.js";
import { mandar, mandarATodos, canalAbierto } from "./pares.js";

const MAX_ARCHIVO = 10 * 1024 * 1024;
const MAX_TEXTO = 60_000;
const MAX_MENSAJES = 80;
const TROZO = 16 * 1024;
const BUFER_MAX = 512 * 1024;
const IMAGEN = /^image\/(png|jpeg|gif|webp)$/;

let sinLeer = 0;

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
}
$("abrir-chat").onclick = () => abrirChat(!chatVisible());
$("cerrar-chat").onclick = () => abrirChat(false);

const hayAlguien = () => [...sala.pares.values()].some(canalAbierto);
const bajarAlFinal = () => ($("mensajes").scrollTop = $("mensajes").scrollHeight);

/* ---------- pintar mensajes ---------- */
function agregar(autor, contenido, { accion, resumen, url } = {}) {
  const lista = $("mensajes");
  lista.querySelector(".guia")?.remove();
  const pegadoAlFinal = lista.scrollHeight - lista.scrollTop - lista.clientHeight < 40;

  const caja = document.createElement("article");
  caja.className = autor === "Tú" ? "mensaje mio" : "mensaje";
  if (url) caja.dataset.url = url;
  const cabeza = document.createElement("header");
  cabeza.append(autor);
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
  if (autor !== "Tú" && !chatVisible()) {
    $("nuevos").textContent = ++sinLeer;
    $("nuevos").hidden = false;
    avisar(`${autor}: ${resumen}`);
  }
  return caja;
}

function agregarTexto(autor, texto) {
  const pre = document.createElement("pre");
  pre.textContent = texto;
  const copiar = Object.assign(document.createElement("button"), { type: "button", textContent: "Copiar" });
  copiar.onclick = async () => {
    try {
      await navigator.clipboard.writeText(texto);
      copiar.textContent = "Copiado";
    } catch {
      getSelection().selectAllChildren(pre); // sin permiso de portapapeles: queda seleccionado para Ctrl+C
    }
  };
  agregar(autor, pre, { accion: copiar, resumen: texto.trim().split("\n")[0].slice(0, 60) });
}

function contenidoArchivo(nombre, blob) {
  const url = URL.createObjectURL(blob);
  const bajar = Object.assign(document.createElement("a"), { href: url, download: nombre, textContent: `Descargar ${nombre}` });
  if (!IMAGEN.test(blob.type)) return { contenido: bajar, url };
  const img = Object.assign(document.createElement("img"), { src: url, alt: nombre });
  img.onclick = () => window.open(url);
  return { contenido: img, accion: bajar, url };
}

function agregarArchivo(autor, nombre, blob) {
  const { contenido, accion, url } = contenidoArchivo(nombre, blob);
  agregar(autor, contenido, { accion, url, resumen: IMAGEN.test(blob.type) ? "envió una imagen" : `envió ${nombre}` });
}

/* ---------- enviar ---------- */
$("envio").onsubmit = (e) => {
  e.preventDefault();
  const texto = $("texto").value;
  if (!texto.trim()) return;
  if (!hayAlguien()) return avisar("Todavía no hay nadie conectado");
  if (new Blob([texto]).size > MAX_TEXTO) return avisar("Es muy largo: envíalo como archivo");
  mandarATodos({ tipo: "texto", texto });
  agregarTexto("Tú", texto);
  $("texto").value = "";
};
$("texto").onkeydown = (e) => {
  if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); $("envio").requestSubmit(); }
};

export function enviarArchivo(blob, nombre) {
  if (blob.size > MAX_ARCHIVO) return avisar("El archivo pasa de 10 MB");
  if (!hayAlguien()) return avisar("Todavía no hay nadie conectado");
  const caja = agregar("Tú", progreso(`Enviando ${nombre}`));
  const envios = [...sala.pares.values()].filter(canalAbierto).map((par) => {
    par.envios = (par.envios ?? Promise.resolve()).then(() => enviarA(par, blob, nombre, (pct) => caja.lastChild.textContent = `Enviando ${nombre}… ${pct}%`));
    return par.envios;
  });
  Promise.allSettled(envios).then((r) => {
    if (r.some((x) => x.status === "rejected")) avisar(`No le llegó ${nombre} a alguien`);
    const { contenido, accion, url } = contenidoArchivo(nombre, blob);
    caja.lastChild.replaceWith(contenido);
    if (accion) caja.firstChild.append(accion);
    caja.dataset.url = url;
  });
}

async function enviarA(par, blob, nombre, alAvanzar) {
  const { canal } = par;
  mandar(par, { tipo: "archivo", nombre, mime: blob.type, tam: blob.size });
  canal.bufferedAmountLowThreshold = BUFER_MAX / 2;
  for (let i = 0; i < blob.size; i += TROZO) {
    if (canal.readyState !== "open") throw new Error("canal cerrado");
    if (canal.bufferedAmount > BUFER_MAX) await vaciado(canal);
    canal.send(await blob.slice(i, i + TROZO).arrayBuffer());
    alAvanzar(Math.round(((i + TROZO) / blob.size) * 100));
  }
}

const vaciado = (canal) => new Promise((listo) => {
  canal.addEventListener("bufferedamountlow", listo, { once: true });
  canal.addEventListener("close", listo, { once: true });
});

function progreso(texto) {
  return Object.assign(document.createElement("span"), { className: "progreso", textContent: `${texto}…` });
}

$("archivo").onchange = (e) => {
  for (const f of e.target.files) enviarArchivo(f, f.name);
  e.target.value = "";
};
// Pegar una imagen en el cuadro de texto la envía
$("texto").addEventListener("paste", (e) => {
  const archivo = [...e.clipboardData.files][0];
  if (!archivo) return;
  e.preventDefault();
  enviarArchivo(archivo, archivo.name || "imagen.png");
});
$("sala").addEventListener("dragover", (e) => e.preventDefault());
$("sala").addEventListener("drop", (e) => {
  e.preventDefault();
  for (const f of e.dataTransfer.files) enviarArchivo(f, f.name);
});

/* ---------- recibir ---------- */
en("mensaje", (par, m) => {
  if (m.tipo === "texto" && typeof m.texto === "string") return agregarTexto(par.nombre, m.texto);
  if (m.tipo !== "archivo" || !(m.tam >= 0 && m.tam <= MAX_ARCHIVO)) return;
  const nombre = String(m.nombre ?? "archivo").slice(0, 120);
  const caja = agregar(par.nombre, progreso(`Recibiendo ${nombre}`), { resumen: `está enviando ${nombre}` });
  par.entrante = { nombre, mime: String(m.mime ?? ""), tam: m.tam, trozos: [], llevo: 0, caja };
  if (!m.tam) terminarRecepcion(par);
});

en("binario", (par, datos) => {
  const f = par.entrante;
  if (!f) return;
  f.trozos.push(datos);
  f.llevo += datos.byteLength;
  if (f.llevo > f.tam) { par.entrante = null; return; }
  f.caja.lastChild.textContent = `Recibiendo ${f.nombre}… ${Math.round((f.llevo / f.tam) * 100)}%`;
  if (f.llevo === f.tam) terminarRecepcion(par);
});

function terminarRecepcion(par) {
  const f = par.entrante;
  par.entrante = null;
  const { contenido, accion, url } = contenidoArchivo(f.nombre, new Blob(f.trozos, { type: f.mime }));
  f.caja.lastChild.replaceWith(contenido);
  if (accion) f.caja.firstChild.append(accion);
  f.caja.dataset.url = url;
}

en("par-cerrado", (par) => {
  if (par.entrante) par.entrante.caja.lastChild.textContent = `${par.entrante.nombre} no llegó completo`;
});
