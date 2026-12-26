//! El icono junto al reloj: muestra si tu micrófono está abierto y da los controles a mano.
use crate::{ajustes, sala, App};
use tauri::{
    image::Image,
    menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, Wry,
};
use tiny_skia::{Color, FillRule, Paint, PathBuilder, Pixmap, PixmapPaint, Transform};

const VERSIONES: &str = "https://github.com/JorjaniEsp/sala-estudio/releases";
const LADO: u32 = 32;

struct Bandeja {
    icono: TrayIcon,
    silenciar: MenuItem<Wry>,
    pausar: MenuItem<Wry>,
}

pub fn poner(app: &AppHandle) -> tauri::Result<()> {
    let a = app.state::<App>().ajustes.lock().unwrap().clone();
    let opcion = |id: &str, texto: &str, si: bool| CheckMenuItem::with_id(app, id, texto, true, si, None::<&str>);
    let boton = |id: &str, texto: &str, activo: bool| MenuItem::with_id(app, id, texto, activo, None::<&str>);
    let raya = || PredefinedMenuItem::separator(app);

    let silenciar = boton("silenciar", "Silenciar micrófono", false)?;
    let pausar = boton("pausar", "Pausar mi pantalla", false)?;
    let clics = opcion("clics", "Ver clics y cursor sobre mi pantalla", a.mostrar_clics)?;
    let ocultar = opcion("ocultar", "Ocultar la sala de lo que comparto", a.ocultar_al_compartir)?;
    let encima = opcion("encima", "Sala siempre encima", a.siempre_encima)?;
    let menu = Menu::with_items(app, &[
        &boton("abrir", "Abrir la sala", true)?,
        &silenciar,
        &pausar,
        &raya()?,
        &clics,
        &ocultar,
        &encima,
        &raya()?,
        &boton("atajos", "Cambiar atajos…", true)?,
        &boton("versiones", &format!("Buscar versión nueva (tienes la {})", app.package_info().version), true)?,
        &raya()?,
        &boton("cerrar", "Cerrar", true)?,
    ])?;

    let icono = TrayIconBuilder::with_id("sala")
        .icon(dibujar(None))
        .tooltip("Sala de estudio")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|icono, evento| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = evento {
                sala::mostrar(icono.app_handle());
            }
        })
        .on_menu_event(move |app, evento| {
            let marcada = |o: &CheckMenuItem<Wry>| o.is_checked().unwrap_or(true);
            match evento.id().as_ref() {
                "abrir" => sala::mostrar(app),
                "silenciar" => sala::accion(app, "silenciar"),
                "pausar" => sala::accion(app, "pausar"),
                "clics" => cambiar(app, |a| a.mostrar_clics = marcada(&clics)),
                "ocultar" => cambiar(app, |a| a.ocultar_al_compartir = marcada(&ocultar)),
                "encima" => cambiar(app, |a| a.siempre_encima = marcada(&encima)),
                "atajos" => abrir_ajustes(app),
                "versiones" => drop(open::that_detached(VERSIONES)),
                "cerrar" => sala::cerrar(app),
                _ => {}
            }
        })
        .build(app)?;
    app.manage(Bandeja { icono, silenciar, pausar });
    Ok(())
}

fn cambiar(app: &AppHandle, cambio: impl FnOnce(&mut ajustes::Ajustes)) {
    let datos = app.state::<App>();
    let copia = {
        let mut a = datos.ajustes.lock().unwrap();
        cambio(&mut a);
        a.clone()
    };
    if !copia.mostrar_clics {
        datos.capa.pedir(crate::capa::Orden::Limpiar);
    }
    sala::aplicar_ajustes(app, &copia);
    ajustes::guardar(app, &copia);
}

fn abrir_ajustes(app: &AppHandle) {
    ajustes::guardar(app, &app.state::<App>().ajustes.lock().unwrap());
    if let Some(ruta) = ajustes::ruta(app) {
        let _ = std::process::Command::new("notepad").arg(ruta).spawn();
    }
}

pub fn actualizar(app: &AppHandle) {
    let Some(b) = app.try_state::<Bandeja>() else { return };
    let e = app.state::<App>().estado.lock().unwrap().clone();
    let mic = e.microfono.filter(|_| e.en_sala);
    let _ = b.silenciar.set_enabled(mic.is_some());
    let _ = b.silenciar.set_text(if mic == Some(false) { "Activar micrófono" } else { "Silenciar micrófono" });
    let _ = b.pausar.set_enabled(e.comparte.is_some());
    let _ = b.pausar.set_text(if e.pausada { "Reanudar mi pantalla" } else { "Pausar mi pantalla" });
    let _ = b.icono.set_icon(Some(dibujar(mic)));
    let _ = b.icono.set_tooltip(Some(match mic {
        Some(true) => "Sala de estudio · te escuchan",
        Some(false) => "Sala de estudio · micrófono apagado",
        None => "Sala de estudio",
    }));
}

/// Punto verde: te escuchan. Punto rojo: micrófono apagado. Sin punto: fuera de la sala.
fn dibujar(mic: Option<bool>) -> Image<'static> {
    let grande = Pixmap::decode_png(include_bytes!("../icons/icono.png")).expect("icono");
    let mut img = Pixmap::new(LADO, LADO).unwrap();
    let k = LADO as f32 / grande.width() as f32;
    let suave = PixmapPaint { quality: tiny_skia::FilterQuality::Bicubic, ..Default::default() };
    img.draw_pixmap(0, 0, grande.as_ref(), &suave, Transform::from_scale(k, k), None);
    if let Some(si) = mic {
        let mut circulo = |r: f32, c: Color| {
            let mut p = Paint { anti_alias: true, ..Default::default() };
            p.set_color(c);
            img.fill_path(&PathBuilder::from_circle(23.0, 23.0, r).unwrap(), &p, FillRule::Winding, Transform::identity(), None);
        };
        circulo(9.0, Color::from_rgba8(0x0f, 0x12, 0x16, 255));
        circulo(6.5, if si { Color::from_rgba8(0x4a, 0xde, 0x80, 255) } else { Color::from_rgba8(0xf8, 0x71, 0x71, 255) });
    }
    let colores = img.pixels().iter().flat_map(|p| { let c = p.demultiply(); [c.red(), c.green(), c.blue(), c.alpha()] }).collect();
    Image::new_owned(colores, LADO, LADO)
}
