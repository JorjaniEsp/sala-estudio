/** Punto de entrada: formulario, conexión con la sala, estado de cada persona y opciones. */
import { $, sala, esMovil, guardado, en, emitir, ponerEstado, avisar } from "./estado.js";
import "./iconos.js";
import { alRecibir, conectar, desconectar, senalLista, simularCaida } from "./senal.js";
import { alEntrar, alEntrarOtro, alSalir, recibirSenal, cerrarTodos, despedirse, reanudarSonidos, ajustarTodos, medir } from "./pares.js";
import { pedirMicrofono, prepararAudio } from "./audio.js";
import { prepararBotones } from "./medios.js";
import { abrirChat, restaurarChat } from "./chat.js";
import "./panel.js";
import "./escritorio.js";
import { alertar, pedirPermiso } from "./avisos.js";
import { guardarSesion, haySinGuardar, olvidar } from "./historial.js";
import { pintarPantallas } from "./vista.js";
import { icono } from "./iconos.js";
import { registrar, informe, describirYo } from "./registro.js";

const MOTIVOS = {
  4001: "Clave incorrecta.",
  4002: "La sala está llena (4 aparatos).",
  4003: "Entraste desde otra pestaña.",
  4004: "Demasiados intentos fallidos. Espera 15 minutos.",
};
const ESTADOS = { disconnected: "señal inestable", failed: "reconectando…" };

/* ---------- entrada: recuerda nombre, clave y tipo de aparato ---------- */
$("nombre").value = guardado.leer("nombre") ?? "";
$("clave").value = decodeURIComponent(location.hash.slice(1)) || guardado.leer("clave") || "";
$("visor").checked = guardado.leer("visor") === null ? esMovil : guardado.leer("visor") === "1";

$("entrada").onsubmit = async (e) => {
  e.preventDefault();
  $("error").textContent = "";
  guardado.escribir("nombre", $("nombre").value);
  guardado.escribir("visor", $("visor").checked ? "1" : "0");
  sala.visor = $("visor").checked;
  if (!sala.visor && !sala.mic && !(await pedirMicrofono())) {
    $("error").textContent = "No se pudo usar el micrófono. Da el permiso o marca «solo pantalla».";
    return;
  }
  prepararBotones();
  await prepararAudio();
  await restaurarChat();
  pedirPermiso(); // notificaciones: no hace falta esperar la respuesta
  $("entrada").hidden = true;
  $("sala").hidden = false;
  ponerEstado("Conectando…");
  conectar({ clave: $("clave").value, nombre: $("nombre").value });
  abrirChat(!esMovil && innerWidth > 1100);
  pintarPantallas();
};

/* ---------- mensajes del servidor ---------- */
alRecibir({
  bienvenida: (m) => {
    guardado.escribir("clave", $("clave").value); // la próxima vez entras con un toque
    alEntrar(m.ice, m.presentes);
  },
  senal: recibirSenal,
  entro: alEntrarOtro,
  salio: (m) => alSalir(m.id),
  caida: resumen,
  rechazo: (codigo) => {
    cerrarTodos();
    $("sala").hidden = true;
    $("entrada").hidden = false;
    $("error").textContent = MOTIVOS[codigo] ?? "No se pudo entrar.";
    emitir("cambio");
  },
});

/* ---------- estado arriba: cada persona con su señal y si está hablando ---------- */
function persona(par) {
  const conectado = par.pc.connectionState === "connected";
  const chip = Object.assign(document.createElement("span"), { className: `persona${par.hablando ? " hablando" : ""}` });
  const barras = Object.assign(document.createElement("span"), { className: `barras s${conectado ? par.senal || 2 : 0}` });
  barras.innerHTML = "<i></i><i></i><i></i>";
  barras.title = ["Sin conexión", "Señal mala", "Señal regular", "Señal buena"][conectado ? par.senal || 2 : 0];
  chip.append(barras, par.nombre);
  if (!conectado) chip.append(Object.assign(document.createElement("span"), { className: "nota", textContent: ` · ${ESTADOS[par.pc.connectionState] ?? "conectando…"}` }));
  if (par.hablando) chip.insertAdjacentHTML("beforeend", icono("altavoz"));
  return chip;
}

/** Mi propia señal: sobre todo la subida, que es lo que decide cómo le llega mi pantalla a los demás. */
function yo() {
  const chip = Object.assign(document.createElement("button"), { type: "button", className: "persona yo" });
  const nota = sala.yo?.senal ?? 0;
  const barras = Object.assign(document.createElement("span"), { className: `barras s${nota}` });
  barras.innerHTML = "<i></i><i></i><i></i>";
  chip.append(barras, "Tú");
  chip.title = `Tu señal: ${["midiendo…", "mala", "regular", "buena"][nota]}${sala.yo ? ` · ${describirYo(sala.yo)}` : ""}`;
  chip.setAttribute("aria-label", chip.title);
  chip.onclick = () => ($("opciones").hidden = false);
  return chip;
}

function resumen() {
  const pares = [...sala.pares.values()];
  const servidor = senalLista();
  const todosBien = pares.length > 0 && pares.every((p) => p.pc.connectionState === "connected");
  if (!pares.length) return ponerEstado(servidor ? "Esperando a que alguien entre…" : "Conectando…");
  const partes = [yo(), ...pares.map(persona)];
  if (!servidor) partes.push(Object.assign(document.createElement("span"), { className: "nota", textContent: "reconectando con el servidor…" }));
  ponerEstado(partes, servidor && todosBien);
}
en("cambio", resumen);
en("habla", resumen);

/* ---------- menús ---------- */
$("abrir-opciones").onclick = () => ($("opciones").hidden = !$("opciones").hidden);
document.addEventListener("pointerdown", (e) => {
  if (!e.target.closest("#opciones, #abrir-opciones")) $("opciones").hidden = true;
  if (!e.target.closest("#menu-audio, #mic-menu")) $("menu-audio").hidden = true;
  if (!e.target.closest("#menu-reacciones, #abrir-reacciones")) $("menu-reacciones").hidden = true;
  if (!e.target.closest("#salir")) $("salir").textContent = "Salir de la sala";
});
$("calidad").onchange = () => { sala.calidad = $("calidad").value; ajustarTodos(); };
en("entro", (nombre) => alertar(`${nombre} entró a la sala`));
$("guardar-sesion").onclick = async () => {
  if (!(await guardarSesion($("nombre").value))) avisar("Todavía no hay nada que guardar");
};
$("salir").onclick = async () => {
  // Salir borra el chat: si hay algo sin guardar, pide un segundo clic
  if (haySinGuardar() && $("salir").textContent === "Salir de la sala") return ($("salir").textContent = "Salir sin guardar los apuntes");
  await olvidar();
  despedirse();
  desconectar();
  setTimeout(() => location.reload(), 150);
};
addEventListener("pagehide", despedirse);
document.addEventListener("click", reanudarSonidos);

/* ---------- instalar como app en el celular ---------- */
const instalada = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
let instalador = null;
addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  instalador = e;
  $("instalar").hidden = false;
});
if (!instalada && /iPhone|iPad/.test(navigator.userAgent)) {
  $("instalar-ios").hidden = false; // Safari no tiene botón: se explica cómo hacerlo
}
$("instalar").onclick = async () => {
  await instalador?.prompt();
  $("instalar").hidden = true;
};

/* ---------- datos usados y diagnóstico ---------- */
let frenadas = 0, avisadoSubida = false;
setInterval(async () => {
  if ($("sala").hidden) return;
  const { total, diagnostico } = await medir();
  $("datos").textContent = `${(total / 1e6).toFixed(1)} MB`;
  $("diagnostico").textContent = [sala.yo ? `Tú: ${describirYo(sala.yo)}` : "", diagnostico].filter(Boolean).join("\n");
  emitir("medido");
  resumen();
  vigilarSubida();
}, 5000);

/** Si tu internet frena tu pantalla dos mediciones seguidas, avisa una vez. */
function vigilarSubida() {
  const frenada = sala.pantalla && sala.yo?.limitado && sala.yo.fps != null && sala.yo.fps <= 3;
  frenadas = frenada ? frenadas + 1 : 0;
  if (frenadas === 2 && !avisadoSubida) {
    avisadoSubida = true;
    registrar(`Aviso: subida lenta (${describirYo(sala.yo)})`);
    avisar(`Tu internet sube lento: tu pantalla llega a ${sala.yo.fps} cuadro(s) por segundo. Elige una zona o usa la captura.`, 8000);
  }
  if (!sala.pantalla) avisadoSubida = false;
}

$("copiar-diagnostico").onclick = async () => {
  const texto = informe();
  try {
    await navigator.clipboard.writeText(texto);
    avisar("Diagnóstico copiado: pégalo en tu chat con Claude");
  } catch {
    // Sin portapapeles: se descarga como archivo
    const enlace = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([texto], { type: "text/plain" })), download: "diagnostico-sala.txt" });
    enlace.click();
    URL.revokeObjectURL(enlace.href);
  }
};

// Acceso para las pruebas automáticas, solo al probar en la propia compu
if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) globalThis.__prueba = { sala, simularCaida };
