//! `sala-estudio.exe --probar informe.txt`: comprueba la capa en un Windows real y escribe el resultado.
//! La usa GitHub antes de publicar el instalador.
use crate::{
    capa::{
        dibujo::{self, Pluma},
        escena::Superficie,
        ventana::{pixeles_reales, Ventana},
        Capa, Orden,
    },
    lugar::{self, Compartida},
};
use std::{thread::sleep, time::Duration};
use windows::{
    core::w,
    Win32::{
        Foundation::{HWND, POINT, RECT},
        Graphics::Gdi::{BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, GetDC, GetPixel, SelectObject, CAPTUREBLT, SRCCOPY},
        UI::WindowsAndMessaging::*,
    },
};

pub fn pedida() -> Option<String> {
    let mut a = std::env::args().skip(1);
    (a.next()? == "--probar").then(|| a.next().unwrap_or_else(|| "informe.txt".into()))
}

/// Color que ve una captura de pantalla en ese punto.
fn capturar(x: i32, y: i32) -> u32 {
    unsafe {
        let pantalla = GetDC(None);
        let dc = CreateCompatibleDC(Some(pantalla));
        SelectObject(dc, CreateCompatibleBitmap(pantalla, 1, 1).into());
        let _ = BitBlt(dc, 0, 0, 1, 1, Some(pantalla), x, y, SRCCOPY | CAPTUREBLT);
        GetPixel(dc, 0, 0).0
    }
}

fn respirar(ms: u64) {
    let mut m = MSG::default();
    for _ in 0..ms / 10 {
        while unsafe { PeekMessageW(&mut m, None, 0, 0, PM_REMOVE) }.as_bool() {
            unsafe { DispatchMessageW(&m) };
        }
        sleep(Duration::from_millis(10));
    }
}

pub fn correr(ruta: &str) -> i32 {
    pixeles_reales();
    let mut lineas = Vec::new();
    let mut fallas = 0;
    let mut revisa = |nombre: &str, ok: bool, grave: bool, detalle: String| {
        lineas.push(format!("{} {nombre} — {detalle}", if ok { "✓" } else if grave { "✗" } else { "!" }));
        fallas += (!ok && grave) as i32;
    };

    let monitores = lugar::monitores();
    let m = monitores.iter().find(|m| m.principal).copied();
    revisa("Encuentra el monitor principal", m.is_some(), true, format!("{monitores:?}"));
    let pluma = Pluma::nueva();
    revisa("Encuentra las letras de Windows", pluma.is_some(), false, String::new());

    let c = Compartida { etiqueta: format!("screen:{}:0", m.map_or(0, |m| m.indice)), superficie: "monitor".into(), ancho: 0, alto: 0 };
    if let Some((caja, escala)) = lugar::ubicar(&c) {
        let (x, y) = caja.punto(0.4, 0.4);
        let debajo = unsafe { WindowFromPoint(POINT { x: x as i32, y: y as i32 }) };
        let color = capturar(x as i32, y as i32);

        let mut v = Ventana::nueva();
        let centro = dibujo::centro_onda(pluma.as_ref(), None, escala);
        v.pintar(((x - centro.0).round() as i32, (y - centro.1).round() as i32), 255, Some(&dibujo::onda(pluma.as_ref(), None, escala, 0.3)));
        respirar(300);

        let mut r = RECT::default();
        let _ = unsafe { GetWindowRect(v.hwnd(), &mut r) };
        let medio = ((r.left + r.right) as f32 / 2.0, (r.top + r.bottom) as f32 / 2.0);
        revisa("La marca queda centrada en el punto", (medio.0 - x).abs() <= 1.0 && (medio.1 - y).abs() <= 1.0, true, format!("quería {x},{y} · quedó {medio:?} · escala {escala}"));
        let ahora = unsafe { WindowFromPoint(POINT { x: x as i32, y: y as i32 }) };
        revisa("Los clics la atraviesan", ahora != v.hwnd() && ahora == debajo, true, format!("{debajo:?} → {ahora:?}"));
        let estilo = unsafe { GetWindowLongW(v.hwnd(), GWL_EXSTYLE) } as u32;
        revisa("Queda encima de todo y sin foco", estilo & WS_EX_TOPMOST.0 != 0 && unsafe { GetForegroundWindow() } != v.hwnd(), true, format!("{estilo:#x}"));

        let mut afinidad = 0;
        let _ = unsafe { GetWindowDisplayAffinity(v.hwnd(), &mut afinidad) };
        let visto = capturar(x as i32, y as i32);
        revisa("No sale en las capturas", afinidad == WDA_EXCLUDEFROMCAPTURE.0 && visto == color, false, format!("afinidad {afinidad:#x} · antes {color:#x} · con la marca {visto:#x}"));
        let _ = unsafe { SetWindowDisplayAffinity(v.hwnd(), WDA_NONE) };
        respirar(200);
        let visto = capturar(x as i32, y as i32);
        revisa("Se dibuja del color correcto", visto == 0x8a5cff, false, format!("{visto:#x}"));
        drop(v);

        // Las ventanas de la capa completa: aparecen, siguen al cursor y se van
        let capa = Capa::iniciar();
        let marca = || unsafe { FindWindowW(w!("SalaEstudioCapa"), None) }.unwrap_or(HWND::default());
        for i in 0..30 {
            capa.pedir(Orden::Cursor { id: "a".into(), nombre: "Prueba".into(), punto: (x + i as f32 * 5.0, y), escala });
            sleep(Duration::from_millis(16));
        }
        sleep(Duration::from_millis(400));
        let _ = unsafe { GetWindowRect(marca(), &mut r) };
        let punta = (r.left as f32 + dibujo::PUNTA * escala, r.top as f32 + dibujo::PUNTA * escala);
        revisa("El cursor llega a su lugar", (punta.0 - x - 145.0).abs() <= 1.0 && (punta.1 - y).abs() <= 1.0, true, format!("{punta:?}"));
        capa.pedir(Orden::Limpiar);
        sleep(Duration::from_millis(200));
        revisa("Al dejar de compartir no queda nada", marca().is_invalid(), true, String::new());
    } else {
        revisa("Ubica lo que se comparte", false, true, String::new());
    }

    lineas.push(if fallas == 0 { "La capa funciona".into() } else { format!("{fallas} falla(s)") });
    let _ = std::fs::write(ruta, lineas.join("\n"));
    (fallas > 0) as i32
}
