/** Arma un .zip sin comprimir: las capturas ya vienen comprimidas y el texto pesa muy poco. */
const TABLA = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});
function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = TABLA[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** archivos: [{ ruta, blob }] */
export async function crearZip(archivos, fecha = new Date()) {
  const hora = (fecha.getHours() << 11) | (fecha.getMinutes() << 5) | (fecha.getSeconds() >> 1);
  const dia = ((fecha.getFullYear() - 1980) << 9) | ((fecha.getMonth() + 1) << 5) | fecha.getDate();
  const partes = [], indice = [];
  let posicion = 0, tamIndice = 0;

  for (const { ruta, blob } of archivos) {
    const nombre = new TextEncoder().encode(ruta);
    const datos = new Uint8Array(await blob.arrayBuffer());
    // Campos que comparten la cabecera local y el índice (0x0800: nombres en UTF-8)
    const comunes = (v, i) => {
      v.setUint16(i, 20, true); v.setUint16(i + 2, 0x0800, true); v.setUint16(i + 4, 0, true);
      v.setUint16(i + 6, hora, true); v.setUint16(i + 8, dia, true); v.setUint32(i + 10, crc, true);
      v.setUint32(i + 14, datos.length, true); v.setUint32(i + 18, datos.length, true); v.setUint16(i + 22, nombre.length, true);
    };
    const crc = crc32(datos);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    comunes(local, 4);
    partes.push(local.buffer, nombre, datos);

    const entrada = new DataView(new ArrayBuffer(46));
    entrada.setUint32(0, 0x02014b50, true);
    entrada.setUint16(4, 20, true);
    comunes(entrada, 6);
    entrada.setUint32(42, posicion, true);
    indice.push(entrada.buffer, nombre);
    posicion += 30 + nombre.length + datos.length;
    tamIndice += 46 + nombre.length;
  }
  const fin = new DataView(new ArrayBuffer(22));
  fin.setUint32(0, 0x06054b50, true);
  fin.setUint16(8, archivos.length, true);
  fin.setUint16(10, archivos.length, true);
  fin.setUint32(12, tamIndice, true);
  fin.setUint32(16, posicion, true);
  return new Blob([...partes, ...indice, fin.buffer], { type: "application/zip" });
}
