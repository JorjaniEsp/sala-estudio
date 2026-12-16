/** Punto de entrada: formulario, conexión con la sala y estado general. */
import { $, sala, esMovil, guardado, en, ponerEstado } from "./estado.js";
import { alRecibir, conectar, desconectar, senalLista, simularCaida } from "./senal.js";
import { alEntrar, alEntrarOtro, alSalir, recibirSenal, cerrarTodos, despedirse, reanudarSonidos, ajustarTodos, medir } from "./pares.js";
import { pedirMicrofono, prepararBotones } from "./medios.js";
import { abrirChat } from "./chat.js";
import { pintarPantallas } from "./vista.js";

const MOTIVOS = {
  4001: "Clave incorrecta.",
  4002: "La sala está llena (4 aparatos).",
  4003: "Entraste desde otra pestaña.",
  4004: "Demasiados intentos fallidos. Espera 15 minutos.",
};
const ESTADOS = { connected: "conectado", disconnected: "señal inestable", failed: "reconectando…" };

/* ---------- entrada ---------- */
$("nombre").value = guardado.leer("nombre") ?? "";
$("clave").value = decodeURIComponent(location.hash.slice(1)); // la parte # no viaja al servidor
$("visor").checked = esMovil;

$("entrada").onsubmit = async (e) => {
  e.preventDefault();
  $("error").textContent = "";
  guardado.escribir("nombre", $("nombre").value);
  sala.visor = $("visor").checked;
  if (!sala.visor && !sala.mic && !(await pedirMicrofono())) {
    $("error").textContent = "No se pudo usar el micrófono. Da el permiso o marca «solo pantalla».";
    return;
  }
  prepararBotones();
  $("entrada").hidden = true;
  $("sala").hidden = false;
  ponerEstado("Conectando…");
  conectar({ clave: $("clave").value, nombre: $("nombre").value });
  abrirChat(!esMovil && innerWidth > 1100);
  pintarPantallas();
};

/* ---------- mensajes del servidor ---------- */
alRecibir({
  bienvenida: (m) => alEntrar(m.ice, m.presentes),
  senal: recibirSenal,
  entro: alEntrarOtro,
  salio: (m) => alSalir(m.id),
  caida: resumen,
  rechazo: (codigo) => {
    cerrarTodos();
    $("sala").hidden = true;
    $("entrada").hidden = false;
    $("error").textContent = MOTIVOS[codigo] ?? "No se pudo entrar.";
  },
});

/* ---------- estado arriba a la izquierda ---------- */
function resumen() {
  const pares = [...sala.pares.values()];
  const servidor = senalLista();
  const todosBien = pares.length > 0 && pares.every((p) => p.pc.connectionState === "connected");
  let texto = pares.map((p) => `${p.nombre}: ${ESTADOS[p.pc.connectionState] ?? "conectando…"}`).join(" · ");
  if (!pares.length) texto = servidor ? "Esperando a que alguien entre…" : "Conectando…";
  else if (!servidor) texto += " · reconectando con el servidor…";
  ponerEstado(texto, servidor && todosBien);
}
en("cambio", resumen);

/* ---------- opciones ---------- */
$("abrir-opciones").onclick = () => ($("opciones").hidden = !$("opciones").hidden);
document.addEventListener("pointerdown", (e) => {
  if (!e.target.closest("#opciones, #abrir-opciones")) $("opciones").hidden = true;
});
$("calidad").onchange = () => { sala.calidad = $("calidad").value; ajustarTodos(); };
$("salir").onclick = () => {
  despedirse();
  desconectar();
  setTimeout(() => location.reload(), 150);
};
addEventListener("pagehide", despedirse);
document.addEventListener("click", reanudarSonidos);

/* ---------- datos usados y diagnóstico ---------- */
setInterval(async () => {
  if ($("sala").hidden) return;
  const { total, diagnostico } = await medir();
  $("datos").textContent = `${(total / 1e6).toFixed(1)} MB`;
  $("diagnostico").textContent = diagnostico;
  resumen();
}, 5000);

// Acceso para las pruebas automáticas, solo al probar en la propia compu
if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) globalThis.__prueba = { sala, simularCaida };
