/**
 * Servidor de señalización de la sala.
 * Solo presenta a los aparatos entre sí; el audio, la pantalla y el chat viajan directo entre ellos.
 */
import { DurableObject } from "cloudflare:workers";

interface Env {
  SALA: DurableObjectNamespace<Sala>;
  ASSETS: Fetcher;
  ROOM_KEY: string;
  TURN_KEY_ID?: string;
  TURN_KEY_API_TOKEN?: string;
}

const MAX_APARATOS = 4;
const MAX_MENSAJE = 64 * 1024;
const MAX_FALLOS = 5;
const VENTANA_FALLOS_MS = 15 * 60_000;
const BLOQUEO_MS = 15 * 60_000;
const TURN_TTL_S = 86_400;

/** Códigos de cierre que entiende el cliente. */
const CIERRE = { clave: 4001, llena: 4002, reemplazado: 4003, bloqueado: 4004 } as const;

export default {
  async fetch(req, env) {
    if (new URL(req.url).pathname !== "/ws") return env.ASSETS.fetch(req);
    if (req.headers.get("Upgrade") !== "websocket") return new Response("Se esperaba WebSocket", { status: 426 });
    const reenviar = new Request(req);
    reenviar.headers.set("x-ip", req.headers.get("CF-Connecting-IP") ?? "local");
    return env.SALA.get(env.SALA.idFromName("principal")).fetch(reenviar);
  },
} satisfies ExportedHandler<Env>;

type Datos = { id: string; ip: string; nombre: string; dentro: boolean };
type Fallos = { n: number; desde: number; hasta: number };

const datos = (ws: WebSocket) => ws.deserializeAttachment() as Datos;

export class Sala extends DurableObject<Env> {
  private ice?: { valor: RTCIceServer[]; hasta: number };

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Cloudflare contesta los "ping" sin despertar a la sala
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  async fetch(req: Request) {
    const [cliente, servidor] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(servidor);
    servidor.serializeAttachment({ id: crypto.randomUUID(), ip: req.headers.get("x-ip") ?? "?", nombre: "", dentro: false } satisfies Datos);
    return new Response(null, { status: 101, webSocket: cliente });
  }

  async webSocketMessage(ws: WebSocket, crudo: string | ArrayBuffer) {
    if (typeof crudo !== "string" || crudo.length > MAX_MENSAJE) return;
    let m: any;
    try { m = JSON.parse(crudo); } catch { return; }
    const yo = datos(ws);

    if (m.tipo === "entrar") return this.entrar(ws, yo, m);
    if (yo.dentro && m.tipo === "senal" && typeof m.para === "string") {
      this.dentro(ws).find((w) => datos(w).id === m.para)
        ?.send(JSON.stringify({ tipo: "senal", de: yo.id, nombre: yo.nombre, datos: m.datos }));
    }
  }

  async webSocketClose(ws: WebSocket) {
    this.salir(ws);
    try { ws.close(1000); } catch {}
  }

  async webSocketError(ws: WebSocket) {
    this.salir(ws);
  }

  private async entrar(ws: WebSocket, yo: Datos, m: any) {
    if (yo.dentro) return;
    if (!(await this.claveValida(ws, yo.ip, String(m.clave ?? "")))) return;

    const id = typeof m.id === "string" && m.id.length <= 40 ? m.id : yo.id;
    // Si este aparato vuelve a entrar, su conexión vieja sobra
    for (const w of this.dentro(ws)) {
      if (datos(w).id !== id) continue;
      w.serializeAttachment({ ...datos(w), dentro: false });
      w.close(CIERRE.reemplazado, "reemplazado");
    }

    const presentes = this.dentro(ws);
    if (presentes.length >= MAX_APARATOS) return ws.close(CIERRE.llena, "llena");

    const nombre = String(m.nombre ?? "").trim().slice(0, 30) || "Sin nombre";
    ws.serializeAttachment({ ...yo, id, nombre, dentro: true } satisfies Datos);
    ws.send(JSON.stringify({
      tipo: "bienvenida",
      ice: await this.servidoresIce(),
      presentes: presentes.map((w) => ({ id: datos(w).id, nombre: datos(w).nombre })),
    }));
    for (const w of presentes) w.send(JSON.stringify({ tipo: "entro", id, nombre }));
  }

  /** Compara la clave sin filtrar pistas por tiempo y bloquea tras varios fallos. */
  private async claveValida(ws: WebSocket, ip: string, clave: string) {
    const llave = `fallos:${ip}`;
    const ahora = Date.now();
    const f = (await this.ctx.storage.get<Fallos>(llave)) ?? { n: 0, desde: ahora, hasta: 0 };
    if (f.hasta > ahora) { ws.close(CIERRE.bloqueado, "bloqueado"); return false; }

    if (await mismaClave(clave, this.env.ROOM_KEY)) {
      if (f.n) await this.ctx.storage.delete(llave);
      return true;
    }
    const reciente = ahora - f.desde < VENTANA_FALLOS_MS;
    const n = reciente ? f.n + 1 : 1;
    const bloquear = n >= MAX_FALLOS;
    await this.ctx.storage.put(llave, { n: bloquear ? 0 : n, desde: reciente ? f.desde : ahora, hasta: bloquear ? ahora + BLOQUEO_MS : 0 });
    ws.close(bloquear ? CIERRE.bloqueado : CIERRE.clave, "clave");
    return false;
  }

  private dentro(excepto?: WebSocket) {
    return this.ctx.getWebSockets().filter((w) => w !== excepto && datos(w).dentro);
  }

  private salir(ws: WebSocket) {
    const yo = datos(ws);
    if (!yo.dentro) return;
    ws.serializeAttachment({ ...yo, dentro: false });
    for (const w of this.dentro(ws)) w.send(JSON.stringify({ tipo: "salio", id: yo.id }));
  }

  /** Credenciales TURN de Cloudflare, guardadas medio día para que entrar sea rápido. */
  private async servidoresIce(): Promise<RTCIceServer[]> {
    const base = [{ urls: "stun:stun.cloudflare.com:3478" }];
    const { TURN_KEY_ID: id, TURN_KEY_API_TOKEN: token } = this.env;
    if (!id || !token) return base;
    if (this.ice && this.ice.hasta > Date.now()) return this.ice.valor;
    try {
      const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${id}/credentials/generate-ice-servers`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ ttl: TURN_TTL_S }),
      });
      if (!r.ok) { console.log("TURN respondió", r.status); return base; }
      const { iceServers } = (await r.json()) as { iceServers: RTCIceServer | RTCIceServer[] };
      // Los navegadores bloquean el puerto 53
      const valor = [iceServers].flat().map((s) => ({ ...s, urls: [s.urls].flat().filter((u) => !u.includes(":53")) }));
      this.ice = { valor, hasta: Date.now() + (TURN_TTL_S / 2) * 1000 };
      return valor;
    } catch {
      return base;
    }
  }
}

async function mismaClave(dada: string, real: string | undefined) {
  if (!real) return false;
  const codificar = (t: string) => crypto.subtle.digest("SHA-256", new TextEncoder().encode(t));
  const [a, b] = await Promise.all([codificar(dada), codificar(real)]);
  return crypto.subtle.timingSafeEqual(a, b);
}
