/**
 * Prueba completa de la sala con varios aparatos simulados en Chrome.
 * Uso: npm run prueba            (CAPTURAS=1 guarda imágenes en pruebas/capturas)
 */
import { spawn, execSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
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

/* ---------- navegador con micrófono y pantalla falsos ---------- */
const navegador = await chromium.launch({
  channel: process.env.CHROME_RUTA ? undefined : "chrome",
  executablePath: process.env.CHROME_RUTA,
  args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--no-sandbox"],
});

function pantallaFalsa() {
  navigator.mediaDevices.getDisplayMedia = async () => {
    const lienzo = Object.assign(document.createElement("canvas"), { width: 1280, height: 720 });
    const g = lienzo.getContext("2d");
    let n = 0;
    setInterval(() => {
      g.fillStyle = "#fff"; g.fillRect(0, 0, 1280, 720);
      g.fillStyle = "#000"; g.font = "28px monospace";
      for (let i = 0; i < 12; i++) g.fillText(`${i + 1}  public int sumar(int a, int b) { return a + b; } // ${n}`, 30, 60 + i * 50);
      n++;
    }, 100);
    return lienzo.captureStream(10);
  };
}

async function entrar(nombre, { movil = false, clave = CLAVE, esperarSala = true } = {}) {
  const { defaultBrowserType, ...telefono } = devices["Pixel 7"];
  const contexto = await navegador.newContext({ permissions: ["microphone", "clipboard-read", "clipboard-write"], ...(movil ? telefono : { viewport: { width: 1280, height: 720 } }) });
  await contexto.addInitScript(pantallaFalsa);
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

  /* 4. Chat */
  await A.click("#abrir-chat").catch(() => {});
  if (!(await A.isVisible("#texto"))) await A.click("#abrir-chat");
  await A.fill("#texto", "int x = 1;\n<b>no es html</b>");
  await A.press("#texto", "Control+Enter");
  revisa("El código llega tal cual, sin interpretar HTML", await hasta(async () => (await B.textContent("#mensajes pre").catch(() => "")) === "int x = 1;\n<b>no es html</b>"));
  revisa("El celular muestra el contador de mensajes nuevos", await hasta(async () => (await C.textContent("#nuevos")) === "1"));

  /* 5. Archivo de 3 MB */
  if (!(await B.isVisible("#texto"))) await B.click("#abrir-chat");
  await B.setInputFiles("#archivo", { name: "Programa.java", mimeType: "text/plain", buffer: Buffer.alloc(3_000_000, 65) });
  revisa("Un archivo de 3 MB llega completo", await hasta(() => A.evaluate(async () => {
    const enlace = [...document.querySelectorAll("#mensajes a")].find((a) => a.download === "Programa.java");
    return enlace && (await (await fetch(enlace.href)).blob()).size === 3_000_000;
  }), 20000));

  /* 6. Captura */
  await A.click("#captura");
  revisa("La captura llega como imagen nítida", await hasta(() => C.evaluate(() => [...document.querySelectorAll("#mensajes img")].some((i) => i.naturalWidth === 1280))));
  await C.click("#abrir-chat");
  await guardar(C, "celular-chat");
  await C.click("#cerrar-chat");
  await C.setViewportSize({ width: 915, height: 412 });
  await espera(600);
  await guardar(C, "celular-horizontal");
  await C.setViewportSize({ width: 412, height: 839 });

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

  /* 9. Ventana flotante */
  await B.click("#escenario");
  const flotante = await B.isVisible("#flotante");
  if (flotante) {
    await B.click("#flotante");
    const abierta = await hasta(() => B.evaluate(() => !!document.pictureInPictureElement), 4000);
    console.log(`${abierta ? "✓" : "·"} Ventana flotante${abierta ? "" : " (este navegador de prueba no la permite; revisar a mano)"}`);
    if (abierta) await B.evaluate(() => document.exitPictureInPicture());
  } else revisa("Botón de ventana flotante visible en laptop", false);

  /* 10. Sala llena */
  const D = await entrar("Cuarto");
  const E = await entrar("Quinto", { esperarSala: false });
  revisa("El quinto aparato no puede entrar", await hasta(async () => (await E.textContent("#error")).includes("llena")));
  await D.context().close();
  await E.context().close();

  /* 11. Alguien se va de verdad */
  await C.context().close();
  revisa("Al cerrar el celular, desaparece de la sala", await hasta(() => A.evaluate((id) => !__prueba.sala.pares.has(id), C.id), 20000));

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
