/** Zoom y desplazamiento con doble toque, pellizco, rueda o botones. Sirve para la sala y para la ventana flotante. */
const ZOOM_MAX = 6;

export function crearZoom(escenario, contenido, { videoVisible, alMoverse, alSenalar, alCursor, ignorar = "button" } = {}) {
  const ventana = escenario.ownerDocument.defaultView;
  let escala = 1, x = 0, y = 0;

  function acomodar(reiniciar) {
    if (reiniciar === true) { escala = 1; x = 0; y = 0; }
    const w = escenario.clientWidth, h = escenario.clientHeight;
    x = Math.min(0, Math.max(w - w * escala, x));
    y = Math.min(0, Math.max(h - h * escala, y));
    contenido.style.transform = `translate(${x}px, ${y}px) scale(${escala})`;
  }

  function zoomEn(nueva, px = escenario.clientWidth / 2, py = escenario.clientHeight / 2) {
    nueva = Math.min(ZOOM_MAX, Math.max(1, nueva));
    x = px - ((px - x) * nueva) / escala;
    y = py - ((py - y) * nueva) / escala;
    escala = nueva;
    acomodar();
  }

  /** Al acercar con doble toque, el video llena el alto disponible. */
  function escalaComoda() {
    const video = videoVisible?.();
    if (!video?.videoWidth) return 2.5;
    const alto = Math.min(escenario.clientHeight, (escenario.clientWidth * video.videoHeight) / video.videoWidth);
    return Math.min(4, Math.max(2, escenario.clientHeight / alto));
  }

  const punto = (e) => { const r = escenario.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  /** Punto de la caja -> fracción del video, o null si cae en las franjas negras. */
  function aVideo(p) {
    const video = videoVisible?.();
    if (!video?.videoWidth) return null;
    const w = escenario.clientWidth, h = escenario.clientHeight;
    const k = Math.min(w / video.videoWidth, h / video.videoHeight);
    const vw = video.videoWidth * k, vh = video.videoHeight * k;
    const v = { x: ((p.x - x) / escala - (w - vw) / 2) / vw, y: ((p.y - y) / escala - (h - vh) / 2) / vh };
    return v.x >= 0 && v.x <= 1 && v.y >= 0 && v.y <= 1 ? v : null;
  }
  function senalar(p) {
    const v = aVideo(p);
    if (v) alSenalar?.(v, p);
  }

  const dedos = new Map();
  let ultimoToque = 0;
  let espera = 0; // mouse: aguarda por si es doble clic; dedo: tiempo de mantener presionado

  escenario.addEventListener("pointerdown", (e) => {
    alMoverse?.();
    if (e.button > 0 || e.target.closest(ignorar)) return;
    escenario.setPointerCapture(e.pointerId);
    const d = { ...punto(e), inicio: punto(e) };
    dedos.set(e.pointerId, d);
    clearTimeout(espera);
    // Con el dedo se señala manteniendo presionado: un toque suelto no manda nada por accidente
    if (e.pointerType !== "mouse" && dedos.size === 1) {
      espera = setTimeout(() => { d.senalado = true; navigator.vibrate?.(20); senalar(d.inicio); }, 450);
    }
  });
  escenario.addEventListener("pointermove", (e) => {
    alMoverse?.();
    const p = punto(e);
    if (e.pointerType === "mouse") alCursor?.(e.target.closest(ignorar) ? null : aVideo(p));
    const d = dedos.get(e.pointerId);
    if (!d) return;
    if (Math.hypot(p.x - d.inicio.x, p.y - d.inicio.y) > 10) { d.movido = true; clearTimeout(espera); }
    if (dedos.size === 1) {
      x += p.x - d.x; y += p.y - d.y;
      acomodar();
    } else if (dedos.size === 2) {
      const otro = [...dedos].find(([id]) => id !== e.pointerId)[1];
      const antes = Math.hypot(d.x - otro.x, d.y - otro.y), ahora = Math.hypot(p.x - otro.x, p.y - otro.y);
      x += (p.x - d.x) / 2; y += (p.y - d.y) / 2;
      if (antes) zoomEn(escala * (ahora / antes), (p.x + otro.x) / 2, (p.y + otro.y) / 2);
    }
    Object.assign(d, p);
  });
  function soltar(e) {
    const d = dedos.get(e.pointerId);
    dedos.delete(e.pointerId);
    clearTimeout(espera);
    if (!d || e.type !== "pointerup" || d.movido || d.senalado) return;
    if (Date.now() - ultimoToque < 350) {
      if (escala > 1) acomodar(true); else zoomEn(escalaComoda(), d.x, d.y);
      ultimoToque = 0;
    } else {
      ultimoToque = Date.now();
      if (e.pointerType === "mouse") espera = setTimeout(senalar, 360, d.inicio);
    }
  }
  escenario.addEventListener("pointerup", soltar);
  escenario.addEventListener("pointercancel", soltar);
  escenario.addEventListener("pointerleave", () => alCursor?.(null));
  escenario.addEventListener("wheel", (e) => {
    if (e.target.closest(ignorar)) return;
    e.preventDefault();
    alMoverse?.();
    const p = punto(e);
    zoomEn(escala * Math.exp(-e.deltaY / 500), p.x, p.y);
  }, { passive: false });
  new ventana.ResizeObserver(() => acomodar()).observe(escenario);

  return {
    acomodar,
    reiniciar: () => acomodar(true),
    acercar: () => zoomEn(escala * 1.4),
    alejar: () => zoomEn(escala / 1.4),
  };
}
