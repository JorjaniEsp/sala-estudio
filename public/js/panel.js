/**
 * «Así te ven»: mi pantalla en vivo con la zona elegida, el cursor de quien mira y lo último que me dijeron.
 * Se puede sacar a una ventana flotante para tenerlo encima del editor.
 */
import { $, sala, en, avisar } from "./estado.js";
import { pausar, elegirZona, admiteZona } from "./medios.js";
import { marcarPanelFlotando } from "./avisos.js";
import { ponerIcono } from "./iconos.js";
import { enApp } from "./escritorio.js";

// Referencias fijas: al mudarse a la ventana flotante, estos elementos dejan de estar en la página
const panel = $("mi-pantalla"), hogar = panel.parentElement;
const [marco, previa, marcaZona, titulo, detalle, botonPausa, botonZona, botonFlotar, ultima] =
  ["marco", "previa", "marca-zona", "panel-titulo", "panel-detalle", "pausar", "zona", "flotar-panel", "panel-alerta"].map($);
const cursores = new Map(); // id -> { punto, reloj }
let ventana = null, eligiendo = false, relojAlerta = 0;

/* ---------- pintar ---------- */
function pintar() {
  panel.hidden = !sala.pantalla;
  if (!sala.pantalla) { ventana?.close(); terminarEleccion(); borrarCursores(); return; }
  panel.classList.toggle("mini", !ventana && !$("zoom").hidden); // si miro a otra persona, me hago chico
  panel.classList.toggle("pausada", sala.pausada);
  ponerIcono(botonPausa, sala.pausada ? "seguir" : "pausa");
  rotular(botonPausa, sala.pausada ? "Reanudar" : "Pausar");
  rotular(botonZona, eligiendo ? "Cancelar" : sala.zona ? "Quitar zona" : "Elegir zona");
  botonZona.hidden = !admiteZona;
  titulo.textContent = eligiendo ? "Arrastra sobre la imagen" : sala.pausada ? "En pausa: ven la última imagen" : "Así te ven";
  detalle.textContent = quienesVen();
  pintarZona(sala.zona);
}
const rotular = (boton, texto) => {
  boton.querySelector("span").textContent = texto;
  boton.title = texto;
  boton.setAttribute("aria-label", texto);
};

function quienesVen() {
  if (!sala.pares.size) return "Todavía no hay nadie conectado";
  const viendo = [...sala.pares.values()].filter((p) => p.quiereVideo);
  if (!viendo.length) return "Nadie está mirando ahora";
  if (sala.pausada) return "";
  return viendo.map((p) => (p.recibe?.ancho ? `${p.nombre}: ${p.recibe.ancho}×${p.recibe.alto} a ${p.recibe.fps} fps` : `${p.nombre}: midiendo…`)).join(" · ");
}

/* ---------- posiciones dentro de la imagen (que puede tener franjas a los lados) ---------- */
function imagen() {
  const w = marco.clientWidth, h = marco.clientHeight;
  const k = Math.min(w / (previa.videoWidth || w), h / (previa.videoHeight || h));
  const ancho = (previa.videoWidth || w) * k, alto = (previa.videoHeight || h) * k;
  return { x: (w - ancho) / 2, y: (h - alto) / 2, ancho, alto };
}
function pintarZona(z) {
  marcaZona.hidden = !z;
  if (!z) return;
  const i = imagen();
  Object.assign(marcaZona.style, {
    left: `${i.x + z.x * i.ancho}px`, top: `${i.y + z.y * i.alto}px`, width: `${z.ancho * i.ancho}px`, height: `${z.alto * i.alto}px`,
  });
}
new ResizeObserver(() => pintarZona(sala.zona)).observe(marco);
previa.addEventListener("resize", () => pintarZona(sala.zona));

/* ---------- elegir zona arrastrando ---------- */
function terminarEleccion() {
  eligiendo = false;
  marco.classList.remove("eligiendo");
}
botonZona.onclick = () => {
  if (eligiendo) terminarEleccion();
  else if (sala.zona) return elegirZona(null);
  else { eligiendo = true; marco.classList.add("eligiendo"); }
  pintar();
};
marco.addEventListener("pointerdown", (e) => {
  if (!eligiendo) return;
  e.preventDefault();
  marco.setPointerCapture(e.pointerId);
  const punto = (ev) => {
    const r = marco.getBoundingClientRect(), i = imagen();
    const f = (n) => Math.min(1, Math.max(0, n));
    return { x: f((ev.clientX - r.left - i.x) / i.ancho), y: f((ev.clientY - r.top - i.y) / i.alto) };
  };
  const a = punto(e);
  let zona = null;
  const mover = (ev) => {
    const b = punto(ev);
    zona = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), ancho: Math.abs(a.x - b.x), alto: Math.abs(a.y - b.y) };
    pintarZona(zona);
  };
  const soltar = (ev) => {
    marco.removeEventListener("pointermove", mover);
    marco.removeEventListener("pointerup", soltar);
    marco.removeEventListener("pointercancel", soltar);
    terminarEleccion();
    // Un clic sin arrastrar no elige nada
    if (ev.type === "pointerup" && zona && zona.ancho > 0.03 && zona.alto > 0.03) elegirZona(zona);
    else pintar();
  };
  marco.addEventListener("pointermove", mover);
  marco.addEventListener("pointerup", soltar);
  marco.addEventListener("pointercancel", soltar);
});

/* ---------- cursor de quien mira, señales y alertas ---------- */
function ubicar(elemento, { x, y }) {
  const i = imagen();
  elemento.style.left = `${i.x + x * i.ancho}px`;
  elemento.style.top = `${i.y + y * i.alto}px`;
}
function quitarCursor(id) {
  const c = cursores.get(id);
  if (!c) return;
  clearTimeout(c.reloj);
  c.punto.remove();
  cursores.delete(id);
}
const borrarCursores = () => [...cursores.keys()].forEach(quitarCursor);

en("cursor", (par, lugar) => {
  if (!lugar) return quitarCursor(par.id);
  let c = cursores.get(par.id);
  if (!c) {
    c = { punto: Object.assign(document.createElement("div"), { className: "cursor", textContent: par.nombre }) };
    marco.append(c.punto);
    cursores.set(par.id, c);
  }
  ubicar(c.punto, lugar);
  clearTimeout(c.reloj);
  c.reloj = setTimeout(quitarCursor, 5000, par.id);
});
en("par-cerrado", (par) => quitarCursor(par.id));

en("senalado", (par, lugar) => {
  const pulso = Object.assign(document.createElement("div"), { className: "pulso" });
  marco.append(pulso);
  ubicar(pulso, lugar);
  setTimeout(() => pulso.remove(), 4000);
});

en("alerta", ({ titulo, cuerpo, imagen: recorte }) => {
  if (!ventana) return; // en la sala ya se ve la tarjeta
  ultima.replaceChildren(Object.assign(document.createElement("strong"), { textContent: titulo }));
  if (cuerpo) ultima.append(Object.assign(document.createElement("span"), { textContent: cuerpo }));
  if (recorte) ultima.append(Object.assign(document.createElement("img"), { src: recorte, alt: "" }));
  ultima.hidden = false;
  clearTimeout(relojAlerta);
  relojAlerta = setTimeout(() => (ultima.hidden = true), 8000);
});

/* ---------- ventana flotante ---------- */
botonFlotar.hidden = enApp || !("documentPictureInPicture" in window); // la app ya marca sobre la pantalla real
botonFlotar.onclick = async () => {
  if (ventana) return ventana.close();
  try {
    ventana = await documentPictureInPicture.requestWindow({ width: 400, height: 320 });
  } catch {
    return avisar("No se pudo abrir el panel flotante");
  }
  const doc = ventana.document;
  doc.title = "Así te ven";
  doc.head.append(Object.assign(doc.createElement("link"), { rel: "stylesheet", href: new URL("estilo.css", location.href).href }));
  doc.body.className = "panel-flotante";
  doc.body.append(panel);
  previa.play().catch(() => {});
  marcarPanelFlotando(true);
  rotular(botonFlotar, "Volver a la sala");
  ventana.addEventListener("pagehide", () => {
    ventana = null;
    hogar.append(panel);
    ultima.hidden = true;
    marcarPanelFlotando(false);
    rotular(botonFlotar, "Encima del editor");
    if (sala.pantalla) previa.play().catch(() => {});
    pintar();
  });
  pintar();
};

botonPausa.onclick = () => pausar(!sala.pausada);
en("cambio", pintar);
en("medido", pintar);
