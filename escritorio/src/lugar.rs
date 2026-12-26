//! Traduce un punto de lo que se comparte (en fracciones) al píxel exacto de la pantalla real.
use serde::Deserialize;

/// Lo que la sala sabe de la pantalla compartida. La etiqueta la pone el navegador: `screen:0:0` o `window:1234:0`.
#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(default)]
pub struct Compartida {
    pub etiqueta: String,
    pub superficie: String,
    pub ancho: u32,
    pub alto: u32,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Caja {
    pub x: i32,
    pub y: i32,
    pub ancho: i32,
    pub alto: i32,
}
impl Caja {
    pub fn punto(&self, x: f64, y: f64) -> (f32, f32) {
        let f = |inicio: i32, largo: i32, n: f64| (inicio as f64 + n.clamp(0.0, 1.0) * largo as f64) as f32;
        (f(self.x, self.ancho, x), f(self.y, self.alto, y))
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Monitor {
    /// Posición en la lista de Windows, que es la que usa el navegador en la etiqueta
    pub indice: i64,
    pub caja: Caja,
    /// Sin la barra de tareas
    pub trabajo: Caja,
    /// 1.0 = 100 %, 1.25 = 125 %…
    pub escala: f32,
    pub principal: bool,
}

/// Número de monitor o de ventana que viene en la etiqueta.
fn numero(etiqueta: &str, tipo: &str) -> Option<i64> {
    let mut partes = etiqueta.split(':');
    (partes.next()? == tipo).then_some(())?;
    partes.next()?.parse().ok()
}

fn misma_forma(m: &Monitor, c: &Compartida) -> bool {
    if c.ancho == 0 || c.alto == 0 || m.caja.alto == 0 {
        return true; // sin medidas no se puede descartar
    }
    let (a, b) = (m.caja.ancho as f64 / m.caja.alto as f64, c.ancho as f64 / c.alto as f64);
    (a / b - 1.0).abs() < 0.02
}

/// El monitor de la etiqueta; si no cuadra, el único que tenga esa forma; si no, el principal.
pub fn elegir_monitor<'a>(monitores: &'a [Monitor], c: &Compartida) -> Option<&'a Monitor> {
    let por_etiqueta = numero(&c.etiqueta, "screen").and_then(|n| monitores.iter().find(|m| m.indice == n && misma_forma(m, c)));
    let mut parecidos = monitores.iter().filter(|m| misma_forma(m, c));
    let unico = parecidos.next().filter(|_| parecidos.next().is_none());
    por_etiqueta.or(unico).or_else(|| monitores.iter().find(|m| m.principal)).or(monitores.first())
}

/// Dónde está ahora lo que se comparte, y su escala. `None` si no se puede señalar encima (una pestaña o una ventana minimizada).
pub fn ubicar(c: &Compartida) -> Option<(Caja, f32)> {
    match c.superficie.as_str() {
        "monitor" => elegir_monitor(&sistema::monitores(), c).map(|m| (m.caja, m.escala)),
        "window" => sistema::ventana(numero(&c.etiqueta, "window")?),
        _ => None,
    }
}

pub use sistema::{monitor_del_mouse, monitores};

#[cfg(windows)]
mod sistema {
    use super::{Caja, Monitor};
    use std::mem::size_of;
    use windows::{
        core::{BOOL, PCWSTR},
        Win32::{
            Foundation::{HWND, LPARAM, POINT, RECT},
            Graphics::{
                Dwm::{DwmGetWindowAttribute, DWMWA_EXTENDED_FRAME_BOUNDS},
                Gdi::{
                    EnumDisplayDevicesW, EnumDisplayMonitors, GetMonitorInfoW, MonitorFromPoint, MonitorFromWindow, DISPLAY_DEVICEW,
                    DISPLAY_DEVICE_ACTIVE, HDC, HMONITOR, MONITORINFO, MONITORINFOEXW, MONITOR_DEFAULTTONEAREST,
                },
            },
            UI::{
                HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI},
                WindowsAndMessaging::{GetCursorPos, IsIconic, IsWindow, IsWindowVisible, MONITORINFOF_PRIMARY},
            },
        },
    };

    fn caja(r: RECT) -> Caja {
        Caja { x: r.left, y: r.top, ancho: r.right - r.left, alto: r.bottom - r.top }
    }

    fn escala(m: HMONITOR) -> f32 {
        let (mut x, mut y) = (96, 96);
        let _ = unsafe { GetDpiForMonitor(m, MDT_EFFECTIVE_DPI, &mut x, &mut y) };
        x as f32 / 96.0
    }

    /// Nombres de los monitores activos, con su posición en la lista de Windows.
    fn nombres() -> Vec<(i64, [u16; 32])> {
        let mut lista = Vec::new();
        for i in 0.. {
            let mut d = DISPLAY_DEVICEW { cb: size_of::<DISPLAY_DEVICEW>() as u32, ..Default::default() };
            if !unsafe { EnumDisplayDevicesW(PCWSTR::null(), i, &mut d, 0) }.as_bool() {
                break;
            }
            if d.StateFlags.contains(DISPLAY_DEVICE_ACTIVE) {
                lista.push((i as i64, d.DeviceName));
            }
        }
        lista
    }

    fn describir(m: HMONITOR, nombres: &[(i64, [u16; 32])]) -> Option<Monitor> {
        let mut info = MONITORINFOEXW::default();
        info.monitorInfo.cbSize = size_of::<MONITORINFOEXW>() as u32;
        if !unsafe { GetMonitorInfoW(m, &mut info as *mut _ as *mut MONITORINFO) }.as_bool() {
            return None;
        }
        Some(Monitor {
            indice: nombres.iter().find(|(_, n)| *n == info.szDevice).map_or(-1, |(i, _)| *i),
            caja: caja(info.monitorInfo.rcMonitor),
            trabajo: caja(info.monitorInfo.rcWork),
            escala: escala(m),
            principal: info.monitorInfo.dwFlags & MONITORINFOF_PRIMARY != 0,
        })
    }

    pub fn monitores() -> Vec<Monitor> {
        unsafe extern "system" fn anotar(m: HMONITOR, _: HDC, _: *mut RECT, lista: LPARAM) -> BOOL {
            (*(lista.0 as *mut Vec<HMONITOR>)).push(m);
            true.into()
        }
        let mut lista: Vec<HMONITOR> = Vec::new();
        let _ = unsafe { EnumDisplayMonitors(None, None, Some(anotar), LPARAM(&mut lista as *mut _ as isize)) };
        let nombres = nombres();
        lista.into_iter().filter_map(|m| describir(m, &nombres)).collect()
    }

    pub fn monitor_del_mouse() -> Option<Monitor> {
        let mut p = POINT::default();
        let _ = unsafe { GetCursorPos(&mut p) };
        describir(unsafe { MonitorFromPoint(p, MONITOR_DEFAULTTONEAREST) }, &[])
    }

    pub fn ventana(numero: i64) -> Option<(Caja, f32)> {
        let v = HWND(numero as isize as *mut _);
        unsafe {
            if !IsWindow(Some(v)).as_bool() || !IsWindowVisible(v).as_bool() || IsIconic(v).as_bool() {
                return None;
            }
            // Los bordes que se ven, sin la sombra: es lo mismo que captura el navegador
            let mut r = RECT::default();
            DwmGetWindowAttribute(v, DWMWA_EXTENDED_FRAME_BOUNDS, &mut r as *mut _ as *mut _, size_of::<RECT>() as u32).ok()?;
            Some((caja(r), escala(MonitorFromWindow(v, MONITOR_DEFAULTTONEAREST))))
        }
    }
}

/// Fuera de Windows solo existe para las pruebas: un monitor inventado.
#[cfg(not(windows))]
mod sistema {
    use super::{Caja, Monitor};

    pub fn monitores() -> Vec<Monitor> {
        let caja = Caja { x: 0, y: 0, ancho: 1920, alto: 1080 };
        vec![Monitor { indice: 0, caja, trabajo: caja, escala: 1.0, principal: true }]
    }
    pub fn monitor_del_mouse() -> Option<Monitor> {
        monitores().first().copied()
    }
    pub fn ventana(_: i64) -> Option<(Caja, f32)> {
        None
    }
}

#[cfg(test)]
mod pruebas {
    use super::*;

    fn monitor(indice: i64, x: i32, ancho: i32, alto: i32, principal: bool) -> Monitor {
        let caja = Caja { x, y: 0, ancho, alto };
        Monitor { indice, caja, trabajo: caja, escala: 1.25, principal }
    }
    fn pantalla(etiqueta: &str, ancho: u32, alto: u32) -> Compartida {
        Compartida { etiqueta: etiqueta.into(), superficie: "monitor".into(), ancho, alto }
    }

    #[test]
    fn el_punto_cae_en_el_pixel_exacto() {
        let c = Caja { x: -1920, y: 100, ancho: 1920, alto: 1200 };
        assert_eq!(c.punto(0.5, 0.25), (-960.0, 400.0));
        assert_eq!(c.punto(7.0, -3.0), (0.0, 100.0)); // nunca se sale
    }

    #[test]
    fn usa_el_monitor_de_la_etiqueta() {
        let m = [monitor(0, 0, 1920, 1080, true), monitor(2, 1920, 1920, 1080, false)];
        assert_eq!(elegir_monitor(&m, &pantalla("screen:2:0", 1920, 1080)).unwrap().indice, 2);
    }

    #[test]
    fn si_la_etiqueta_no_cuadra_busca_por_forma() {
        let m = [monitor(0, 0, 1920, 1200, true), monitor(1, 1920, 1920, 1080, false)];
        assert_eq!(elegir_monitor(&m, &pantalla("Pantalla 1", 1280, 720)).unwrap().indice, 1);
        assert_eq!(elegir_monitor(&m, &pantalla("screen:0:0", 1280, 720)).unwrap().indice, 1);
    }

    #[test]
    fn ante_la_duda_usa_el_principal() {
        let m = [monitor(0, 0, 1920, 1080, false), monitor(1, 1920, 2560, 1440, true)];
        assert_eq!(elegir_monitor(&m, &pantalla("", 1280, 720)).unwrap().indice, 1);
        assert!(elegir_monitor(&[], &pantalla("screen:0:0", 1, 1)).is_none());
    }

    #[test]
    fn lee_solo_etiquetas_validas() {
        assert_eq!(numero("window:1312340:0", "window"), Some(1312340));
        assert_eq!(numero("window:1312340:0", "screen"), None);
        assert_eq!(numero("screen:", "screen"), None);
        assert_eq!(ubicar(&Compartida { superficie: "browser".into(), ..Default::default() }), None);
    }
}
