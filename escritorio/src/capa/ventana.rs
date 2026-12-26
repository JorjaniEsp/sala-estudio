//! Ventanas transparentes de Windows, una por marca y del tamaño justo: mover una marca no obliga a repintar la pantalla.
use super::{
    escena::{Escena, Siguiente, Superficie},
    Orden,
};
use std::{
    sync::{mpsc, Mutex, Once},
    time::{Duration, Instant},
};
use tiny_skia::Pixmap;
use windows::{
    core::w,
    Win32::{
        Foundation::{COLORREF, HWND, LPARAM, LRESULT, POINT, SIZE, WPARAM},
        Graphics::{
            Dwm::DwmFlush,
            Gdi::{
                CreateCompatibleDC, CreateDIBSection, DeleteDC, DeleteObject, SelectObject, AC_SRC_ALPHA, AC_SRC_OVER, BITMAPINFO, BITMAPINFOHEADER,
                BLENDFUNCTION, DIB_RGB_COLORS, HBITMAP, HDC, HGDIOBJ,
            },
        },
        System::{LibraryLoader::GetModuleHandleW, Threading::{GetCurrentThreadId, INFINITE}},
        UI::{
            HiDpi::{SetThreadDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2},
            WindowsAndMessaging::*,
        },
    },
};

const CUADRO: Duration = Duration::from_millis(14); // unos 60 por segundo, aunque el monitor vaya a más
const DESPIERTA: u32 = WM_APP + 1;

/// Problemas que conviene ver en el diagnóstico.
pub static PROBLEMAS: Mutex<Vec<String>> = Mutex::new(Vec::new());

pub struct Ventana {
    hwnd: HWND,
    dc: HDC,
    imagen: Option<(HBITMAP, HGDIOBJ)>,
    tamano: SIZE,
}
impl Ventana {
    pub fn hwnd(&self) -> HWND {
        self.hwnd
    }

    /// Copia el dibujo a la memoria de video. Windows usa el orden azul, verde, rojo.
    fn cargar(&mut self, img: &Pixmap) {
        let (w, h) = (img.width() as i32, img.height() as i32);
        let info = BITMAPINFO {
            // Alto negativo: la primera fila es la de arriba
            bmiHeader: BITMAPINFOHEADER { biSize: size_of::<BITMAPINFOHEADER>() as u32, biWidth: w, biHeight: -h, biPlanes: 1, biBitCount: 32, ..Default::default() },
            ..Default::default()
        };
        let mut memoria = std::ptr::null_mut();
        unsafe {
            let Ok(nuevo) = CreateDIBSection(Some(self.dc), &info, DIB_RGB_COLORS, &mut memoria, None, 0) else { return };
            let destino = std::slice::from_raw_parts_mut(memoria as *mut u8, img.data().len());
            for (d, o) in destino.chunks_exact_mut(4).zip(img.data().chunks_exact(4)) {
                d.copy_from_slice(&[o[2], o[1], o[0], o[3]]);
            }
            self.soltar_imagen();
            self.imagen = Some((nuevo, SelectObject(self.dc, nuevo.into())));
        }
        self.tamano = SIZE { cx: w, cy: h };
    }
    fn soltar_imagen(&mut self) {
        if let Some((bitmap, anterior)) = self.imagen.take() {
            unsafe {
                SelectObject(self.dc, anterior);
                let _ = DeleteObject(bitmap.into());
            }
        }
    }
}

impl Superficie for Ventana {
    fn nueva() -> Self {
        static CLASE: Once = Once::new();
        unsafe {
            let modulo = GetModuleHandleW(None).unwrap_or_default();
            CLASE.call_once(|| {
                RegisterClassW(&WNDCLASSW { lpfnWndProc: Some(atender_ventana), hInstance: modulo.into(), lpszClassName: w!("SalaEstudioCapa"), ..Default::default() });
            });
            // Transparente a los clics, siempre encima, sin foco y sin botón en la barra de tareas
            let estilo = WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE;
            let hwnd = CreateWindowExW(estilo, w!("SalaEstudioCapa"), w!(""), WS_POPUP, 0, 0, 1, 1, None, None, Some(modulo.into()), None).unwrap_or_default();
            // Se ve en el monitor, pero no en lo que se comparte
            if let Err(e) = SetWindowDisplayAffinity(hwnd, WDA_EXCLUDEFROMCAPTURE) {
                let mut p = PROBLEMAS.lock().unwrap();
                if p.is_empty() {
                    p.push(format!("Las marcas saldrán en lo que compartes: {}", e.message()));
                }
            }
            Self { hwnd, dc: CreateCompatibleDC(None), imagen: None, tamano: SIZE::default() }
        }
    }

    fn pintar(&mut self, (x, y): (i32, i32), alfa: u8, imagen: Option<&Pixmap>) {
        let primera = self.imagen.is_none();
        if let Some(img) = imagen {
            self.cargar(img);
        }
        let mezcla = BLENDFUNCTION { BlendOp: AC_SRC_OVER as u8, SourceConstantAlpha: alfa, AlphaFormat: AC_SRC_ALPHA as u8, ..Default::default() };
        unsafe {
            let _ = UpdateLayeredWindow(self.hwnd, None, Some(&POINT { x, y }), Some(&self.tamano), Some(self.dc), Some(&POINT::default()), COLORREF(0), Some(&mezcla), ULW_ALPHA);
            if primera {
                let _ = SetWindowPos(self.hwnd, Some(HWND_TOPMOST), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW);
            }
        }
    }
}
impl Drop for Ventana {
    fn drop(&mut self) {
        self.soltar_imagen();
        unsafe {
            let _ = DeleteDC(self.dc);
            let _ = DestroyWindow(self.hwnd);
        }
    }
}

unsafe extern "system" fn atender_ventana(v: HWND, mensaje: u32, w: WPARAM, l: LPARAM) -> LRESULT {
    match mensaje {
        WM_NCHITTEST => LRESULT(HTTRANSPARENT as isize),
        WM_MOUSEACTIVATE => LRESULT(MA_NOACTIVATE as isize),
        _ => DefWindowProcW(v, mensaje, w, l),
    }
}

pub fn despertar(hilo: u32) {
    let _ = unsafe { PostThreadMessageW(hilo, DESPIERTA, WPARAM(0), LPARAM(0)) };
}

/// Medidas en píxeles reales también cuando Windows está al 125 % o 150 %.
pub fn pixeles_reales() {
    unsafe { SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2) };
}

/// El ciclo del hilo de la capa.
pub fn atender(pedidos: mpsc::Receiver<Orden>, avisa: mpsc::Sender<u32>) {
    pixeles_reales();
    let mut m = MSG::default();
    unsafe {
        let _ = PeekMessageW(&mut m, None, 0, 0, PM_NOREMOVE); // crea la cola de mensajes antes de que alguien escriba
        let _ = avisa.send(GetCurrentThreadId());
    }
    let mut escena = Escena::<Ventana>::nueva(Instant::now());
    loop {
        while unsafe { PeekMessageW(&mut m, None, 0, 0, PM_REMOVE) }.as_bool() {
            if m.message == WM_QUIT {
                return;
            }
            unsafe { DispatchMessageW(&m) };
        }
        loop {
            match pedidos.try_recv() {
                Ok(orden) => escena.recibir(orden, Instant::now()),
                Err(mpsc::TryRecvError::Empty) => break,
                Err(mpsc::TryRecvError::Disconnected) => return,
            }
        }
        let inicio = Instant::now();
        match escena.avanzar(inicio) {
            Siguiente::Ya => esperar_cuadro(inicio),
            Siguiente::En(d) => dormir(d.as_millis() as u32 + 1),
            Siguiente::Nunca => dormir(INFINITE),
        }
    }
}

fn dormir(ms: u32) {
    unsafe { MsgWaitForMultipleObjectsEx(None, ms, QS_ALLINPUT, MWMO_INPUTAVAILABLE) };
}
/// Va al ritmo del monitor; si Windows no lo informa, espera el tiempo que falte.
fn esperar_cuadro(inicio: Instant) {
    while inicio.elapsed() < CUADRO {
        let antes = Instant::now();
        if unsafe { DwmFlush() }.is_err() || antes.elapsed() < Duration::from_millis(1) {
            std::thread::sleep(CUADRO.saturating_sub(inicio.elapsed()));
        }
    }
}
