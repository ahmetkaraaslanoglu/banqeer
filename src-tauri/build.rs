fn main() {
    // Rebuild when migrations change (they are embedded by `sqlx::migrate!`).
    println!("cargo:rerun-if-changed=migrations");
    tauri_build::build()
}
