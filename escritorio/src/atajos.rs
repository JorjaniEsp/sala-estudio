//! Atajos que funcionan desde cualquier programa. Solo están activos dentro de la sala, para no quitárselos a tu editor.
use crate::{puente, sala, App};
use tauri::{AppHandle, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

pub fn activar(app: &AppHandle) {
    let datos = app.state::<App>();
    // Se vuelven a leer del archivo: así un cambio vale desde la próxima vez que entras
    match crate::ajustes::leer(app) {
        Some(a) => datos.ajustes.lock().unwrap().atajos = a.atajos,
        None => {
            datos.registro.lock().unwrap().push("ajustes.json está mal escrito: siguen los atajos anteriores".into());
            puente::confirmar(app, "atajo", "Revisa ajustes.json: tiene un error");
        }
    }
    let atajos = datos.ajustes.lock().unwrap().atajos.clone();
    poner(app, &atajos.silenciar, |app| sala::accion(app, "silenciar"));
    poner(app, &atajos.pausar, |app| sala::accion(app, "pausar"));
    poner(app, &atajos.sala, sala::alternar);
}

fn poner(app: &AppHandle, teclas: &str, hacer: fn(&AppHandle)) {
    if teclas.trim().is_empty() {
        return; // vacío = desactivado
    }
    let puesto = app.global_shortcut().on_shortcut(teclas, move |app, _, evento| {
        if evento.state == ShortcutState::Pressed {
            hacer(app);
        }
    });
    if let Err(e) = puesto {
        app.state::<App>().registro.lock().unwrap().push(format!("El atajo {teclas} no se pudo activar: {e}"));
        puente::confirmar(app, "atajo", &format!("{teclas} lo usa otro programa"));
    }
}

pub fn soltar(app: &AppHandle) {
    let _ = app.global_shortcut().unregister_all();
}
