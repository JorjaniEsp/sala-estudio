//! La ventana de la sala. Abre la misma página de la web, así que las mejoras de la web llegan solas.
use crate::{
    ajustes::{Ajustes, Ventana},
    lugar,
    puente::{self, Estado},
    App,
};
use std::sync::Mutex;
use tauri::{
    webview::{NewWindowResponse, PageLoadEvent},
    AppHandle, Manager, PhysicalPosition, PhysicalSize, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
};

const SALA: &str = "https://sala-estudio.jor-estudio.workers.dev/";
const COMPACTA: (f64, f64) = (560.0, 350.0);
/// Los tres primeros son los que Tauri pone siempre. El resto evita que Windows frene la llamada cuando la sala queda tapada.
const MOTOR: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows";

/// Cómo estaba la ventana antes de hacerse pequeña.
#[derive(Default)]
pub struct Compacta(Mutex<Option<Ventana>>);

/// La sala publicada. Las pruebas pueden usar un servidor de la propia compu, y solo eso.
pub fn direccion() -> Url {
    let normal = Url::parse(SALA).unwrap();
    let Some(prueba) = std::env::var("SALA_PRUEBA").ok().and_then(|u| Url::parse(&u).ok()) else { return normal };
    if matches!(prueba.host_str(), Some("127.0.0.1" | "localhost")) { prueba } else { normal }
}

pub fn abrir(app: &AppHandle) -> tauri::Result<()> {
    let sala = direccion();
    let de_prueba = sala.as_str() != SALA;
    let mut motor = MOTOR.to_string();
    if de_prueba {
        let permiso = include_str!("../capabilities/sala.json").replace("https://sala-estudio.jor-estudio.workers.dev/*", &format!("{}/*", sala.origin().ascii_serialization())).replace("\"identifier\": \"sala\"", "\"identifier\": \"prueba\"");
        app.add_capability(permiso)?;
        motor += &std::env::var("SALA_PRUEBA_MOTOR").map(|m| format!(" {m}")).unwrap_or_default();
    }

    let inicio = serde_json::json!({ "version": app.package_info().version.to_string(), "url": sala.as_str() });
    let origen = sala.origin();
    let ajustes = app.state::<App>().ajustes.lock().unwrap().clone();
    let ventana = WebviewWindowBuilder::new(app, "sala", WebviewUrl::App("index.html".into()))
        .title("Sala de estudio")
        .initialization_script(format!("window.__SALA_APP__ = {inicio};"))
        .additional_browser_args(&motor)
        .inner_size(1180.0, 760.0)
        .min_inner_size(360.0, 230.0)
        .center()
        .background_color(tauri::window::Color(0x0f, 0x12, 0x16, 255))
        .content_protected(ajustes.ocultar_al_compartir)
        .always_on_top(ajustes.siempre_encima)
        .disable_drag_drop_handler() // los archivos se sueltan directo en el chat
        .visible(false)
        .on_navigation(move |url| {
            // La ventana solo muestra la sala; cualquier otro enlace va a tu navegador
            let propia = url.origin() == origen || url.host_str() == Some("tauri.localhost") || matches!(url.scheme(), "tauri" | "about" | "blob");
            if !propia { abrir_fuera(url) }
            propia
        })
        .on_new_window(|url, _| {
            abrir_fuera(&url);
            NewWindowResponse::Deny
        })
        .on_page_load(|ventana, carga| {
            // Al recargar, la sala empieza de cero: se sueltan los atajos y se borran las marcas
            if carga.event() == PageLoadEvent::Started {
                puente::aplicar(ventana.app_handle(), Estado::default());
            }
        })
        .build()?;

    if let Some(v) = ajustes.ventana.filter(se_ve) {
        colocar(&ventana, v);
    }
    #[cfg(windows)]
    dar_permisos(&ventana, sala);
    let copia = ventana.clone();
    ventana.on_window_event(move |evento| {
        if let WindowEvent::CloseRequested { .. } = evento { recordar(&copia) }
    });
    ventana.show()?;
    Ok(())
}

fn abrir_fuera(url: &Url) {
    if matches!(url.scheme(), "https" | "http" | "mailto") {
        let _ = open::that_detached(url.as_str());
    }
}

fn ventana(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window("sala")
}

pub fn al_frente(app: &AppHandle) -> bool {
    ventana(app).is_some_and(|v| v.is_focused().unwrap_or(false))
}

pub fn mostrar(app: &AppHandle) {
    let Some(v) = ventana(app) else { return };
    let _ = v.unminimize();
    let _ = v.show();
    let _ = v.set_focus();
}

/// Trae la sala, o la minimiza si ya la estabas viendo.
pub fn alternar(app: &AppHandle) {
    if al_frente(app) {
        let _ = ventana(app).map(|v| v.minimize());
    } else {
        mostrar(app);
    }
}

/// Le pide algo a la página, como si hubieras tocado el botón.
pub fn accion(app: &AppHandle, cual: &'static str) {
    if let Some(v) = ventana(app) {
        let _ = v.eval(format!("dispatchEvent(new CustomEvent('escritorio', {{ detail: '{cual}' }}))"));
    }
}

pub fn cerrar(app: &AppHandle) {
    if let Some(v) = ventana(app) { recordar(&v) }
    app.exit(0);
}

pub fn aplicar_ajustes(app: &AppHandle, a: &Ajustes) {
    let Some(v) = ventana(app) else { return };
    let pequena = app.state::<Compacta>().0.lock().unwrap().is_some();
    let _ = v.set_content_protected(a.ocultar_al_compartir);
    let _ = v.set_always_on_top(a.siempre_encima || pequena);
}

/* ---------- tamaño y lugar ---------- */

pub fn compactar(app: &AppHandle, si: bool) {
    let Some(v) = ventana(app) else { return };
    let guardada = app.state::<Compacta>();
    let mut antes = guardada.0.lock().unwrap();
    let fija = app.state::<App>().ajustes.lock().unwrap().siempre_encima;
    if si && antes.is_none() {
        *antes = medidas(&v);
        let _ = v.unmaximize();
        let Ok(Some(m)) = v.current_monitor() else { return };
        let (area, e) = (m.work_area(), m.scale_factor());
        let tam = PhysicalSize::new((COMPACTA.0 * e) as u32, (COMPACTA.1 * e) as u32);
        let margen = (24.0 * e) as i32;
        let _ = v.set_size(tam);
        let _ = v.set_position(PhysicalPosition::new(
            area.position.x + area.size.width as i32 - tam.width as i32 - margen,
            area.position.y + area.size.height as i32 - tam.height as i32 - margen * 2,
        ));
        let _ = v.set_always_on_top(true);
    } else if !si {
        if let Some(a) = antes.take() {
            let _ = v.set_always_on_top(fija);
            colocar(&v, a);
        }
    }
}

fn medidas(v: &WebviewWindow) -> Option<Ventana> {
    let maximizada = v.is_maximized().ok()?;
    let (p, t) = (v.outer_position().ok()?, v.inner_size().ok()?);
    Some(Ventana { x: p.x, y: p.y, ancho: t.width, alto: t.height, maximizada })
}

fn colocar(v: &WebviewWindow, a: Ventana) {
    if a.maximizada {
        let _ = v.maximize();
        return;
    }
    let _ = v.set_position(PhysicalPosition::new(a.x, a.y));
    let _ = v.set_size(PhysicalSize::new(a.ancho, a.alto));
}

/// ¿La barra de título cae en algún monitor? Si desconectaste uno, la ventana vuelve al centro.
fn se_ve(v: &Ventana) -> bool {
    let (x, y) = (v.x + v.ancho as i32 / 2, v.y + 15);
    v.ancho >= 300 && v.alto >= 200 && lugar::monitores().iter().any(|m| {
        let c = m.trabajo;
        x >= c.x && x < c.x + c.ancho && y >= c.y && y < c.y + c.alto
    })
}

fn recordar(v: &WebviewWindow) {
    if v.is_minimized().unwrap_or(false) {
        return; // minimizada no tiene un lugar útil
    }
    let app = v.app_handle();
    let actual = app.state::<Compacta>().0.lock().unwrap().or_else(|| medidas(v));
    app.state::<App>().ajustes.lock().unwrap().ventana = actual;
}

/* ---------- permisos ---------- */

/// La sala usa el micrófono y el portapapeles sin preguntar cada vez. Ninguna otra página recibe permisos.
#[cfg(windows)]
fn dar_permisos(ventana: &WebviewWindow, sala: Url) {
    use webview2_com::{Microsoft::Web::WebView2::Win32::*, PermissionRequestedEventHandler};
    use windows::core::PWSTR;

    let _ = ventana.with_webview(move |vista| unsafe {
        let Ok(web) = vista.controller().CoreWebView2() else { return };
        let atender = PermissionRequestedEventHandler::create(Box::new(move |_, pedido| {
            let Some(pedido) = pedido else { return Ok(()) };
            let mut quien = PWSTR::null();
            pedido.Uri(&mut quien)?;
            let quien = webview2_com::take_pwstr(quien);
            let mut tipo = COREWEBVIEW2_PERMISSION_KIND::default();
            pedido.PermissionKind(&mut tipo)?;
            let es_sala = Url::parse(&quien).is_ok_and(|u| u.origin() == sala.origin());
            let hace_falta = [
                COREWEBVIEW2_PERMISSION_KIND_MICROPHONE,
                COREWEBVIEW2_PERMISSION_KIND_CLIPBOARD_READ,
                COREWEBVIEW2_PERMISSION_KIND_AUTOPLAY,
                COREWEBVIEW2_PERMISSION_KIND_MULTIPLE_AUTOMATIC_DOWNLOADS,
            ];
            if es_sala && hace_falta.contains(&tipo) {
                pedido.SetState(COREWEBVIEW2_PERMISSION_STATE_ALLOW)?;
            }
            Ok(())
        }));
        let mut registro = 0;
        let _ = web.add_PermissionRequested(&atender, &mut registro);
    });
}
