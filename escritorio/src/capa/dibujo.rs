//! Dibuja las marcas (cursor, onda y avisos) como imágenes pequeñas con transparencia.
use fontdue::{Font, FontSettings};
use tiny_skia::{Color, FillRule, Paint, Path, PathBuilder, Pixmap, Stroke, Transform};

const ROSA: [u8; 3] = [0xff, 0x5c, 0x8a];
const ROSA_OSCURO: [u8; 3] = [0x2b, 0x05, 0x12];
const FONDO: [u8; 3] = [0x17, 0x1b, 0x21];
const BORDE: [u8; 3] = [0x3a, 0x42, 0x50];
const TEXTO: [u8; 3] = [0xe8, 0xea, 0xed];
const SUAVE: [u8; 3] = [0xb4, 0xbc, 0xca];

const ANCHO_AVISO: f32 = 320.0;
const LINEAS_AVISO: usize = 3;
/// Lado de la imagen de la onda, antes de aplicar la escala.
const LADO_ONDA: f32 = 96.0;

pub struct Pluma {
    normal: Font,
    fuerte: Font,
}

fn cargar(rutas: &[&str]) -> Option<Font> {
    rutas.iter().find_map(|r| Font::from_bytes(std::fs::read(r).ok()?, FontSettings::default()).ok())
}

impl Pluma {
    /// Usa las letras de Windows; si faltan, no hay texto pero las marcas siguen saliendo.
    pub fn nueva() -> Option<Self> {
        let normal = cargar(&[r"C:\Windows\Fonts\segoeui.ttf", r"C:\Windows\Fonts\arial.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"])?;
        let fuerte = cargar(&[r"C:\Windows\Fonts\seguisb.ttf", r"C:\Windows\Fonts\arialbd.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"]).unwrap_or_else(|| normal.clone());
        Some(Self { normal, fuerte })
    }
}

/// Mide un texto sin los símbolos que la letra no tenga (emojis, por ejemplo).
fn ancho(fuente: &Font, texto: &str, tam: f32) -> f32 {
    visibles(fuente, texto).map(|c| fuente.metrics(c, tam).advance_width).sum()
}
fn visibles<'a>(fuente: &'a Font, texto: &'a str) -> impl Iterator<Item = char> + 'a {
    texto.chars().filter(|c| fuente.lookup_glyph_index(*c) != 0)
}

fn escribir(img: &mut Pixmap, fuente: &Font, texto: &str, x: f32, base: f32, tam: f32, color: [u8; 3]) {
    let (w, h) = (img.width() as i32, img.height() as i32);
    let mut cursor = x;
    for c in visibles(fuente, texto) {
        let (m, tinta) = fuente.rasterize(c, tam);
        let ox = (cursor + m.xmin as f32).round() as i32;
        let oy = (base - m.height as f32 - m.ymin as f32).round() as i32;
        for (i, &a) in tinta.iter().enumerate() {
            let (px, py) = (ox + (i % m.width) as i32, oy + (i / m.width) as i32);
            if a > 0 && px >= 0 && py >= 0 && px < w && py < h {
                mezclar(&mut img.data_mut()[((py * w + px) * 4) as usize..][..4], color, a);
            }
        }
        cursor += m.advance_width;
    }
}
/// Pone un color encima de un píxel que ya tiene su transparencia multiplicada.
fn mezclar(pixel: &mut [u8], color: [u8; 3], a: u8) {
    let a = a as u32;
    for i in 0..4 {
        let nuevo = if i < 3 { color[i] as u32 } else { 255 };
        pixel[i] = ((nuevo * a + pixel[i] as u32 * (255 - a) + 127) / 255) as u8;
    }
}

fn pintura(c: [u8; 3], a: f32) -> Paint<'static> {
    let mut p = Paint { anti_alias: true, ..Default::default() };
    p.set_color(Color::from_rgba(c[0] as f32 / 255.0, c[1] as f32 / 255.0, c[2] as f32 / 255.0, a.clamp(0.0, 1.0)).unwrap());
    p
}
fn rellenar(img: &mut Pixmap, forma: &Path, color: [u8; 3], a: f32) {
    img.fill_path(forma, &pintura(color, a), FillRule::Winding, Transform::identity(), None);
}
fn contornar(img: &mut Pixmap, forma: &Path, color: [u8; 3], a: f32, grosor: f32) {
    img.stroke_path(forma, &pintura(color, a), &Stroke { width: grosor, line_join: tiny_skia::LineJoin::Round, ..Default::default() }, Transform::identity(), None);
}

fn redondeado(x: f32, y: f32, w: f32, h: f32, r: f32) -> Path {
    let k = r * 0.4477; // lo que falta para que una curva parezca un cuarto de círculo
    let (d, b) = (x + w, y + h);
    let mut p = PathBuilder::new();
    p.move_to(x + r, y);
    p.line_to(d - r, y);
    p.cubic_to(d - k, y, d, y + k, d, y + r);
    p.line_to(d, b - r);
    p.cubic_to(d, b - k, d - k, b, d - r, b);
    p.line_to(x + r, b);
    p.cubic_to(x + k, b, x, b - k, x, b - r);
    p.line_to(x, y + r);
    p.cubic_to(x, y + k, x + k, y, x + r, y);
    p.close();
    p.finish().unwrap()
}

fn lienzo(w: f32, h: f32) -> Pixmap {
    Pixmap::new(w.ceil().max(1.0) as u32, h.ceil().max(1.0) as u32).unwrap()
}

/// Etiqueta rosada con un nombre. Devuelve su tamaño.
fn etiqueta(pluma: Option<&Pluma>, nombre: &str, e: f32) -> Option<(f32, f32)> {
    let p = pluma?;
    let w = ancho(&p.fuerte, nombre, 12.5 * e);
    (w > 0.0).then_some((w + 14.0 * e, 21.0 * e))
}
fn poner_etiqueta(img: &mut Pixmap, pluma: Option<&Pluma>, nombre: &str, x: f32, y: f32, e: f32) {
    let (Some(p), Some((w, h))) = (pluma, etiqueta(pluma, nombre, e)) else { return };
    rellenar(img, &redondeado(x, y, w, h, 7.0 * e), ROSA, 1.0);
    escribir(img, &p.fuerte, nombre, x + 7.0 * e, y + 15.0 * e, 12.5 * e, ROSA_OSCURO);
}

/// Flecha con el nombre de quien mira. La punta queda en `PUNTA * escala`.
pub const PUNTA: f32 = 3.0;
pub fn cursor(pluma: Option<&Pluma>, nombre: &str, e: f32) -> Pixmap {
    let (w, h) = etiqueta(pluma, nombre, e).unwrap_or_default();
    let mut img = lienzo(18.0 * e + w + 2.0, 21.0 * e + h.max(6.0 * e) + 2.0);
    let puntos = [(0.0, 0.0), (0.0, 17.5), (4.7, 13.6), (7.9, 20.6), (11.2, 19.1), (8.1, 12.3), (13.6, 12.0)];
    let mut p = PathBuilder::new();
    for (i, (x, y)) in puntos.iter().enumerate() {
        let (x, y) = ((x + PUNTA) * e, (y + PUNTA) * e);
        if i == 0 { p.move_to(x, y) } else { p.line_to(x, y) }
    }
    p.close();
    let flecha = p.finish().unwrap();
    contornar(&mut img, &flecha, [255; 3], 1.0, 3.4 * e);
    rellenar(&mut img, &flecha, ROSA, 1.0);
    poner_etiqueta(&mut img, pluma, nombre, 16.0 * e, 20.0 * e, e);
    img
}

/// Un cuadro de la onda; `t` va de 0 a 1. El punto señalado es el centro del cuadrado de arriba (ver `centro_onda`).
pub fn onda(pluma: Option<&Pluma>, nombre: Option<&str>, e: f32, t: f32) -> Pixmap {
    const VUELTAS: f32 = 3.0;
    let rotulo = nombre.and_then(|n| Some((n, etiqueta(pluma, n, e)?)));
    let (ancho, centro) = medidas_onda(rotulo.map(|(_, (w, _))| w), e);
    let mut img = lienzo(ancho, LADO_ONDA * e + if rotulo.is_some() { 24.0 * e } else { 0.0 });
    let (cx, cy) = (centro, LADO_ONDA * e / 2.0);
    let apagado = ((1.0 - t) * 5.0).min(1.0); // se desvanece al final
    for desfase in [0.0, 0.5] {
        let p = t * VUELTAS - desfase;
        if p < 0.0 { continue; } // el segundo anillo sale medio turno después
        let p = p.fract();
        let anillo = PathBuilder::from_circle(cx, cy, (9.0 + 34.0 * p) * e).unwrap();
        contornar(&mut img, &anillo, [255; 3], (1.0 - p) * 0.55 * apagado, 5.5 * e);
        contornar(&mut img, &anillo, ROSA, (1.0 - p) * apagado, 3.2 * e);
    }
    let punto = PathBuilder::from_circle(cx, cy, 3.5 * e).unwrap();
    contornar(&mut img, &punto, [255; 3], apagado, 2.4 * e);
    rellenar(&mut img, &punto, ROSA, apagado);
    if let Some((n, (w, _))) = rotulo {
        poner_etiqueta(&mut img, pluma, n, centro - w / 2.0, LADO_ONDA * e, e);
    }
    img
}
fn medidas_onda(rotulo: Option<f32>, e: f32) -> (f32, f32) {
    let ancho = (LADO_ONDA * e).max(rotulo.unwrap_or(0.0));
    (ancho, ancho / 2.0)
}
/// Desde la esquina de la imagen de la onda hasta el punto señalado.
pub fn centro_onda(pluma: Option<&Pluma>, nombre: Option<&str>, e: f32) -> (f32, f32) {
    let rotulo = nombre.and_then(|n| etiqueta(pluma, n, e)).map(|(w, _)| w);
    (medidas_onda(rotulo, e).1, LADO_ONDA * e / 2.0)
}

/// Parte un texto en renglones que quepan, y corta con «…» si sobra.
fn renglones(fuente: &Font, texto: &str, tam: f32, max: f32) -> Vec<String> {
    let mut lineas: Vec<String> = Vec::new();
    let mut actual = String::new();
    for palabra in texto.split_whitespace() {
        let junto = if actual.is_empty() { palabra.to_string() } else { format!("{actual} {palabra}") };
        if ancho(fuente, &junto, tam) <= max {
            actual = junto;
            continue;
        }
        if !actual.is_empty() { lineas.push(std::mem::take(&mut actual)); }
        for c in palabra.chars() {
            actual.push(c); // una palabra larguísima se parte por letras
            if ancho(fuente, &actual, tam) > max {
                actual.pop();
                lineas.push(std::mem::replace(&mut actual, c.to_string()));
            }
        }
    }
    if !actual.is_empty() { lineas.push(actual); }
    if lineas.len() > LINEAS_AVISO {
        lineas.truncate(LINEAS_AVISO);
        let ultima = lineas.last_mut().unwrap();
        while ancho(fuente, &format!("{ultima}…"), tam) > max { ultima.pop(); }
        ultima.push('…');
    }
    lineas
}

/// Tarjeta con un título y, si hay, un texto corto.
pub fn aviso(pluma: Option<&Pluma>, titulo: &str, cuerpo: &str, e: f32) -> Pixmap {
    let Some(p) = pluma else { return lienzo(1.0, 1.0) };
    let (margen, max) = (14.0 * e, (ANCHO_AVISO - 28.0) * e);
    let titulo = renglones(&p.fuerte, titulo, 14.0 * e, max);
    let cuerpo = renglones(&p.normal, cuerpo, 13.5 * e, max);
    let largo = |f: &Font, l: &[String], t: f32| l.iter().map(|s| ancho(f, s, t)).fold(0.0, f32::max);
    let w = largo(&p.fuerte, &titulo, 14.0 * e).max(largo(&p.normal, &cuerpo, 13.5 * e)) + margen * 2.0;
    let h = (20.0 + 19.0 * (titulo.len() + cuerpo.len()) as f32) * e;
    let mut img = lienzo(w + 2.0, h + 2.0);
    let caja = redondeado(1.0, 1.0, w, h, 11.0 * e);
    rellenar(&mut img, &caja, FONDO, 0.96);
    contornar(&mut img, &caja, BORDE, 1.0, e);
    let mut base = 24.0 * e;
    for (lineas, fuente, tam, color) in [(&titulo, &p.fuerte, 14.0, TEXTO), (&cuerpo, &p.normal, 13.5, SUAVE)] {
        for l in lineas {
            escribir(&mut img, fuente, l, margen, base, tam * e, color);
            base += 19.0 * e;
        }
    }
    img
}

#[cfg(test)]
mod pruebas {
    use super::*;

    #[test]
    fn el_centro_de_la_onda_es_el_punto_senalado() {
        let p = Pluma::nueva();
        for nombre in [None, Some("Angely"), Some("Un nombre bastante largo")] {
            for e in [1.0, 1.25, 1.5, 2.0] {
                let img = onda(p.as_ref(), nombre, e, 0.4);
                let (x, y) = centro_onda(p.as_ref(), nombre, e);
                let c = img.pixel(x as u32, y as u32).unwrap();
                assert_eq!((c.red(), c.green(), c.blue(), c.alpha()), (0xff, 0x5c, 0x8a, 255), "{nombre:?} a {e}");
            }
        }
    }

    #[test]
    fn la_punta_del_cursor_esta_donde_debe() {
        let img = cursor(None, "Angely", 2.0);
        let t = (PUNTA * 2.0) as u32;
        assert!(img.pixel(t + 1, t + 4).unwrap().alpha() > 200);
        assert_eq!(img.pixel(0, 40).unwrap().alpha(), 0);
    }

    #[test]
    fn los_textos_largos_se_cortan() {
        let Some(p) = Pluma::nueva() else { return };
        let l = renglones(&p.normal, &"palabra ".repeat(80), 13.0, 200.0);
        assert_eq!(l.len(), LINEAS_AVISO);
        assert!(l.last().unwrap().ends_with('…'));
        assert!(renglones(&p.normal, &"x".repeat(300), 13.0, 200.0).iter().all(|l| ancho(&p.normal, l, 13.0) <= 200.0));
    }

    /// GUARDAR_DIBUJOS=carpeta deja imágenes para revisarlas a ojo.
    #[test]
    fn guardar_dibujos() {
        let Ok(d) = std::env::var("GUARDAR_DIBUJOS") else { return };
        let p = Pluma::nueva();
        let guardar = |n: &str, i: Pixmap| i.save_png(format!("{d}/{n}.png")).unwrap();
        for e in [1.0, 1.5] {
            guardar(&format!("cursor-{e}"), cursor(p.as_ref(), "Angely", e));
            guardar(&format!("onda-{e}"), onda(p.as_ref(), Some("Angely"), e, 0.45));
            guardar(&format!("aviso-{e}"), aviso(p.as_ref(), "Angely", "¿Lo repites? Me perdí en la parte del repositorio y el servicio de Spring", e));
            guardar(&format!("corto-{e}"), aviso(p.as_ref(), "Micrófono apagado", "", e));
        }
    }
}
