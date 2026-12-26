/**
 * Lo conversado en esta sesión. Vive solo en este aparato: sobrevive a recargar la página,
 * se borra al pulsar «Salir» y se puede guardar como apuntes para Obsidian.
 */
import { sala } from "./estado.js";
import { esCodigo, lenguajeDe, sinCercas } from "./sintaxis.js";
import { crearZip } from "./zip.js";
import { registrar } from "./registro.js";

const CADUCA_MS = 12 * 3600_000; // restos de pestañas cerradas sin pulsar «Salir»
const mensajes = []; // { t, autor, texto } o { t, autor, nombre, blob }
let guardados = 0;

/* ---------- base local (IndexedDB); si el navegador la bloquea, queda solo en memoria ---------- */
let base = null;
function abrir() {
  return (base ??= new Promise((listo, falla) => {
    const pedido = indexedDB.open("sala-estudio", 1);
    pedido.onupgradeneeded = () => pedido.result.createObjectStore("mensajes", { autoIncrement: true }).createIndex("sesion", "sesion");
    pedido.onsuccess = () => listo(pedido.result);
    pedido.onerror = () => falla(pedido.error);
  }));
}
async function usar(modo, tarea) {
  try {
    const db = await abrir();
    return await new Promise((listo, falla) => {
      const tx = db.transaction("mensajes", modo);
      const pedido = tarea(tx.objectStore("mensajes"));
      tx.oncomplete = () => listo(pedido?.result);
      tx.onerror = tx.onabort = () => falla(tx.error);
    });
  } catch (e) {
    registrar(`No se pudo usar el guardado local: ${e?.message ?? e}`);
    return null;
  }
}
/** Borra los mensajes que cumplan la condición. */
const borrarSi = (condicion) => usar("readwrite", (tabla) => {
  tabla.openCursor().onsuccess = ({ target: { result: c } }) => {
    if (!c) return;
    if (condicion(c.value)) c.delete();
    c.continue();
  };
});

/* ---------- uso ---------- */
export function anotar(mensaje) {
  const m = { t: Date.now(), ...mensaje };
  mensajes.push(m);
  usar("readwrite", (tabla) => tabla.add({ ...m, sesion: sala.miId }));
}

/** Recupera lo conversado antes de recargar (una sola vez por carga). */
let recuperado = false;
export async function recuperar() {
  if (recuperado) return [];
  recuperado = true;
  await borrarSi((m) => Date.now() - m.t > CADUCA_MS);
  const viejos = (await usar("readonly", (tabla) => tabla.index("sesion").getAll(sala.miId))) ?? [];
  mensajes.unshift(...viejos);
  return viejos;
}

export const haySinGuardar = () => mensajes.length > guardados;
export const olvidar = () => borrarSi((m) => m.sesion === sala.miId);

/* ---------- apuntes ---------- */
const dos = (n) => String(n).padStart(2, "0");
const limpiarNombre = (n) => n.replace(/[\\/:*?"<>|#^[\]\x00-\x1f]+/g, "-").replace(/^\.+/, "").slice(-80) || "archivo";
/** Cerca más larga que cualquier serie de ` dentro del código, para que no la rompa. */
const cerca = (texto) => "`".repeat(Math.max(3, ...(texto.match(/`+/g) ?? []).map((s) => s.length + 1)));

export async function guardarSesion(yo) {
  if (!mensajes.length) return false;
  const d = new Date(mensajes[0].t);
  const fecha = `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
  const nombre = `Sesion ${fecha} ${dos(d.getHours())}-${dos(d.getMinutes())}`;
  const quien = (autor) => (autor === "Tú" ? yo : autor);
  const personas = [...new Set([yo, ...mensajes.map((m) => quien(m.autor)), ...[...sala.pares.values()].map((p) => p.nombre)])];

  const adjuntos = [], usados = new Set();
  const lineas = ["---", `fecha: ${fecha}`, "tags: [estudio]", "participantes:", ...personas.map((p) => `  - ${JSON.stringify(p)}`), "---", "", `# Sesión de estudio ${fecha}`, ""];
  for (const m of mensajes) {
    const h = new Date(m.t);
    lineas.push(`**${quien(m.autor)}** · ${dos(h.getHours())}:${dos(h.getMinutes())}`, "");
    if (m.blob) {
      // Con la fecha delante no choca con adjuntos de otras sesiones en la bóveda
      let archivo = `${fecha} ${limpiarNombre(m.nombre)}`;
      for (let i = 2; usados.has(archivo.toLowerCase()); i++) archivo = `${fecha} ${i} ${limpiarNombre(m.nombre)}`;
      usados.add(archivo.toLowerCase());
      adjuntos.push({ ruta: `${nombre}/adjuntos/${archivo}`, blob: m.blob });
      lineas.push(`${m.blob.type.startsWith("image/") ? "!" : ""}[[${archivo}]]`);
    } else if (esCodigo(m.texto)) {
      const codigo = sinCercas(m.texto), c = cerca(codigo);
      lineas.push(c + lenguajeDe(codigo), codigo, c);
    } else {
      lineas.push(m.texto);
    }
    lineas.push("");
  }

  const zip = await crearZip([{ ruta: `${nombre}/${nombre}.md`, blob: new Blob([lineas.join("\n")]) }, ...adjuntos], d);
  const url = URL.createObjectURL(zip);
  Object.assign(document.createElement("a"), { href: url, download: `${nombre}.zip` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  guardados = mensajes.length;
  return true;
}
