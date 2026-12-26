# Sala de estudio

Sala privada para estudiar a distancia: voz, compartir pantalla con el código nítido y chat para pegar código o archivos.
Todo viaja directo entre los aparatos; el servidor solo los presenta.

## Estructura

```
src/worker.ts        Servidor (Cloudflare): clave, máximo 4 aparatos, bloqueo tras 5 fallos, TURN
public/index.html    La página
public/estilo.css    Estilos (laptop, celular vertical y horizontal)
public/manifest.webmanifest  Para instalarla como app en el celular
public/_headers      Cabeceras de seguridad
public/js/
  main.js            Entrada: formulario, estado y opciones
  estado.js          Datos compartidos, eventos internos y avisos
  senal.js           Conexión con el servidor; reintenta sola si se cae
  pares.js           Conexiones directas (WebRTC): VP9, audio RED, reconexión sin cortar
  audio.js           Micrófono: silenciar (Ctrl+D), elegir aparato, nivel de voz y quién habla
  medios.js          Compartir pantalla: completa o una zona, pausa y capturas
  panel.js           «Así te ven»: mi pantalla, el cursor de quien mira y la ventana flotante
  senalar.js         Señalar un punto de la pantalla de la otra persona y recibirlo con recorte
  reacciones.js      Reacciones rápidas y texto corto
  escritorio.js      Puente con la app de Windows; en el navegador queda apagado
  avisos.js          Alertas: en la sala, en el panel flotante o como notificación de Windows
  historial.js       Lo conversado: sobrevive a recargar y se guarda como apuntes para Obsidian
  zip.js             Arma el .zip de los apuntes
  chat.js            Chat de código y archivos (hasta 10 MB), con confirmación de entrega
  sintaxis.js        Colores de sintaxis del chat
  iconos.js          Íconos de los botones
  vista.js           Qué pantalla se ve, ventana flotante (con zoom en Chrome) y pantalla completa
  zoom.js            Zoom con doble toque, pellizco, rueda y botones
  registro.js        Registro de eventos y mediciones para «Copiar diagnóstico» (no guarda clave ni chat)
pruebas/prueba.mjs   Prueba automática con varios aparatos simulados
```

## Probar en tu compu

    npm install
    npm run dev

Necesita un archivo `.dev.vars` con `ROOM_KEY=prueba`. Entra a http://localhost:8787/#prueba

## Prueba automática

Usa tu Google Chrome instalado. Cierra antes `npm run dev`.

    npm run prueba

Con `CAPTURAS=1` guarda imágenes en `pruebas/capturas`.

## Subirla (una sola vez)

Necesitas una cuenta gratis en https://dash.cloudflare.com

    npx wrangler login
    npm run deploy
    npx wrangler secret put ROOM_KEY

En el último comando escribe una clave larga. Al desplegar verás la dirección (termina en .workers.dev).
Enlace para compartir: `https://TU-DIRECCION/#TU-CLAVE`. Quien tenga ese enlace puede entrar.

### Respaldo TURN (recomendado con datos móviles o Starlink)

En el panel de Cloudflare: Realtime > TURN Server > crear una llave. Luego:

    npx wrangler secret put TURN_KEY_ID
    npx wrangler secret put TURN_KEY_API_TOKEN

## App de escritorio (Windows)

Carpeta `escritorio/`, en Rust con Tauri. Abre la misma sala publicada, así que las mejoras de la web llegan solas.
Agrega los clics y el cursor de quien mira sobre la pantalla real, atajos globales, avisos encima del editor y el icono junto al reloj.

```
src/main.rs       Arranque
src/sala.rs       La ventana: tamaño, permisos y qué páginas puede abrir
src/puente.rs     Lo único que la página puede pedirle a la app
src/lugar.rs      De un punto compartido al píxel real (varios monitores y escala de Windows)
src/capa/         Las marcas: dibujo, animación y ventanas transparentes
src/atajos.rs     Atajos globales, activos solo dentro de la sala
src/bandeja.rs    El icono junto al reloj
src/ajustes.rs    Preferencias guardadas en ajustes.json
src/prueba.rs     Comprobación en Windows real: sala-estudio.exe --probar informe.txt
```

GitHub la compila y publica el instalador en Releases cada vez que cambia `escritorio/`.
Para sacar una versión nueva, sube el número `version` en `escritorio/Cargo.toml`.
Si algún día cambia la dirección de la sala, actualízala en `src/sala.rs` y en `capabilities/sala.json`.

## Uso

- Laptop: entra normal y usa audífonos. Comparte solo la ventana del editor.
- Sin segundo monitor: pulsa «Flotante» sobre la pantalla de la otra y la ves encima de tu editor.
- Celular: entra como «solo pantalla». Toca dos veces para acercar o gíralo.
- «Señal mala» en Opciones baja la fluidez de lo que compartes para gastar menos.
- En Opciones verás si la conexión es directa o por TURN y si tu compu frena el video.
- Chat: Enter envía, Shift+Enter hace salto de línea. Puedes arrastrar o pegar archivos.
- Celular: en Opciones puedes instalarla como app, sin las barras del navegador.
- Chat: doble clic en un código lo copia; los largos tienen «Expandir». Arrastra el borde del chat para cambiar su tamaño.
- Arriba, «Tú» muestra tu propia señal de subida. Si algo falla, Opciones → «Copiar diagnóstico».
- Señalar: clic sobre la pantalla de la otra (en el celular, mantener presionado). Dos clics acercan.
- Al compartir: «Elegir zona» envía solo esa parte, «Pausar» congela lo que ven y «Encima del editor» deja el panel flotando.
- Pantalla completa: activa «No molestar» en Windows. Los avisos te siguen llegando por el panel flotante.
- Opciones → «Guardar apuntes» baja un .zip; descomprímelo dentro de tu bóveda de Obsidian.
- El chat aguanta recargar la página y se borra con «Salir de la sala».
