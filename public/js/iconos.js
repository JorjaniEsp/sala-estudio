/** Íconos de línea propios: se ven iguales en Windows, Android y iPhone. */
const TRAZOS = {
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  micApagado: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3M4 4l16 16"/>',
  pantalla: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  pantallaParar: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4M10 8l4 4M14 8l-4 4"/>',
  captura: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/>',
  ajustes: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
  arriba: '<path d="M7 14l5-5 5 5"/>',
  maximizar: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  minimizar: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>',
  ajustar: '<rect x="4" y="6" width="16" height="12" rx="2"/><path d="M9 10l-2 2 2 2M15 10l2 2-2 2"/>',
  flotante: '<rect x="3" y="5" width="18" height="14" rx="2"/><rect x="12" y="11" width="7" height="6" rx="1"/>',
  menos: '<path d="M5 12h14"/>',
  mas: '<path d="M5 12h14M12 5v14"/>',
  cerrar: '<path d="M6 6l12 12M18 6L6 18"/>',
  enviar: '<path d="M4 12l16-8-6 16-2-7z"/>',
  adjuntar: '<path d="M20 11l-8 8a5 5 0 0 1-7-7l8-8a3.5 3.5 0 0 1 5 5l-8 8a2 2 0 0 1-3-3l7-7"/>',
  salir: '<path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10"/>',
  altavoz: '<path d="M4 10v4h4l5 4V6L8 10z"/><path d="M16 9a4 4 0 0 1 0 6"/>',
  listo: '<path d="M4 12l5 5L20 6"/>',
  mano: '<path d="M8 12V6a1.5 1.5 0 0 1 3 0v5M11 10V4.5a1.5 1.5 0 0 1 3 0V11M14 6.5a1.5 1.5 0 0 1 3 0V13M8 12l-1.5-1.5a1.5 1.5 0 0 0-2.300 2L8 18a6 6 0 0 0 9-5"/>',
  reloj: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>',
  repetir: '<path d="M4 12a8 8 0 0 1 14-5l2 2M20 4v5h-5M20 12a8 8 0 0 1-14 5l-2-2M4 20v-5h5"/>',
  reaccion: '<circle cx="12" cy="12" r="8.5"/><path d="M8.5 14a4 4 0 0 0 7 0M9 9.5v.5M15 9.5v.5"/>',
  pausa: '<path d="M8 5v14M16 5v14"/>',
  seguir: '<path d="M7 5l12 7-12 7z"/>',
  zona: '<path d="M7 3v14h14M3 7h14v14"/>',
  subir: '<path d="M12 15V4M7 9l5-5 5 5M5 20h14"/>',
};

export function icono(nombre) {
  return `<svg class="icono" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${TRAZOS[nombre] ?? ""}</svg>`;
}

/** Cambia el ícono de un botón sin tocar lo demás que tenga dentro (como un contador). */
export function ponerIcono(elemento, nombre) {
  elemento.querySelector(":scope > svg.icono")?.remove();
  elemento.insertAdjacentHTML("afterbegin", icono(nombre));
}

for (const el of document.querySelectorAll("[data-icono]")) ponerIcono(el, el.dataset.icono);
