fn main() {
    // v0.74: gate on the real src/eurh.js helper (OAuth cannot push workflow edits).
    let status = std::process::Command::new("node")
        .arg("../scripts/check-eurh.mjs")
        .status()
        .expect("node scripts/check-eurh.mjs");
    if !status.success() {
        panic!("check-eurh.mjs failed");
    }
    tauri_build::build()
}
