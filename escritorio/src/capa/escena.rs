//! Qué marcas hay y cómo se mueven. No sabe nada de Windows: por eso se puede probar en cualquier parte.
use super::{
    dibujo::{self, Pluma},
    Orden,
};
use std::{
    collections::HashMap,
    time::{Duration, Instant},
};
use tiny_skia::Pixmap;

const CURSOR_QUIETO: Duration = Duration::from_secs(5);
const DURA_ONDA: Duration = Duration::from_millis(2600);
const DESVANECE: Duration = Duration::from_millis(220);
const APARECE: Duration = Duration::from_millis(120);
const SUAVIDAD: f32 = 0.035; // segundos: une los puntos que llegan cada 60 ms sin que se sienta atrasado
const MAX_AVISOS: usize = 3;

/// Una ventana diminuta y transparente donde se ve una marca.
pub trait Superficie {
    fn nueva() -> Self;
    /// La imagen solo viene cuando cambia; mover o desvanecer no obliga a redibujar.
    fn pintar(&mut self, pos: (i32, i32), alfa: u8, imagen: Option<&Pixmap>);
}

struct Cursor<S> {
    superficie: S,
    nombre: String,
    escala: f32,
    aqui: (f32, f32),
    meta: (f32, f32),
    visto: Instant,
    alfa: u8,
}
struct Onda<S> {
    superficie: S,
    id: String,
    nombre: Option<String>,
    escala: f32,
    origen: (i32, i32),
    inicio: Instant,
}
struct Aviso<S> {
    superficie: S,
    clave: &'static str,
    alto: i32,
    lugar: (i32, i32),
    separacion: i32,
    inicio: Instant,
    dura: Duration,
    pintado: Option<((i32, i32), u8)>,
}

/// Cuándo hace falta el siguiente cuadro.
#[derive(Debug, PartialEq)]
pub enum Siguiente {
    Ya,
    En(Duration),
    Nunca,
}

pub struct Escena<S> {
    pluma: Option<Pluma>,
    cursores: HashMap<String, Cursor<S>>,
    ondas: Vec<Onda<S>>,
    avisos: Vec<Aviso<S>>,
    ultimo: Instant,
}

fn opacidad(pasado: Duration, dura: Duration) -> u8 {
    let entra = pasado.as_secs_f32() / APARECE.as_secs_f32();
    let sale = dura.saturating_sub(pasado).as_secs_f32() / DESVANECE.as_secs_f32();
    (entra.min(sale).clamp(0.0, 1.0) * 255.0) as u8
}
fn esquina(p: (f32, f32), desde: (f32, f32)) -> (i32, i32) {
    ((p.0 - desde.0).round() as i32, (p.1 - desde.1).round() as i32)
}

impl<S: Superficie> Escena<S> {
    pub fn nueva(ahora: Instant) -> Self {
        Self { pluma: Pluma::nueva(), cursores: HashMap::new(), ondas: Vec::new(), avisos: Vec::new(), ultimo: ahora }
    }

    pub fn recibir(&mut self, orden: Orden, ahora: Instant) {
        match orden {
            Orden::Cursor { id, nombre, punto, escala } => self.mover_cursor(id, nombre, punto, escala, ahora),
            Orden::Fuera { id } => {
                self.cursores.remove(&id);
            }
            Orden::Clic { id, nombre, punto, escala } => {
                self.ondas.retain(|o| o.id != id); // la señal nueva reemplaza la anterior
                let nombre = (!self.cursores.contains_key(&id)).then_some(nombre); // si ya se ve su cursor, no repite el nombre
                let centro = dibujo::centro_onda(self.pluma.as_ref(), nombre.as_deref(), escala);
                self.ondas.push(Onda { superficie: S::nueva(), id, nombre, escala, origen: esquina(punto, centro), inicio: ahora });
            }
            Orden::Aviso { clave, titulo, cuerpo, esquina, escala, dura } => {
                if !clave.is_empty() {
                    self.avisos.retain(|a| a.clave != clave);
                }
                let img = dibujo::aviso(self.pluma.as_ref(), &titulo, &cuerpo, escala);
                let mut superficie = S::nueva();
                let lugar = (esquina.0 - img.width() as i32, esquina.1);
                superficie.pintar(lugar, 0, Some(&img));
                self.avisos.push(Aviso { superficie, clave, alto: img.height() as i32, lugar, separacion: (8.0 * escala) as i32, inicio: ahora, dura, pintado: None });
                let sobran = self.avisos.len().saturating_sub(MAX_AVISOS);
                self.avisos.drain(..sobran);
            }
            Orden::Limpiar => {
                self.cursores.clear();
                self.ondas.clear();
            }
        }
    }

    fn mover_cursor(&mut self, id: String, nombre: String, punto: (f32, f32), escala: f32, ahora: Instant) {
        if let Some(c) = self.cursores.get_mut(&id).filter(|c| c.nombre == nombre && c.escala == escala) {
            c.meta = punto;
            c.visto = ahora;
            return;
        }
        let mut superficie = S::nueva();
        let punta = (dibujo::PUNTA * escala, dibujo::PUNTA * escala);
        superficie.pintar(esquina(punto, punta), 255, Some(&dibujo::cursor(self.pluma.as_ref(), &nombre, escala)));
        self.cursores.insert(id, Cursor { superficie, nombre, escala, aqui: punto, meta: punto, visto: ahora, alfa: 255 });
    }

    /// Pinta el momento actual y dice cuándo volver.
    pub fn avanzar(&mut self, ahora: Instant) -> Siguiente {
        let paso = ahora.saturating_duration_since(self.ultimo).as_secs_f32().min(0.05);
        self.ultimo = ahora;
        let mut animando = false;
        let mut espera: Option<Duration> = None;
        let mut volver_en = |d: Duration| espera = Some(espera.map_or(d, |e| e.min(d)));

        self.cursores.retain(|_, c| {
            let quieto = ahora.saturating_duration_since(c.visto);
            if quieto >= CURSOR_QUIETO {
                return false;
            }
            let acerca = 1.0 - (-paso / SUAVIDAD).exp();
            let (dx, dy) = (c.meta.0 - c.aqui.0, c.meta.1 - c.aqui.1);
            let llego = dx.abs() < 0.5 && dy.abs() < 0.5;
            let queda = CURSOR_QUIETO - quieto;
            let alfa = (queda.as_secs_f32() / DESVANECE.as_secs_f32()).min(1.0) * 255.0;
            if !llego || alfa as u8 != c.alfa {
                c.aqui = if llego { c.meta } else { (c.aqui.0 + dx * acerca, c.aqui.1 + dy * acerca) };
                c.alfa = alfa as u8;
                c.superficie.pintar(esquina(c.aqui, (dibujo::PUNTA * c.escala, dibujo::PUNTA * c.escala)), c.alfa, None);
            }
            if llego && queda > DESVANECE { volver_en(queda - DESVANECE) } else { animando = true }
            true
        });

        let pluma = self.pluma.as_ref();
        self.ondas.retain_mut(|o| {
            let t = ahora.saturating_duration_since(o.inicio).as_secs_f32() / DURA_ONDA.as_secs_f32();
            if t >= 1.0 {
                return false;
            }
            o.superficie.pintar(o.origen, 255, Some(&dibujo::onda(pluma, o.nombre.as_deref(), o.escala, t)));
            animando = true;
            true
        });

        self.avisos.retain(|a| ahora.saturating_duration_since(a.inicio) < a.dura);
        let mut abajo = 0;
        for a in &mut self.avisos {
            let pasado = ahora.saturating_duration_since(a.inicio);
            let nuevo = ((a.lugar.0, a.lugar.1 + abajo), opacidad(pasado, a.dura));
            if a.pintado != Some(nuevo) {
                a.superficie.pintar(nuevo.0, nuevo.1, None);
                a.pintado = Some(nuevo);
            }
            abajo += a.alto + a.separacion;
            let queda = a.dura - pasado;
            if pasado > APARECE && queda > DESVANECE { volver_en(queda - DESVANECE) } else { animando = true }
        }

        match (animando, espera) {
            (true, _) => Siguiente::Ya,
            (_, Some(d)) => Siguiente::En(d),
            _ => Siguiente::Nunca,
        }
    }
}

#[cfg(test)]
mod pruebas {
    use super::*;
    use std::{cell::RefCell, rc::Rc};

    thread_local!(static VIVAS: RefCell<Vec<Rc<RefCell<Falsa>>>> = const { RefCell::new(Vec::new()) });
    #[derive(Default)]
    struct Falsa { pos: (i32, i32), alfa: u8, redibujos: usize, cerrada: bool }
    struct Espia(Rc<RefCell<Falsa>>);
    impl Superficie for Espia {
        fn nueva() -> Self {
            let f = Rc::<RefCell<Falsa>>::default();
            VIVAS.with(|v| v.borrow_mut().push(f.clone()));
            Self(f)
        }
        fn pintar(&mut self, pos: (i32, i32), alfa: u8, imagen: Option<&Pixmap>) {
            let mut f = self.0.borrow_mut();
            (f.pos, f.alfa) = (pos, alfa);
            f.redibujos += imagen.is_some() as usize;
        }
    }
    impl Drop for Espia {
        fn drop(&mut self) { self.0.borrow_mut().cerrada = true; }
    }
    fn ventana(i: usize) -> Rc<RefCell<Falsa>> { VIVAS.with(|v| v.borrow()[i].clone()) }
    fn ms(n: u64) -> Duration { Duration::from_millis(n) }
    fn cursor(x: f32) -> Orden { Orden::Cursor { id: "a".into(), nombre: "Angely".into(), punto: (x, 100.0), escala: 1.0 } }
    fn correr(e: &mut Escena<Espia>, desde: Instant, hasta: u64) -> Siguiente {
        let mut s = Siguiente::Nunca;
        for t in (0..=hasta).step_by(16) { s = e.avanzar(desde + ms(t)); }
        s
    }

    #[test]
    fn el_cursor_llega_al_punto_y_luego_descansa() {
        let t0 = Instant::now();
        let mut e = Escena::<Espia>::nueva(t0);
        e.recibir(cursor(10.0), t0);
        e.recibir(cursor(500.0), t0);
        assert_eq!(e.avanzar(t0 + ms(16)), Siguiente::Ya);
        let s = correr(&mut e, t0 + ms(16), 500);
        assert_eq!(ventana(0).borrow().pos, (497, 97)); // la punta, no la esquina, cae en (500, 100)
        assert!(matches!(s, Siguiente::En(_)), "quieto no gasta procesador: {s:?}");
        assert_eq!(ventana(0).borrow().redibujos, 1, "moverse no redibuja");
        assert_eq!(correr(&mut e, t0 + ms(4700), 400), Siguiente::Nunca);
        assert!(ventana(0).borrow().cerrada);
    }

    #[test]
    fn la_onda_termina_sola_y_la_nueva_reemplaza() {
        let t0 = Instant::now();
        let mut e = Escena::<Espia>::nueva(t0);
        let clic = |x| Orden::Clic { id: "a".into(), nombre: "Angely".into(), punto: (x, 300.0), escala: 1.0 };
        e.recibir(clic(300.0), t0);
        e.recibir(clic(700.0), t0 + ms(100));
        assert!(ventana(0).borrow().cerrada);
        assert_eq!(e.avanzar(t0 + ms(120)), Siguiente::Ya);
        assert_eq!(correr(&mut e, t0 + ms(2600), 200), Siguiente::Nunca);
        assert!(ventana(1).borrow().cerrada);
    }

    #[test]
    fn los_avisos_se_apilan_y_los_repetidos_se_reemplazan() {
        let t0 = Instant::now();
        let mut e = Escena::<Espia>::nueva(t0);
        let aviso = |clave, titulo: &str| Orden::Aviso { clave, titulo: titulo.into(), cuerpo: String::new(), esquina: (1900, 20), escala: 1.0, dura: ms(1500) };
        e.recibir(aviso("", "Angely"), t0);
        e.recibir(aviso("mic", "Micrófono apagado"), t0);
        e.recibir(aviso("mic", "Micrófono encendido"), t0);
        correr(&mut e, t0, 300);
        assert!(ventana(1).borrow().cerrada);
        let (a, b) = (ventana(0).borrow().pos, ventana(2).borrow().pos);
        assert!(b.1 > a.1, "uno debajo del otro");
        assert_eq!(ventana(2).borrow().alfa, 255);
        assert!(a.0 < 1900);
        for _ in 0..5 { e.recibir(aviso("", "otro"), t0 + ms(300)); }
        assert_eq!(e.avisos.len(), MAX_AVISOS);
    }

    #[test]
    fn dejar_de_compartir_borra_las_marcas_pero_no_los_avisos() {
        let t0 = Instant::now();
        let mut e = Escena::<Espia>::nueva(t0);
        e.recibir(cursor(10.0), t0);
        e.recibir(Orden::Aviso { clave: "", titulo: "hola".into(), cuerpo: String::new(), esquina: (500, 0), escala: 1.0, dura: ms(1500) }, t0);
        e.recibir(Orden::Limpiar, t0);
        assert!(ventana(0).borrow().cerrada && !ventana(1).borrow().cerrada);
    }
}
