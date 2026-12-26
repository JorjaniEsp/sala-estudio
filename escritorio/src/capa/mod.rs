//! La capa: marcas que se ven encima de cualquier programa, sin estorbar los clics y sin salir en lo que se comparte.
//! Vive en su propio hilo y duerme cuando no hay nada que mostrar.
pub mod dibujo;
pub mod escena;
#[cfg(windows)]
pub mod ventana;

use std::{sync::mpsc, time::Duration};

pub enum Orden {
    Cursor { id: String, nombre: String, punto: (f32, f32), escala: f32 },
    Fuera { id: String },
    Clic { id: String, nombre: String, punto: (f32, f32), escala: f32 },
    /// Con la misma clave, el aviso nuevo reemplaza al anterior. `esquina` es la de arriba a la derecha.
    Aviso { clave: &'static str, titulo: String, cuerpo: String, esquina: (i32, i32), escala: f32, dura: Duration },
    Limpiar,
}

pub struct Capa {
    buzon: mpsc::Sender<Orden>,
    #[cfg(windows)]
    hilo: u32,
}

impl Capa {
    pub fn pedir(&self, orden: Orden) {
        let _ = self.buzon.send(orden);
        #[cfg(windows)]
        ventana::despertar(self.hilo);
    }

    #[cfg(windows)]
    pub fn iniciar() -> Self {
        let (buzon, pedidos) = mpsc::channel();
        let (avisa, espera) = mpsc::channel();
        std::thread::Builder::new().name("capa".into()).spawn(move || ventana::atender(pedidos, avisa)).expect("no se pudo crear la capa");
        Self { buzon, hilo: espera.recv().unwrap_or(0) }
    }

    /// Fuera de Windows (solo pruebas) los pedidos se descartan.
    #[cfg(not(windows))]
    pub fn iniciar() -> Self {
        Self { buzon: mpsc::channel().0 }
    }
}
