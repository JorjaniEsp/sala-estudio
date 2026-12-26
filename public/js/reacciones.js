/** Reacciones rápidas y texto corto: le llegan a la otra persona aunque esté en su editor. */
import { $, en, avisar } from "./estado.js";
import { mandarATodos } from "./pares.js";
import { alertar } from "./avisos.js";
import { enviarTexto, hayAlguien } from "./chat.js";
import { icono } from "./iconos.js";

export const REACCIONES = {
  entendido: { texto: "Entendido", icono: "listo" },
  pregunta: { texto: "Tengo una pregunta", icono: "mano" },
  lento: { texto: "Más lento, porfa", icono: "reloj" },
  repite: { texto: "¿Lo repites?", icono: "repetir" },
};
const ENTRE_REACCIONES_MS = 500;

export function reaccionar(cual) {
  if (!hayAlguien()) return avisar("Todavía no hay nadie conectado");
  mandarATodos({ tipo: "reaccion", cual });
  avisar(`Enviaste: ${REACCIONES[cual].texto}`, 1500);
}

for (const [cual, r] of Object.entries(REACCIONES)) {
  const boton = document.createElement("button");
  boton.type = "button";
  boton.dataset.reaccion = cual;
  boton.innerHTML = icono(r.icono);
  boton.append(r.texto);
  boton.onclick = () => { reaccionar(cual); $("menu-reacciones").hidden = true; };
  $("lista-reacciones").append(boton);
}

$("abrir-reacciones").onclick = () => {
  const abrir = $("menu-reacciones").hidden;
  $("menu-reacciones").hidden = !abrir;
  if (abrir && matchMedia("(pointer: fine)").matches) $("texto-rapido").focus();
};
$("rapido").onsubmit = (e) => {
  e.preventDefault();
  const texto = $("texto-rapido").value.trim();
  if (!texto || !enviarTexto(texto, { aviso: true })) return;
  $("texto-rapido").value = "";
  $("menu-reacciones").hidden = true;
};

en("mensaje", (par, m) => {
  if (m.tipo !== "reaccion" || !Object.hasOwn(REACCIONES, m.cual)) return;
  if (Date.now() - (par.ultimaReaccion ?? 0) < ENTRE_REACCIONES_MS) return;
  par.ultimaReaccion = Date.now();
  alertar(par.nombre, { cuerpo: REACCIONES[m.cual].texto });
});
