/**
 * Prueba completa de la sala con varios aparatos simulados en Chrome.
 * Uso: npm run prueba            (CAPTURAS=1 guarda imágenes en pruebas/capturas)
 */
import { spawn, execSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, devices } from "playwright";

const PUERTO = 8790;
const URL_SALA = `http://127.0.0.1:${PUERTO}/`;
const CLAVE = "prueba";
const esWindows = process.platform === "win32";
const capturas = process.env.CAPTURAS ? join(import.meta.dirname, "capturas") : null;

let fallas = 0;
const errores = [];
const revisa = (nombre, ok, detalle = "") => {
  console.log(`${ok ? "✓" : "✗"} ${nombre}${detalle ? ` — ${detalle}` : ""}`);
  if (!ok) fallas++;
};
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
async function hasta(condicion, ms = 10000) {
  const fin = Date.now() + ms;
  while (Date.now() < fin) {
    try { if (await condicion()) return true; } catch {}
    await espera(250);
  }
  return false;
}

/* ---------- servidor local con datos limpios ---------- */
const datosTemporales = mkdtempSync(join(tmpdir(), "sala-"));
const servidor = spawn("npx", ["wrangler", "dev", "--port", String(PUERTO), "--ip", "127.0.0.1", "--var", `ROOM_KEY:${CLAVE}`, "--persist-to", datosTemporales],
  { shell: esWindows, detached: !esWindows, stdio: ["ignore", "pipe", "pipe"] });
const apagarServidor = () => {
  try {
    if (esWindows) execSync(`taskkill /pid ${servidor.pid} /T /F`, { stdio: "ignore" });
    else process.kill(-servidor.pid); // todo el grupo: npx y wrangler
  } catch {}
};
let registro = "";
servidor.stdout.on("data", (d) => (registro += d));
servidor.stderr.on("data", (d) => (registro += d));
if (!(await hasta(() => registro.includes("Ready on") || registro.includes("already in use"), 60000)) || !registro.includes("Ready on")) {
  console.error(registro.includes("already in use")
    ? `El puerto ${PUERTO} está ocupado: cierra otra prueba o servidor que siga abierto.`
    : "No arrancó el servidor:\n" + registro);
  apagarServidor();
  process.exit(1);
}

/* ---------- una "voz" artificial: tono con armónicos que sube y baja como al hablar ---------- */
function vozFalsa(ruta, segundos = 10, muestreo = 48000) {
  const n = segundos * muestreo;
  const wav = Buffer.alloc(44 + n * 2);
  wav.write("RIFF", 0); wav.writeUInt32LE(36 + n * 2, 4); wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(muestreo, 24); wav.writeUInt32LE(muestreo * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write("data", 36); wav.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const t = i / muestreo;
    const silabas = Math.max(0, Math.sin(2 * Math.PI * 3 * t)); // unas 6 sílabas por segundo
    let v = 0;
    for (let h = 1; h <= 8; h++) v += Math.sin(2 * Math.PI * 140 * h * t) / h;
    wav.writeInt16LE(Math.round(v * silabas * 9000), 44 + i * 2);
  }
  writeFileSync(ruta, wav);
}
const voz = join(datosTemporales, "voz.wav");
vozFalsa(voz);

/* ---------- navegador con micrófono y pantalla falsos ---------- */
const navegador = await chromium.launch({
  channel: process.env.CHROME_RUTA ? undefined : "chrome",
  executablePath: process.env.CHROME_RUTA,
  args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${voz}`, "--no-sandbox"],
});

function pantallaFalsa() {
  navigator.mediaDevices.getDisplayMedia = async () => {
    const lienzo = Object.assign(document.createElement("canvas"), { width: 1280, height: 720 });
    const g = lienzo.getContext("2d");
    let n = 0;
    setInterval(() => {
      g.fillStyle = "#fff"; g.fillRect(0, 0, 1280, 720);
      g.fillStyle = "#f00"; g.fillRect(1100, 600, 180, 120); // marca en la esquina, para comprobar recortes
      g.fillStyle = "#000"; g.font = "28px monospace";
      for (let i = 0; i < 12; i++) g.fillText(`${i + 1}  public int sumar(int a, int b) { return a + b; } // ${n}`, 30, 60 + i * 50);
      n++;
    }, 100);
    return lienzo.captureStream(10);
  };
  // Anota las notificaciones en vez de mostrarlas
  window.__notificaciones = [];
  window.Notification = class {
    static permission = "granted";
    static requestPermission = async () => "granted";
    constructor(titulo, opciones) { window.__notificaciones.push({ titulo, ...opciones }); }
    close() {}
  };
}

/** Imita la app de escritorio: anota lo que la página le pide. */
function appFalsa() {
  window.__SALA_APP__ = { version: "1.0.0" };
  window.__pedidos = [];
  window.__puedeMarcar = true;
  window.__TAURI_INTERNALS__ = {
    invoke: async (funcion, datos) => {
      window.__pedidos.push({ funcion, ...datos });
      if (funcion === "info") return { version: "1.0.0", atajos: { silenciar: "Ctrl+Shift+M", pausar: "Ctrl+Alt+P", sala: "" } };
      if (funcion === "clic") return window.__puedeMarcar;
      return funcion === "estado" ? [] : null;
    },
  };
}

async function entrar(nombre, { movil = false, clave = CLAVE, esperarSala = true, app = false } = {}) {
  const { defaultBrowserType, ...telefono } = devices["Pixel 7"];
  const contexto = await navegador.newContext({ permissions: ["microphone", "clipboard-read", "clipboard-write"], ...(movil ? telefono : { viewport: { width: 1280, height: 720 } }) });
  await contexto.addInitScript(pantallaFalsa);
  if (app) await contexto.addInitScript(appFalsa);
  const pagina = await contexto.newPage();
  pagina.on("pageerror", (e) => errores.push(`${nombre}: ${e.message}`));
  pagina.on("console", (m) => m.type() === "error" && errores.push(`${nombre}: ${m.text()}`));
  await pagina.goto(`${URL_SALA}#${clave}`);
  await pagina.fill("#nombre", nombre);
  await pagina.click("#entrada button");
  if (esperarSala) await pagina.waitForSelector("#sala:not([hidden])");
  pagina.nombre = nombre;
  pagina.id = await pagina.evaluate(() => sessionStorage.getItem("id"));
  return pagina;
}

const conectados = (p) => p.evaluate(() => [...__prueba.sala.pares.values()].filter((x) => x.pc.connectionState === "connected").length);
const cuadros = (p, deId) => p.evaluate((id) => {
  const v = __prueba.sala.pares.get(id)?.vista;
  return v && !v.hidden && v.videoWidth ? v.getVideoPlaybackQuality().totalVideoFrames : 0;
}, deId);
const avanzaVideo = async (p, deId) => {
  const a = await cuadros(p, deId);
  await espera(1500);
  const b = await cuadros(p, deId);
  return b > a && a > 0;
};
const codecEnviado = (p, tipo) => p.evaluate(async (tipo) => {
  for (const par of __prueba.sala.pares.values()) {
    const stats = await par.pc.getStats();
    for (const r of stats.values()) if (r.type === "outbound-rtp" && r.kind === tipo && r.codecId) return stats.get(r.codecId)?.mimeType;
  }
}, tipo);
const guardar = async (p, nombre) => capturas && p.screenshot({ path: join(capturas, `${nombre}.png`) });
if (capturas) mkdirSync(capturas, { recursive: true });

/* ---------- distinguir código de mensajes normales ---------- */
const { esCodigo } = await import("../public/js/sintaxis.js");
const normales = ["listo, ya entendí", "¿usamos un for (o while)?", "mañana a las 3; ¿te sirve?", "mira esto:\n- uno\n- dos", "select no me sirve", "import java no me funciona",
  "class es una palabra reservada", "git es difícil", "python es más lento", "java es mejor que python", "lista.add(x) agrega al final", "String es una clase", "en la línea 12 -> ahí está el error"];
const codigos = ["int x = 1;", "SELECT * FROM t", "const f = (a) => a + 1", "def f(x):\n    return x", "npm install", "git push origin main", "docker compose up -d", "java Main.java",
  "import java.util.List;", "<div>hola</div>", "@Override\npublic String toString() {", "```\nhola\n```"];
const mal = [...normales.filter(esCodigo), ...codigos.filter((t) => !esCodigo(t))];
revisa("Distingue mensajes normales de código", !mal.length, mal.join(" | "));

try {
  /* 1. Entrar */
  const A = await entrar("Jor");
  const B = await entrar("Compa");
  const C = await entrar("Cel", { movil: true });
  revisa("Tres aparatos conectados entre sí", await hasta(async () => (await conectados(A)) === 2 && (await conectados(C)) === 2));
  revisa("El celular entra como solo pantalla y no recibe audio",
    await C.evaluate(() => [...__prueba.sala.pares.values()].every((p) => p.audio?.currentDirection === "inactive")));

  /* 2. Compartir */
  await A.click("#compartir");
  revisa("La pantalla de Jor llega a Compa y al celular", await hasta(async () => (await avanzaVideo(B, A.id)) && (await avanzaVideo(C, A.id))));
  revisa("La pantalla se envía en VP9", (await codecEnviado(A, "video")) === "video/VP9", await codecEnviado(A, "video"));
  // Chrome informa el códec interno (Opus); la redundancia se ve en lo negociado
  const audio = await A.evaluate((id) => {
    const sdp = __prueba.sala.pares.get(id).pc.currentRemoteDescription.sdp;
    const primero = sdp.match(/m=audio \S+ \S+ (\d+)/)[1];
    return sdp.match(new RegExp(`a=rtpmap:${primero} ([^/]+)`))[1];
  }, B.id);
  revisa("El audio va con redundancia (RED)", audio === "red", audio);
  await guardar(A, "laptop");
  await guardar(C, "celular-vertical");

  /* 3. Dos pantallas: el celular elige y solo recibe una */
  await B.click("#compartir");
  revisa("El celular muestra pestañas para elegir pantalla", await hasta(() => C.isVisible("#pestanas button >> nth=1")));
  revisa("Compa no le envía su pantalla al celular mientras no la mira",
    await hasta(() => B.evaluate((id) => __prueba.sala.pares.get(id)?.quiereVideo === false, C.id)));
  await C.click("#pestanas button:has-text('Compa')");
  revisa("Al elegirla, la pantalla de Compa llega al celular", await hasta(() => avanzaVideo(C, B.id)));

  /* Mi propia señal */
  revisa("Arriba aparece tu propia señal (Tú)", await hasta(() => A.evaluate(() => document.querySelector("#estado .persona.yo")?.textContent === "Tú"), 8000));
  revisa("Opciones muestra tu subida", await hasta(() => A.evaluate(() => document.getElementById("diagnostico").textContent.startsWith("Tú:")), 8000));

  /* 4. Audio */
  const oyo = await B.evaluate((id) => new Promise((listo) => {
    const fin = Date.now() + 12000;
    const mirar = setInterval(() => {
      const habla = __prueba.sala.pares.get(id)?.hablando === true;
      if (habla || Date.now() > fin) { clearInterval(mirar); listo(habla); }
    }, 50);
  }), A.id);
  revisa("Compa ve que Jor está hablando", oyo);
  revisa("Se muestra la señal de cada persona", await hasta(() => A.evaluate(() => !!document.querySelector("#estado .barras.s3, #estado .barras.s2")), 8000));
  await A.keyboard.press("Control+d");
  revisa("Ctrl+D silencia y el botón se pone rojo", await A.evaluate(() => !__prueba.sala.mic.enabled && document.getElementById("mic").classList.contains("apagado")));
  await A.keyboard.press("Control+d");
  await A.click("#mic-menu");
  revisa("El menú de audio muestra los micrófonos", await hasta(() => A.evaluate(() => document.querySelectorAll("#lista-mic option").length > 0)));
  revisa("Dice por cuál micrófono te escuchan", (await A.textContent("#mic-actual")).startsWith("Te escuchan por"));
  revisa("La lista marca el micrófono que de verdad se usa", await A.evaluate(() => {
    const id = __prueba.sala.mic.getSettings().deviceId;
    const elegido = document.getElementById("lista-mic").value;
    return elegido === id || (elegido === "" && ![...document.querySelectorAll("#lista-mic option")].some((o) => o.value === id));
  }));
  await A.selectOption("#lista-mic", { index: 1 });
  revisa("Cambiar de micrófono funciona sin cortar la llamada", await hasta(() => A.evaluate(() => __prueba.sala.mic.readyState === "live"
    && [...__prueba.sala.pares.values()].every((p) => p.audio.sender.track === __prueba.sala.mic && p.pc.connectionState === "connected"))));
  await guardar(A, "menu-audio");
  await A.click("#arriba");

  /* 5. Chat */
  await A.click("#abrir-chat").catch(() => {});
  if (!(await A.isVisible("#texto"))) await A.click("#abrir-chat");
  await A.fill("#texto", "int x = 1;\n<b>no es html</b>");
  await A.press("#texto", "Enter");
  revisa("Enter envía y el código llega tal cual, sin interpretar HTML", await hasta(async () => (await B.textContent("#mensajes pre").catch(() => "")) === "int x = 1;\n<b>no es html</b>"));
  revisa("El código llega con colores de sintaxis", await B.evaluate(() => !!document.querySelector("#mensajes pre .s-cla")));
  await A.fill("#texto", "linea 1");
  await A.press("#texto", "Shift+Enter");
  revisa("Shift+Enter hace salto de línea sin enviar", (await A.inputValue("#texto")) === "linea 1\n");
  await A.fill("#texto", "");

  /* Copiar, expandir y tamaño del chat */
  if (!(await B.isVisible("#texto"))) await B.click("#abrir-chat");
  await B.dblclick("#mensajes pre");
  revisa("Doble clic en un mensaje lo copia", (await B.evaluate(() => navigator.clipboard.readText())) === "int x = 1;\n<b>no es html</b>");
  const largo = Array.from({ length: 20 }, (_, i) => `    System.out.println("línea ${i + 1}");`).join("\n");
  await A.fill("#texto", largo);
  await A.press("#texto", "Enter");
  await hasta(() => B.isVisible("button:has-text('Expandir')"));
  await B.click("button:has-text('Expandir')");
  revisa("Un código largo se abre en grande", await B.evaluate(() => document.getElementById("codigo-grande").open));
  await guardar(B, "codigo-grande");
  await B.keyboard.press("Escape");
  revisa("Esc cierra el código en grande", await B.evaluate(() => !document.getElementById("codigo-grande").open));
  const anchoAntes = await B.evaluate(() => document.getElementById("chat").offsetWidth);
  const borde = await B.locator("#tirador").boundingBox();
  await B.mouse.move(borde.x + 4, borde.y + borde.height / 2);
  await B.mouse.down();
  await B.mouse.move(borde.x - 200, borde.y + borde.height / 2, { steps: 5 });
  await B.mouse.up();
  const anchoDespues = await B.evaluate(() => document.getElementById("chat").offsetWidth);
  revisa("Arrastrar el borde agranda el chat", anchoDespues > anchoAntes + 150, `${anchoAntes} → ${anchoDespues} px`);
  revisa("El celular muestra el contador de mensajes nuevos", await hasta(async () => Number(await C.textContent("#nuevos")) >= 1));

  /* 5. Archivo de 3 MB */
  if (!(await B.isVisible("#texto"))) await B.click("#abrir-chat");
  await B.setInputFiles("#archivo", { name: "Programa.java", mimeType: "text/plain", buffer: Buffer.alloc(3_000_000, 65) });
  revisa("Quien envía ve la confirmación de entrega", await hasta(() => B.evaluate(() => [...document.querySelectorAll(".mensaje.mio .nota")].some((n) => n.textContent.includes("entregado"))), 20000));
  revisa("Un archivo de 3 MB llega completo", await hasta(() => A.evaluate(async () => {
    const enlace = [...document.querySelectorAll("#mensajes a")].find((a) => a.download === "Programa.java");
    return enlace && (await (await fetch(enlace.href)).blob()).size === 3_000_000;
  }), 20000));

  /* Arrastrar un archivo */
  await A.evaluate(() => {
    const dt = new DataTransfer();
    dt.items.add(new File(["hola"], "nota.txt", { type: "text/plain" }));
    const sala = document.getElementById("sala");
    sala.dispatchEvent(new DragEvent("dragenter", { dataTransfer: dt, bubbles: true }));
    window.__soltarVisible = !document.getElementById("soltar").hidden;
    sala.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
  });
  revisa("Al arrastrar aparece el aviso para soltar", await A.evaluate(() => window.__soltarVisible));
  revisa("Soltar un archivo lo envía", await hasta(() => B.evaluate(() => [...document.querySelectorAll("#mensajes a")].some((a) => a.download === "nota.txt"))));

  /* 6. Captura */
  await A.click("#captura");
  revisa("La captura llega nítida y en WebP", await hasta(() => C.evaluate(() => [...document.querySelectorAll("#mensajes img")].some((i) => i.naturalWidth === 1280 && i.alt.endsWith(".webp")))));
  await C.click("#abrir-chat");
  await guardar(C, "celular-chat");
  await C.click("#cerrar-chat");
  await C.setViewportSize({ width: 915, height: 412 });
  await espera(600);
  await guardar(C, "celular-horizontal");
  await C.setViewportSize({ width: 412, height: 839 });

  /* Botón de pantalla completa siempre al día */
  await B.click("#escenario");
  await B.click("#completa");
  await B.evaluate(() => document.getElementById("abrir-chat").click());
  revisa("El botón de pantalla completa se actualiza al abrir el chat", await B.evaluate(() => document.getElementById("completa").title === "Pantalla completa"));
  await B.evaluate(() => document.getElementById("cerrar-chat").click());

  /* Diagnóstico */
  await A.click("#abrir-opciones");
  await A.click("#copiar-diagnostico");
  const informe = await A.evaluate(() => navigator.clipboard.readText());
  revisa("Copiar diagnóstico arma el informe con eventos y mediciones",
    informe.startsWith("Diagnóstico de Sala de estudio") && informe.includes("Últimas mediciones") && informe.includes("Empecé a compartir"));
  revisa("El diagnóstico no incluye la clave ni el chat", !informe.includes(`#${CLAVE}`) && !informe.includes("int x = 1") && !informe.includes("línea 1"));
  await A.click("#arriba");

  /* 7. Corte breve del servidor: la llamada sigue */
  await A.evaluate(() => __prueba.sala.pares.forEach((p) => (p.pc.marca = 1)));
  await B.evaluate((id) => (__prueba.sala.pares.get(id).pc.marca = 1), A.id);
  await A.evaluate(() => __prueba.simularCaida());
  revisa("Jor vuelve a entrar sola tras el corte", await hasta(() => A.evaluate(() => document.getElementById("punto").classList.contains("bien")), 15000));
  revisa("Las conexiones no se reiniciaron", await A.evaluate(() => [...__prueba.sala.pares.values()].every((p) => p.pc.marca === 1))
    && await B.evaluate((id) => __prueba.sala.pares.get(id)?.pc.marca === 1, A.id));
  revisa("La pantalla siguió llegando durante el corte", await avanzaVideo(B, A.id));

  /* 8. Recargar la página */
  await B.reload();
  await B.fill("#nombre", "Compa");
  await B.click("#entrada button");
  revisa("Tras recargar, Compa vuelve a ver la pantalla de Jor", await hasta(() => avanzaVideo(B, A.id), 15000));

  revisa("El chat de Compa sobrevive a recargar", await B.evaluate(() => [...document.querySelectorAll("#mensajes pre")].some((p) => p.textContent.startsWith("int x = 1;"))
    && [...document.querySelectorAll("#mensajes a")].some((a) => a.download === "Programa.java")));

  /* Señalar: Jor está en su editor */
  const avisosDe = (p) => p.evaluate(() => window.__notificaciones);
  const lejos = (p, si) => p.evaluate((si) => (document.hasFocus = () => !si), si);
  const tocar = async (p, x, y, veces = 1, de = A) => {
    const lugar = await p.evaluate(([x, y, id]) => {
      const v = __prueba.sala.pares.get(id).vista, r = v.getBoundingClientRect(), k = Math.min(r.width / v.videoWidth, r.height / v.videoHeight);
      return { x: r.x + r.width / 2 + (x - 0.5) * v.videoWidth * k, y: r.y + r.height / 2 + (y - 0.5) * v.videoHeight * k };
    }, [x, y, de.id]);
    await p.mouse.move(lugar.x - 5, lugar.y);
    await p.mouse.move(lugar.x, lugar.y);
    if (veces) await p.mouse.click(lugar.x, lugar.y, { clickCount: veces });
    return lugar;
  };
  if (await B.isVisible("#texto")) await B.click("#cerrar-chat");
  await lejos(A, true);
  await tocar(B, 0.93, 0.9, 0);
  revisa("El cursor de Compa se mueve en vivo sobre «Así te ven»", await hasta(() => A.evaluate(() => {
    const c = document.querySelector("#marco .cursor"), v = document.getElementById("previa").getBoundingClientRect();
    if (!c) return false;
    const r = c.getBoundingClientRect();
    return c.textContent === "Compa" && r.x > v.x + v.width * 0.75;
  }), 4000));
  await tocar(B, 0.93, 0.9);
  revisa("Un clic de Compa le llega a Jor como notificación", await hasta(async () => (await avisosDe(A)).some((n) => n.titulo === "Compa señala aquí"), 4000));
  revisa("La señal trae un recorte del lugar exacto", await A.evaluate(async () => {
    const n = window.__notificaciones.find((n) => n.titulo.includes("señala"));
    const i = new Image(); i.src = n.image; await i.decode();
    const c = new OffscreenCanvas(i.width, i.height).getContext("2d"); c.drawImage(i, 0, 0);
    const [r, g] = c.getImageData(i.width - 20, i.height - 20, 1, 1).data; // la marca roja
    return i.width === 480 && r > 200 && g < 60;
  }));
  await guardar(A, "asi-te-ven-senal");
  const antes = (await avisosDe(A)).length;
  await tocar(B, 0.5, 0.5, 0);
  const centro = await tocar(B, 0.5, 0.5, 0);
  await B.mouse.dblclick(centro.x, centro.y);
  await espera(900);
  revisa("Doble clic acerca y no manda señal", (await avisosDe(A)).length === antes && await B.evaluate(() => !document.getElementById("pantallas").style.transform.includes("scale(1)")));
  await B.click("#ajustar");
  const dedo = await C.context().newCDPSession(C);
  const p0 = await C.evaluate(() => { const r = document.getElementById("escenario").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await C.click("#pestanas button:has-text('Jor')", { timeout: 1000 }).catch(() => {});
  await dedo.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [p0] });
  await espera(100);
  await dedo.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await espera(700);
  const toqueSuelto = (await avisosDe(A)).length === antes;
  await dedo.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [p0] });
  await espera(700);
  await dedo.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  revisa("En el celular, mantener presionado señala y un toque suelto no", toqueSuelto && await hasta(async () => (await avisosDe(A)).some((n) => n.titulo === "Cel señala aquí"), 4000));

  /* Reacciones y texto rápido */
  await B.click("#abrir-reacciones");
  await guardar(B, "reacciones");
  revisa("El menú de reacciones cabe completo", await B.evaluate(() => {
    const menu = document.getElementById("menu-reacciones").getBoundingClientRect();
    return [...document.querySelectorAll("#menu-reacciones button")].every((b) => b.getBoundingClientRect().right <= menu.right);
  }));
  await B.click("[data-reaccion=lento]");
  revisa("Una reacción le llega a Jor", await hasta(async () => (await avisosDe(A)).some((n) => n.titulo === "Compa" && n.body.startsWith("Más lento")), 4000));
  await B.click("#abrir-reacciones");
  await B.fill("#texto-rapido", "no entendí la parte del while");
  await B.press("#texto-rapido", "Enter");
  revisa("El texto rápido salta como aviso y queda en el chat como mensaje normal", await hasta(async () => (await avisosDe(A)).some((n) => n.body === "no entendí la parte del while")
    && await A.evaluate(() => [...document.querySelectorAll("#mensajes p.texto")].some((p) => p.textContent === "no entendí la parte del while")), 4000));

  /* Pausa */
  await A.click("#pausar");
  revisa("En pausa, Compa lo sabe", await hasta(() => B.isVisible("#en-pausa"), 4000));
  await espera(1000);
  revisa("En pausa no sale ni un cuadro más", !(await avanzaVideo(B, A.id)));
  await A.click("#pausar");
  revisa("Al reanudar, la pantalla vuelve", await hasta(() => avanzaVideo(B, A.id), 8000) && !(await B.isVisible("#en-pausa")));

  /* Zona */
  await A.click("#zona");
  const caja = await A.evaluate(() => {
    const v = document.getElementById("previa"), r = v.getBoundingClientRect(), k = Math.min(r.width / v.videoWidth, r.height / v.videoHeight);
    const w = v.videoWidth * k, h = v.videoHeight * k;
    return { x: r.x + (r.width - w) / 2, y: r.y + (r.height - h) / 2, w, h };
  });
  await A.mouse.move(caja.x + caja.w / 2, caja.y + caja.h / 2);
  await A.mouse.down();
  await A.mouse.move(caja.x + caja.w + 30, caja.y + caja.h + 10, { steps: 6 });
  await A.mouse.up();
  const llegaZona = () => B.evaluate((id) => {
    const v = __prueba.sala.pares.get(id).vista;
    const c = new OffscreenCanvas(v.videoWidth || 1, v.videoHeight || 1).getContext("2d"); c.drawImage(v, 0, 0);
    const [r, g] = c.getImageData(v.videoWidth - 40, v.videoHeight - 40, 1, 1).data;
    return { ancho: v.videoWidth, alto: v.videoHeight, roja: r > 200 && g < 80 };
  }, A.id);
  const esZona = await hasta(async () => { const z = await llegaZona(); return Math.abs(z.ancho - 640) < 12 && Math.abs(z.alto - 360) < 12 && z.roja; }, 20000);
  const z = await llegaZona();
  revisa("Con una zona elegida solo sale esa parte, a tamaño real", esZona, `${z.ancho}×${z.alto}`);
  const zonaViva = await hasta(() => avanzaVideo(B, A.id), 6000);
  revisa("La zona sigue en vivo", zonaViva);
  if (!esZona || !zonaViva) {
    // Datos para entender la falla cuando ocurre en otro equipo (GitHub, por ejemplo)
    console.log(`  Navegador: ${navegador.version()}`);
    console.log((await A.evaluate(async () => (await import("/js/registro.js")).informe())).replace(/^/gm, "  "));
  }
  await guardar(A, "zona");
  await A.evaluate(() => (window.__notificaciones = []));
  await tocar(B, 0.86, 0.83); // la marca roja, visto dentro de la zona
  revisa("Señalar dentro de la zona cae en el lugar correcto", await hasta(async () => (await avisosDe(A)).length > 0, 4000) && await A.evaluate(async () => {
    const i = new Image(); i.src = window.__notificaciones[0].image; await i.decode();
    const c = new OffscreenCanvas(i.width, i.height).getContext("2d"); c.drawImage(i, 0, 0);
    const [r, g] = c.getImageData(i.width - 20, i.height - 20, 1, 1).data;
    return r > 200 && g < 60;
  }));
  await A.click("#zona");
  revisa("Al quitar la zona vuelve la pantalla completa", await hasta(async () => (await llegaZona()).ancho === 1280));
  // Si el recorte directo no entrega nada en algún equipo, la sala debe darse cuenta y usar el plan B
  await A.evaluate(() => {
    const Real = window.MediaStreamTrackGenerator;
    if (Real) window.MediaStreamTrackGenerator = function (o) {
      const g = new Real(o);
      Object.defineProperty(g, "writable", { value: new WritableStream({ write: (c) => c.close() }) });
      return g;
    };
  });
  await A.evaluate(async () => (await import("/js/medios.js")).elegirZona({ x: 0.5, y: 0.5, ancho: 0.5, alto: 0.5 }));
  revisa("Si un equipo no puede recortar directo, la zona sale igual con el plan B", await hasta(async () => {
    const z = await llegaZona();
    return Math.abs(z.ancho - 640) < 12 && z.roja && await avanzaVideo(B, A.id);
  }, 20000));
  await A.evaluate(async () => (await import("/js/medios.js")).elegirZona(null));
  await hasta(async () => (await llegaZona()).ancho === 1280);
  revisa("«Así te ven» dice cómo le llega de verdad", await hasta(async () => /Compa: \d+×\d+ a \d+ fps/.test(await A.textContent("#panel-detalle")), 12000), await A.textContent("#panel-detalle"));

  /* Panel flotante de quien comparte */
  await A.click("#flotar-panel");
  if (await hasta(() => A.evaluate(() => !!documentPictureInPicture.window?.document.getElementById("mi-pantalla")), 4000)) {
    await A.evaluate(() => (window.__notificaciones = []));
    await tocar(B, 0.3, 0.3);
    revisa("El panel flotante muestra la señal, sin duplicarla como notificación", await hasta(() => A.evaluate(() => {
      const d = documentPictureInPicture.window.document;
      return !d.getElementById("panel-alerta").hidden && !!d.querySelector("#panel-alerta img") && window.__notificaciones.length === 0;
    }), 4000));
    if (capturas) for (const p of A.context().pages()) if (p !== A) await p.screenshot({ path: join(capturas, "panel-flotante.png") }).catch(() => {});
    revisa("Con una señal, los botones del panel siguen a la vista", await A.evaluate(() => {
      const w = documentPictureInPicture.window;
      return w.document.getElementById("pausar").getBoundingClientRect().bottom <= w.innerHeight;
    }));
    await A.evaluate(() => documentPictureInPicture.window.document.getElementById("pausar").click());
    revisa("Se puede pausar desde el panel flotante", await A.evaluate(() => __prueba.sala.pausada));
    await A.evaluate(() => documentPictureInPicture.window.document.getElementById("pausar").click());
    await A.evaluate(() => documentPictureInPicture.window.close());
    revisa("Al cerrarlo, el panel vuelve a la sala", await hasta(() => A.isVisible("#escenario #mi-pantalla"), 3000));
  } else console.log("· Panel flotante (este navegador de prueba no lo permite; revisar a mano)");

  /* Celular en segundo plano */
  const esconder = (p, si) => p.evaluate((si) => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => si });
    document.dispatchEvent(new Event("visibilitychange"));
  }, si);
  const leMando = () => A.evaluate((id) => __prueba.sala.pares.get(id)?.quiereVideo, C.id);
  await esconder(C, true);
  revisa("Con el celular bloqueado se le deja de enviar video", await hasta(async () => (await leMando()) === false, 4000));
  await esconder(C, false);
  revisa("Al desbloquearlo, vuelve el video", await hasta(async () => (await leMando()) === true && await avanzaVideo(C, A.id), 8000));

  /* Guardar apuntes */
  await A.click("#abrir-opciones");
  const [bajada] = await Promise.all([A.waitForEvent("download"), A.click("#guardar-sesion")]);
  const rutaZip = join(capturas ?? datosTemporales, "sesion.zip");
  await bajada.saveAs(rutaZip);
  const zip = readFileSync(rutaZip).toString("utf8");
  revisa("Guardar apuntes arma un .zip con nota, código y capturas para Obsidian",
    /^Sesion \d{4}-\d\d-\d\d \d\d-\d\d\.zip$/.test(bajada.suggestedFilename()) && zip.includes("```java\nint x = 1;") && /!\[\[\d{4}-\d\d-\d\d captura-[\d-]+\.webp\]\]/.test(zip)
    && zip.includes("no entendí la parte del while") && zip.includes('- "Jor"') && !zip.includes("**Tú**"), bajada.suggestedFilename());
  await A.click("#escenario", { position: { x: 5, y: 5 } });
  await lejos(A, false);

  /* 9. Ventana flotante con zoom */
  await B.click("#escenario");
  if (await B.isVisible("#flotante")) {
    await B.click("#flotante");
    const conZoom = await hasta(() => B.evaluate(() => !!window.documentPictureInPicture?.window?.document.querySelector("video")?.videoWidth), 5000);
    const normal = !conZoom && await B.evaluate(() => !!document.pictureInPictureElement);
    if (conZoom) {
      const acerca = await B.evaluate(() => {
        const doc = documentPictureInPicture.window.document;
        doc.querySelector('[data-a="acercar"]').click();
        return doc.getElementById("c").style.transform.includes("scale(1.4)");
      });
      revisa("La ventana flotante muestra la pantalla y permite zoom", acerca);
      await B.evaluate(() => documentPictureInPicture.window.close());
    } else {
      console.log(`${normal ? "✓" : "·"} Ventana flotante${normal ? " (sin zoom en este navegador)" : " (este navegador de prueba no la permite; revisar a mano)"}`);
      if (normal) await B.evaluate(() => document.exitPictureInPicture());
    }
  } else revisa("Botón de ventana flotante visible en laptop", false);

  /* 10. Sala llena */
  const D = await entrar("Cuarto");
  const E = await entrar("Quinto", { esperarSala: false });
  revisa("El quinto aparato no puede entrar", await hasta(async () => (await E.textContent("#error")).includes("llena")));
  await D.context().close();
  await E.context().close();
  await hasta(() => A.evaluate(() => __prueba.sala.pares.size === 2), 20000);

  /* Aviso de entrada */
  await lejos(A, true);
  await A.evaluate(() => (window.__notificaciones = []));
  const F = await entrar("Nueva");
  revisa("Avisa cuando alguien entra a la sala", await hasta(async () => (await avisosDe(A)).some((n) => n.titulo === "Nueva entró a la sala"), 5000));
  await lejos(A, false);

  /* Salir borra el chat, con un segundo clic si hay algo sin guardar */
  await hasta(() => A.evaluate((id) => __prueba.sala.pares.get(id)?.canal?.readyState === "open", F.id));
  await A.fill("#texto", "adiós");
  await A.press("#texto", "Enter");
  await hasta(() => F.isVisible("#nuevos").then(async (v) => v || (await F.textContent("#mensajes")).includes("adiós")));
  await F.click("#abrir-opciones");
  await F.click("#salir");
  revisa("Salir avisa si hay apuntes sin guardar", (await F.textContent("#salir")) === "Salir sin guardar los apuntes" && await F.isVisible("#sala"));
  await F.click("#salir");
  await F.waitForSelector("#entrada:not([hidden])");
  await F.click("#entrada button");
  await espera(800);
  revisa("Al salir, el chat se borra", !(await F.textContent("#mensajes")).includes("adiós"));
  await F.context().close();

  /* 11. Alguien se va de verdad */
  await C.context().close();
  revisa("Al cerrar el celular, desaparece de la sala", await hasta(() => A.evaluate((id) => !__prueba.sala.pares.has(id), C.id), 20000));

  /* App de escritorio: la misma página, con el puente a Windows */
  await A.click("#compartir"); // A deja de compartir
  const G = await entrar("Escritorio", { app: true });
  const pedidos = (funcion) => G.evaluate((f) => window.__pedidos.filter((p) => p.funcion === f), funcion);
  const ultimoEstado = async () => (await pedidos("estado")).at(-1)?.estado;
  await hasta(async () => (await conectados(G)) === 2);
  revisa("App: sabe que entré y que el micrófono está abierto", await hasta(async () => { const e = await ultimoEstado(); return e?.enSala && e.microfono === true && e.comparte === null; }));
  revisa("App: muestra los atajos en Opciones", (await G.textContent("#atajos-app")) === "Desde cualquier programa: Ctrl+Shift+M para silenciarte · Ctrl+Alt+P para pausar tu pantalla");
  await G.click("#compartir");
  revisa("App: sabe qué comparto", await hasta(async () => (await ultimoEstado())?.comparte?.ancho === 1280));
  await hasta(() => avanzaVideo(B, G.id));
  await tocar(B, 0.3, 0.3, 1, G);
  const cerca = (n) => Math.abs(n - 0.3) < 0.02;
  revisa("App: el clic llega a la pantalla real, en su lugar y sin tarjeta repetida", await hasta(async () => { const c = (await pedidos("clic"))[0]; return c && cerca(c.x) && cerca(c.y) && c.nombre === "Compa"; }, 5000)
    && !(await G.locator(".alerta", { hasText: "señala aquí" }).count()), JSON.stringify((await pedidos("clic"))[0]));
  revisa("App: el cursor también", (await pedidos("cursor")).some((c) => c.punto && cerca(c.punto[0])));
  await G.evaluate(() => (window.__puedeMarcar = false));
  await espera(500);
  await tocar(B, 0.6, 0.6, 1, G);
  revisa("App: si no se puede marcar encima, sale la tarjeta de siempre", await hasta(async () => (await G.locator(".alerta", { hasText: "señala aquí" }).count()) === 1, 5000));
  await G.evaluate(() => ["silenciar", "pausar"].forEach((detail) => dispatchEvent(new CustomEvent("escritorio", { detail }))));
  revisa("App: los atajos silencian y pausan", await hasta(async () => { const e = await ultimoEstado(); return e.microfono === false && e.pausada; }, 3000));
  await lejos(G, true);
  await B.evaluate(async () => (await import("/js/reacciones.js")).reaccionar("pregunta"));
  revisa("App: los avisos salen encima del editor, no como notificación", await hasta(async () => (await pedidos("avisar")).some((a) => a.cuerpo === "Tengo una pregunta"), 5000) && (await avisosDe(G)).length === 0);
  await lejos(G, false);
  await G.click("#compartir");
  await A.click("#compartir");
  await hasta(() => avanzaVideo(G, A.id));
  await G.click("#escenario");
  await G.click("#flotante");
  revisa("App: la ventana se hace pequeña y encima", await hasta(async () => (await pedidos("compacta")).at(-1)?.si === true && await G.evaluate(() => document.getElementById("sala").classList.contains("limpia")), 3000));
  await G.click("#escenario");
  await G.click("#flotante");
  revisa("App: y vuelve a su tamaño", await hasta(async () => (await pedidos("compacta")).at(-1)?.si === false && await G.isVisible("#barra"), 3000));
  await G.context().close();

  /* 12. Clave incorrecta y bloqueo */
  const intentos = [];
  for (let i = 0; i < 5; i++) {
    const X = await entrar("Intruso", { clave: "mala", esperarSala: false });
    await hasta(async () => (await X.textContent("#error")) !== "");
    intentos.push(await X.textContent("#error"));
    await X.context().close();
  }
  revisa("Clave incorrecta rechazada", intentos[0] === "Clave incorrecta.");
  revisa("Al quinto intento fallido se bloquea", intentos[4].startsWith("Demasiados intentos"), intentos[4]);

  const manifiesto = await (await fetch(`${URL_SALA}manifest.webmanifest`)).json();
  revisa("Se puede instalar como app", manifiesto.display === "standalone" && (await fetch(`${URL_SALA}icono-512.png`)).ok);
  revisa("Sin errores en la consola", errores.length === 0, errores.join(" | "));
} catch (e) {
  revisa("La prueba terminó sin fallar", false, e.message);
} finally {
  await navegador.close();
  apagarServidor();
  rmSync(datosTemporales, { recursive: true, force: true });
}
console.log(fallas ? `\n${fallas} prueba(s) fallaron` : "\nTodo bien");
process.exit(fallas ? 1 : 0);
