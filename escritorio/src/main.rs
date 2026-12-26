//! Sala de estudio para Windows: la misma sala de la web en su propia ventana, más lo que un navegador no puede hacer.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
#![cfg_attr(not(windows), allow(dead_code))] // fuera de Windows solo se compila para probar

mod ajustes;
mod atajos;
mod bandeja;
mod capa;
mod lugar;
#[cfg(windows)]
mod prueba;
mod puente;
mod sala;

use ajustes::Ajustes;
use std::sync::Mutex;
use tauri::{Manager, RunEvent};

/// Lo que comparten todas las partes de la app.
pub struct App {
    pub ajustes: Mutex<Ajustes>,
    pub estado: Mutex<puente::Estado>,
    pub registro: Mutex<Vec<String>>,
    pub capa: capa::Capa,
}

fn main() {
    #[cfg(windows)]
    if let Some(informe) = prueba::pedida() {
        std::process::exit(prueba::correr(&informe));
    }

    tauri::Builder::default()
        // Abrirla dos veces solo trae al frente la que ya está
        .plugin(tauri_plugin_single_instance::init(|app, _, _| sala::mostrar(app)))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .invoke_handler(tauri::generate_handler![puente::info, puente::estado, puente::clic, puente::cursor, puente::avisar, puente::compacta])
        .setup(|app| {
            let app = app.handle();
            app.manage(App {
                ajustes: Mutex::new(ajustes::leer(app).unwrap_or_default()),
                estado: Mutex::default(),
                registro: Mutex::default(),
                capa: capa::Capa::iniciar(),
            });
            app.manage(sala::Compacta::default());
            sala::abrir(app)?;
            bandeja::poner(app)?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("no se pudo abrir la app")
        .run(|app, evento| {
            if let RunEvent::Exit = evento {
                ajustes::guardar(app, &app.state::<App>().ajustes.lock().unwrap());
            }
        });
}
