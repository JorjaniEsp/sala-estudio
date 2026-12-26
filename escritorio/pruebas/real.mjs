/**
 * Abre la app de verdad en Windows, comparte la pantalla y otra persona señala desde Chrome.
 * La corre GitHub antes de publicar. Uso: node escritorio/pruebas/real.mjs ruta\sala-estudio.exe
 */
import { spawn, execSync } from "node:child_process";
import { chromium } from "playwright";

const SALA = "http://127.0.0.1:8791/";
const esWindows = process.platform === "win32";
let fallas = 0;
const revisa = (nombre, ok, detalle = "") => { console.log(`${ok ? "✓" : "✗"} ${nombre}${detalle ? ` — ${detalle}` : ""}`); if (!ok) fallas++; };
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
async function hasta(condicion, ms = 15000) {
  for (const fin = Date.now() + ms; Date.now() < fin; await espera(250)) try { const v = await condicion(); if (v) return v; } catch {}
  return false;
}

const procesos = [];
const abrir = (orden, args, opciones) => { const p = spawn(orden, args, { stdio: "ignore", ...opciones }); procesos.push(p); return p; };
const cerrarTodo = () => { for (const p of procesos) try { esWindows ? execSync(`taskkill /pid ${p.pid} /T /F`, { stdio: "ignore" }) : p.kill(); } catch {} };

let chrome;
try {
  abrir("npx", ["wrangler", "dev", "--port", "8791", "--ip", "127.0.0.1", "--var", "ROOM_KEY:prueba"], { shell: esWindows });
  if (!(await hasta(async () => (await fetch(SALA)).ok, 60000))) throw new Error("no arrancó el servidor de prueba");

  abrir(process.argv[2], [], { env: { ...process.env, SALA_PRUEBA: SALA, SALA_PRUEBA_MOTOR: '--remote-debugging-port=9333 --auto-select-desktop-capture-source="Entire screen"' } });
  const app = await hasta(() => chromium.connectOverCDP("http://127.0.0.1:9333"), 40000);
  if (!app) throw new Error("la app no abrió");
  const buscar = () => app.contexts().flatMap((c) => c.pages()).find((p) => p.url().startsWith(SALA));
  const jor = await hasta(buscar);
  revisa("La app abre la sala", !!jor);
  revisa("La página reconoce la app", await jor.evaluate(async () => (await import("/js/escritorio.js")).enApp));

  const entrar = async (p, nombre) => {
    await p.fill("#nombre", nombre);
    await p.fill("#clave", "prueba");
    await p.setChecked("#visor", true); // este servidor no tiene micrófono
    await p.click("#entrada button");
    await p.waitForSelector("#sala:not([hidden])");
  };
  chrome = await chromium.launch({ channel: "chrome", args: ["--no-sandbox"] });
  const angely = await (await chrome.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  await angely.goto(SALA);
  await entrar(jor, "Jor");
  await entrar(angely, "Angely");
  const estado = (que) => jor.evaluate(`(${que})(globalThis.__prueba.sala)`);
  revisa("Se conectan", await hasta(() => estado("(s) => [...s.pares.values()].some((p) => p.pc.connectionState === 'connected')"), 30000));

  await jor.click("#compartir");
  const compartida = await hasta(() => estado("(s) => s.pantalla && { etiqueta: s.pantalla.label, ...s.pantalla.getSettings() }"), 15000);
  revisa("Comparte la pantalla", !!compartida, JSON.stringify(compartida));
  revisa("La etiqueta dice qué monitor es", /^screen:\d+:/.test(compartida?.etiqueta ?? ""), compartida?.etiqueta);
  const llega = () => angely.evaluate(() => { const v = [...document.querySelectorAll("video")].find((v) => !v.hidden && v.videoWidth); return v ? `${v.videoWidth}x${v.videoHeight}` : null; });
  revisa("La pantalla le llega a la otra persona", !!(await hasta(llega, 20000)), await llega());

  revisa("La app marca el punto sobre la pantalla", await jor.evaluate(async () => (await import("/js/escritorio.js")).marcarEnPantalla({ id: "x", nombre: "Angely" }, { x: 0.5, y: 0.5 })));
  await angely.click("#escenario", { position: { x: 640, y: 300 } });
  await espera(1500);
  revisa("Un clic real de la otra persona se marca sin tarjeta", (await jor.locator(".alerta", { hasText: "señala aquí" }).count()) === 0);
  console.log((await jor.evaluate(async () => (await import("/js/registro.js")).informe())).replace(/^/gm, "  "));
} catch (e) {
  revisa("La prueba terminó", false, e.message);
} finally {
  await chrome?.close().catch(() => {});
  cerrarTodo();
}
console.log(fallas ? `${fallas} falla(s)` : "Todo bien");
process.exit(fallas ? 1 : 0);
