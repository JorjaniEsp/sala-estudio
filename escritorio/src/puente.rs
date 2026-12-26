//! Lo que la sala le puede pedir a la app. Son pocas cosas, y ninguna toca archivos ni programas.
use crate::{
    atajos, bandeja,
    capa::Orden,
    lugar::{self, Compartida},
    sala, App,
};
use serde::{Deserialize, Serialize};
use std::time::Duration;
use tauri::{AppHandle, Manager, State};

const MAX_NOMBRE: usize = 24;
const MAX_TEXTO: usize = 240;
const DURA_AVISO: Duration = Duration::from_secs(6);
const DURA_CONFIRMACION: Duration = Duration::from_millis(1700);

#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Estado {
    pub en_sala: bool,
    /// `None` si entró sin micrófono
    pub microfono: Option<bool>,
    pub comparte: Option<Compartida>,
    pub pausada: bool,
}

#[derive(Serialize)]
pub struct Info {
    version: String,
    atajos: crate::ajustes::Atajos,
}

#[tauri::command]
pub fn info(app: AppHandle, datos: State<App>) -> Info {
    Info { version: app.package_info().version.to_string(), atajos: datos.ajustes.lock().unwrap().atajos.clone() }
}

/// La sala avisa cada vez que algo cambia. Devuelve lo que la app quiera dejar en el diagnóstico.
#[tauri::command]
pub fn estado(app: AppHandle, datos: State<App>, estado: Estado) -> Vec<String> {
    aplicar(&app, estado);
    #[cfg(windows)]
    datos.registro.lock().unwrap().append(&mut crate::capa::ventana::PROBLEMAS.lock().unwrap());
    let pendientes = std::mem::take(&mut *datos.registro.lock().unwrap());
    pendientes
}

pub fn aplicar(app: &AppHandle, nuevo: Estado) {
    let datos = app.state::<App>();
    let viejo = std::mem::replace(&mut *datos.estado.lock().unwrap(), nuevo.clone());
    if viejo == nuevo {
        return;
    }
    if viejo.en_sala != nuevo.en_sala {
        if nuevo.en_sala { atajos::activar(app) } else { atajos::soltar(app) }
    }
    if nuevo.comparte != viejo.comparte {
        datos.capa.pedir(Orden::Limpiar);
    }
    // Si silencias o pausas desde el editor, lo confirma ahí mismo
    if viejo.en_sala && nuevo.en_sala && !sala::al_frente(app) {
        if let (Some(antes), Some(ahora)) = (viejo.microfono, nuevo.microfono) {
            if antes != ahora {
                confirmar(app, "mic", if ahora { "Micrófono encendido" } else { "Micrófono apagado" });
            }
        }
        if viejo.pausada != nuevo.pausada && nuevo.comparte.is_some() {
            confirmar(app, "pausa", if nuevo.pausada { "Pantalla en pausa" } else { "Pantalla en vivo" });
        }
    }
    bandeja::actualizar(app);
}

/// Marca un punto sobre la pantalla real. Devuelve si se pudo; si no, la sala lo muestra a su manera.
#[tauri::command]
pub fn clic(datos: State<App>, id: String, nombre: String, x: f64, y: f64) -> bool {
    let Some((punto, escala)) = ubicar(&datos, x, y) else { return false };
    datos.capa.pedir(Orden::Clic { id, nombre: corto(&nombre, MAX_NOMBRE), punto, escala });
    true
}

/// Sin punto, el cursor se quita.
#[tauri::command]
pub fn cursor(datos: State<App>, id: String, nombre: String, punto: Option<(f64, f64)>) {
    datos.capa.pedir(match punto.and_then(|(x, y)| ubicar(&datos, x, y)) {
        Some((punto, escala)) => Orden::Cursor { id, nombre: corto(&nombre, MAX_NOMBRE), punto, escala },
        None => Orden::Fuera { id },
    });
}

#[tauri::command]
pub fn avisar(app: AppHandle, titulo: String, cuerpo: String) {
    mostrar_aviso(&app, "", corto(&titulo, MAX_TEXTO), corto(&cuerpo, MAX_TEXTO), DURA_AVISO);
}

/// Ventana pequeña siempre encima, para mirar la otra pantalla mientras escribes.
#[tauri::command]
pub fn compacta(app: AppHandle, si: bool) {
    sala::compactar(&app, si);
}

pub fn confirmar(app: &AppHandle, clave: &'static str, texto: &str) {
    mostrar_aviso(app, clave, texto.into(), String::new(), DURA_CONFIRMACION);
}

/// Sale arriba a la derecha del monitor donde está tu mouse.
fn mostrar_aviso(app: &AppHandle, clave: &'static str, titulo: String, cuerpo: String, dura: Duration) {
    let Some(m) = lugar::monitor_del_mouse() else { return };
    let margen = (16.0 * m.escala) as i32;
    let esquina = (m.trabajo.x + m.trabajo.ancho - margen, m.trabajo.y + margen);
    app.state::<App>().capa.pedir(Orden::Aviso { clave, titulo, cuerpo, esquina, escala: m.escala, dura });
}

fn ubicar(datos: &App, x: f64, y: f64) -> Option<((f32, f32), f32)> {
    if !datos.ajustes.lock().unwrap().mostrar_clics || !x.is_finite() || !y.is_finite() {
        return None;
    }
    let comparte = datos.estado.lock().unwrap().comparte.clone()?;
    let (caja, escala) = lugar::ubicar(&comparte)?;
    Some((caja.punto(x, y), escala))
}

fn corto(texto: &str, max: usize) -> String {
    let limpio: String = texto.chars().filter(|c| !c.is_control() || c.is_whitespace()).collect();
    if limpio.chars().count() <= max { limpio } else { limpio.chars().take(max - 1).chain(['…']).collect() }
}

#[cfg(test)]
mod pruebas {
    use super::*;

    #[test]
    fn entiende_lo_que_manda_la_sala() {
        let e: Estado = serde_json::from_str(r#"{"enSala":true,"microfono":false,"comparte":{"etiqueta":"screen:0:0","superficie":"monitor","ancho":1920,"alto":1200},"pausada":false}"#).unwrap();
        assert!(e.en_sala && e.microfono == Some(false) && e.comparte.unwrap().alto == 1200);
        let e: Estado = serde_json::from_str(r#"{"enSala":true,"microfono":null,"comparte":null}"#).unwrap();
        assert!(e.microfono.is_none() && e.comparte.is_none());
    }

    #[test]
    fn recorta_textos_ajenos() {
        assert_eq!(corto("Angely\u{7}", 24), "Angely");
        assert_eq!(corto(&"ñ".repeat(50), 24).chars().count(), 24);
    }
}
