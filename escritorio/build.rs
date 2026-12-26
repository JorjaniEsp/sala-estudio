/// La página solo puede llamar a estas funciones; todo lo demás queda cerrado (ver capabilities/sala.json).
const FUNCIONES: &[&str] = &["info", "estado", "clic", "cursor", "avisar", "compacta"];

fn main() {
    let manifiesto = tauri_build::AppManifest::new().commands(FUNCIONES);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(manifiesto)).expect("no se pudo preparar la app");
}
