/** Lo que se ve: qué pantalla mostrar, zoom, ventana flotante y pantalla completa. */
import { $, sala, en, esMovil, avisar } from "./estado.js";
import { mandar } from "./pares.js";
import { ponerIcono, icono } from "./iconos.js";
import { crearZoom } from "./zoom.js";
import { registrar } from "./registro.js";
import { senalar, moverCursor } from "./senalar.js";
import { REACCIONES, reaccionar } from "./reacciones.js";
import { enApp, compactar } from "./escritorio.js";

const escenario = $("escenario");
let elegida = null;       // id de la pantalla que estoy mirando
let ayudaMostrada = false;
let despierta = null;     // bloqueo para que el celular no se apague
let flotante = null;      // ventana flotante con zoom (Chrome en compu)

const videoVisible = () => sala.pares.get(elegida)?.vista ?? null;
const mirada = () => sala.pares.get(elegida); // de quién es la pantalla que miro
const zoom = crearZoom(escenario, $("pantallas"), {
  videoVisible,
  alMoverse: mostrarControles,
  alSenalar: (v, p) => senalar(mirada(), v, escenario, p),
  alCursor: (v) => moverCursor(mirada(), v),
  ignorar: "button, #mi-pantalla",
});

/* ---------- qué pantalla se ve ---------- */
export function pintarPantallas() {
  const ver = $("recibir").checked;
  const activas = [...sala.pares.values()].filter((p) => p.vista && p.activa);
  if (!activas.some((p) => p.id === elegida)) {
    elegida = activas[0]?.id ?? null;
    zoom.reiniciar();
  }
  for (const p of sala.pares.values()) if (p.vista) p.vista.hidden = !(ver && p.activa && p.id === elegida);

  pintarPestanas(ver ? activas : []);
  pedirVideo(ver);

  const visible = ver && elegida ? videoVisible() : null;
  if (visible && $("vacio").hidden === false && !ayudaMostrada && esMovil) {
    ayudaMostrada = true;
    avisar("Dos toques acercan. Mantén presionado para señalar", 6000);
  }
  $("vacio").hidden = !!visible || !!sala.pantalla; // si comparto, ahí va el panel «Así te ven»
  $("en-pausa").hidden = !visible || !mirada().pausada;
  $("zoom").hidden = !visible;
  if (!visible) $("sala").classList.remove("limpia");
  else mostrarControles();
  seguirEnFlotante(visible);
  mantenerDespierta(!!visible);

  $("vacio-titulo").textContent = !ver ? "No estás viendo pantallas" : "Nadie está compartiendo";
  $("vacio-ayuda").textContent = !ver ? "Actívalo en Opciones."
    : esMovil ? "Cuando alguien comparta, toca dos veces para acercar." : "Pulsa el botón de compartir y elige la ventana de tu editor.";
}

function pintarPestanas(activas) {
  const nav = $("pestanas");
  nav.hidden = activas.length < 2;
  const firma = activas.map((p) => p.id + p.nombre).join() + elegida;
  if (nav.dataset.firma === firma) return;
  nav.dataset.firma = firma;
  nav.replaceChildren(...activas.map((p) => {
    const boton = Object.assign(document.createElement("button"), { type: "button", textContent: `Pantalla de ${p.nombre}` });
    boton.setAttribute("aria-pressed", p.id === elegida);
    boton.onclick = () => { elegida = p.id; zoom.reiniciar(); pintarPantallas(); };
    return boton;
  }));
}

/** Solo recibo la pantalla que miro, y nada si la sala no se ve: no gasta datos ni la subida de quien comparte. */
let ausente = false, relojAusente = 0;
function pedirVideo(ver) {
  const mirando = !ausente || !!flotante || !!document.pictureInPictureElement;
  for (const p of sala.pares.values()) {
    const si = ver && mirando && (!elegida || p.id === elegida);
    if (p.pedido !== si && mandar(p, { tipo: "recibir", si })) p.pedido = si;
  }
}

async function mantenerDespierta(si) {
  if (!navigator.wakeLock || document.hidden) return;
  if (si && (!despierta || despierta.released)) despierta = await navigator.wakeLock.request("screen").catch(() => null);
  else if (!si && despierta) { despierta.release(); despierta = null; }
}

$("recibir").onchange = pintarPantallas;
en("cambio", pintarPantallas);
document.addEventListener("visibilitychange", () => {
  clearTimeout(relojAusente);
  const aplicar = () => {
    if (ausente === document.hidden) return;
    ausente = document.hidden;
    if (!$("sala").hidden) pintarPantallas();
  };
  // En compu espera un poco, por si solo cambias de ventana un momento; el celular se duerme enseguida
  if (document.hidden && !esMovil) relojAusente = setTimeout(aplicar, 5000);
  else aplicar();
  if (!document.hidden && !$("sala").hidden) pintarPantallas();
});

/* ---------- controles de zoom ---------- */
$("mas").onclick = zoom.acercar;
$("menos").onclick = zoom.alejar;
$("ajustar").onclick = zoom.reiniciar;

/* ---------- ventana flotante: ver la pantalla encima de tu editor, con zoom ---------- */
const conZoom = "documentPictureInPicture" in window;
$("flotante").hidden = esMovil || !(enApp || conZoom || document.pictureInPictureEnabled);
$("flotante").onclick = async () => {
  if (enApp) return ventanaPequena(!pequena);
  if (flotante) return flotante.close();
  if (document.pictureInPictureElement) return document.exitPictureInPicture().catch(() => {});
  const video = videoVisible();
  if (!video) return;
  try {
    if (conZoom) await abrirFlotanteConZoom(video);
    else await video.requestPictureInPicture();
    registrar(`Ventana flotante abierta${conZoom ? " (con zoom)" : ""}`);
  } catch (e) {
    registrar(`No se abrió la ventana flotante: ${e.message}`);
    avisar("No se pudo abrir la ventana flotante");
  }
};

/** En la app la propia ventana se hace pequeña y se queda encima; todo sigue funcionando igual. */
let pequena = false;
function ventanaPequena(si) {
  if (pequena === si) return;
  pequena = si;
  $("sala").classList.toggle("limpia", si);
  marcarFlotante(si);
  compactar(si);
}

async function abrirFlotanteConZoom(origen) {
  flotante = await documentPictureInPicture.requestWindow({ width: 720, height: 420 });
  const doc = flotante.document;
  doc.title = "Sala de estudio";
  const estilo = doc.createElement("style");
  estilo.textContent = `
    html, body { margin: 0; height: 100%; background: #000; overflow: hidden; font: 13px system-ui, sans-serif; color: #e8eaed; }
    #e { position: absolute; inset: 0; overflow: hidden; touch-action: none; user-select: none; cursor: grab; }
    #c { position: absolute; inset: 0; transform-origin: 0 0; }
    video { width: 100%; height: 100%; object-fit: contain; }
    .z { position: absolute; right: 8px; bottom: 8px; display: flex; gap: 6px; transition: opacity .25s; }
    #e.quieto .z { opacity: 0; }
    button { width: 34px; height: 34px; display: grid; place-items: center; padding: 0; border: 0; border-radius: 9px; background: #171b21e0; color: inherit; cursor: pointer; }
    button:hover { background: #2c3440; }
    svg { width: 18px; height: 18px; }
    .r { right: auto; left: 8px; }`;
  doc.head.append(estilo);
  doc.body.innerHTML = `<div id="e"><div id="c"><video autoplay muted playsinline></video></div>
    <div class="z"><button data-a="alejar" title="Alejar">${icono("menos")}</button><button data-a="reiniciar" title="Ajustar">${icono("ajustar")}</button><button data-a="acercar" title="Acercar">${icono("mas")}</button></div>
    <div class="z r">${Object.entries(REACCIONES).map(([cual, r]) => `<button data-r="${cual}" title="${r.texto}">${icono(r.icono)}</button>`).join("")}</div></div>`;
  const video = doc.querySelector("video");
  video.srcObject = origen.srcObject;
  const caja = doc.getElementById("e");
  let reloj = 0;
  const mostrar = () => { caja.classList.remove("quieto"); clearTimeout(reloj); reloj = setTimeout(() => caja.classList.add("quieto"), 2500); };
  const zoomFlotante = crearZoom(caja, doc.getElementById("c"), {
    videoVisible: () => video,
    alMoverse: mostrar,
    alSenalar: (v, p) => senalar(mirada(), v, caja, p),
    alCursor: (v) => moverCursor(mirada(), v),
  });
  for (const b of doc.querySelectorAll("[data-r]")) b.onclick = () => reaccionar(b.dataset.r);
  for (const b of doc.querySelectorAll("[data-a]")) b.onclick = () => zoomFlotante[b.dataset.a]();
  mostrar();
  marcarFlotante(true);
  flotante.addEventListener("pagehide", () => { flotante = null; marcarFlotante(false); pintarPantallas(); });
}

function seguirEnFlotante(visible) {
  if (flotante) {
    if (!visible) return flotante.close();
    const video = flotante.document.querySelector("video");
    if (video.srcObject !== visible.srcObject) video.srcObject = visible.srcObject;
    return;
  }
  const actual = document.pictureInPictureElement;
  if (!actual || actual === visible) return;
  if (visible) visible.requestPictureInPicture().catch(() => {});
  else document.exitPictureInPicture().catch(() => {});
}

function marcarFlotante(abierta) {
  $("flotante").title = abierta ? "Cerrar ventana flotante" : "Ventana flotante: ver encima de tu editor";
  $("flotante").classList.toggle("activo", abierta);
}
document.addEventListener("enterpictureinpicture", () => marcarFlotante(true), true);
document.addEventListener("leavepictureinpicture", () => marcarFlotante(false), true);

/* ---------- pantalla completa ---------- */
function pantallaCompleta(si) {
  $("sala").classList.toggle("limpia", si);
  // El iPhone no permite pantalla completa en páginas: ahí solo se ocultan las barras
  if (si) document.documentElement.requestFullscreen?.().catch(() => {});
}
$("completa").onclick = () => pantallaCompleta(!$("sala").classList.contains("limpia"));
// El botón siempre refleja el estado real, aunque otra acción (como abrir el chat) lo cambie
new MutationObserver(() => {
  const limpia = $("sala").classList.contains("limpia");
  ponerIcono($("completa"), limpia ? "minimizar" : "maximizar");
  $("completa").title = limpia ? "Salir de pantalla completa" : "Pantalla completa";
  $("completa").setAttribute("aria-label", $("completa").title);
  if (!limpia && document.fullscreenElement) document.exitFullscreen().catch(() => {});
  if (!limpia) ventanaPequena(false);
}).observe($("sala"), { attributes: true, attributeFilter: ["class"] });
document.addEventListener("fullscreenchange", () => {
  if (!document.fullscreenElement && $("sala").classList.contains("limpia")) pantallaCompleta(false);
});
document.addEventListener("keydown", (e) => e.key === "Escape" && $("sala").classList.contains("limpia") && pantallaCompleta(false));

/* ---------- los botones sobre el video se esconden solos para no tapar código ---------- */
let relojControles = 0;
function mostrarControles() {
  escenario.classList.remove("quieto");
  clearTimeout(relojControles);
  relojControles = setTimeout(() => escenario.classList.add("quieto"), 3500);
}
document.addEventListener("focusin", (e) => e.target.closest("#zoom, #pestanas") && mostrarControles());
