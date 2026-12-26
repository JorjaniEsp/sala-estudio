//! Preferencias que se guardan en la laptop, en `ajustes.json`.
use serde::{Deserialize, Serialize};
use std::{fs, path::PathBuf};
use tauri::{AppHandle, Manager};

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Atajos {
    pub silenciar: String,
    pub pausar: String,
    pub sala: String,
}
impl Default for Atajos {
    fn default() -> Self {
        Self { silenciar: "Ctrl+Shift+M".into(), pausar: "Ctrl+Alt+P".into(), sala: "Ctrl+Alt+A".into() }
    }
}

/// Lugar y tamaño de la ventana, en píxeles reales.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Ventana {
    pub x: i32,
    pub y: i32,
    pub ancho: u32,
    pub alto: u32,
    pub maximizada: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Ajustes {
    pub atajos: Atajos,
    pub mostrar_clics: bool,
    pub ocultar_al_compartir: bool,
    pub siempre_encima: bool,
    pub ventana: Option<Ventana>,
}
impl Default for Ajustes {
    fn default() -> Self {
        Self { atajos: Atajos::default(), mostrar_clics: true, ocultar_al_compartir: true, siempre_encima: false, ventana: None }
    }
}

pub fn ruta(app: &AppHandle) -> Option<PathBuf> {
    Some(app.path().app_config_dir().ok()?.join("ajustes.json"))
}

/// Sin archivo valen los valores normales; `None` es que el archivo quedó mal escrito.
pub fn leer(app: &AppHandle) -> Option<Ajustes> {
    match ruta(app).and_then(|r| fs::read_to_string(r).ok()) {
        Some(texto) => interpretar(&texto),
        None => Some(Ajustes::default()),
    }
}
fn interpretar(texto: &str) -> Option<Ajustes> {
    // El Bloc de notas puede guardar una marca invisible al inicio
    serde_json::from_str(texto.trim_start_matches('\u{feff}')).ok()
}

/// Los atajos solo se cambian en el archivo, así que se respeta lo que diga; si está mal escrito, no se toca.
pub fn guardar(app: &AppHandle, ajustes: &Ajustes) {
    let (Some(ruta), Some(escritos)) = (ruta(app), leer(app)) else { return };
    let ajustes = &Ajustes { atajos: escritos.atajos, ..ajustes.clone() };
    if let (Some(carpeta), Ok(texto)) = (ruta.parent(), serde_json::to_string_pretty(ajustes)) {
        let _ = fs::create_dir_all(carpeta);
        let _ = fs::write(ruta, texto);
    }
}

#[cfg(test)]
mod pruebas {
    use super::*;

    #[test]
    fn completa_lo_que_falte() {
        let a = interpretar("\u{feff}{\"atajos\":{\"silenciar\":\"Ctrl+F9\"}}").unwrap();
        assert_eq!(a.atajos.silenciar, "Ctrl+F9");
        assert_eq!(a.atajos.pausar, "Ctrl+Alt+P");
        assert!(a.mostrar_clics && a.ocultar_al_compartir);
    }

    #[test]
    fn un_archivo_roto_no_se_interpreta() {
        assert!(interpretar("{ atajos: ").is_none());
    }
}
