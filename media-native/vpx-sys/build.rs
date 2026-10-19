//! Compiles the vendored VP9 decoder (libvpx/, written by vendor-libvpx.sh)
//! and shim.c into one static library. Plain C, no assembly: the same
//! sources build with MSVC on Windows and with zig's clang for the Linux
//! server, so the cross build needs no nasm, no make and no perl.

use std::fs;
use std::path::{Path, PathBuf};

fn c_files(dir: &Path, out: &mut Vec<PathBuf>) {
    let mut entries: Vec<_> = fs::read_dir(dir)
        .unwrap_or_else(|error| panic!("cannot read {}: {error}", dir.display()))
        .map(|entry| entry.expect("directory entry").path())
        .collect();
    entries.sort();
    for path in entries {
        if path.is_dir() {
            c_files(&path, out);
        } else if path.extension().is_some_and(|extension| extension == "c") {
            out.push(path);
        }
    }
}

fn main() {
    let root = PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").expect("manifest dir"));
    let libvpx = root.join("libvpx");
    println!("cargo:rerun-if-changed=shim.c");
    println!("cargo:rerun-if-changed=libvpx");

    let mut sources = Vec::new();
    c_files(&libvpx, &mut sources);
    if sources.len() < 40 {
        panic!(
            "{} holds {} C files; run media-native/vpx-sys/vendor-libvpx.sh",
            libvpx.display(),
            sources.len()
        );
    }

    let mut build = cc::Build::new();
    build
        .include(libvpx.join("config"))
        .include(&libvpx)
        .files(&sources)
        .file(root.join("shim.c"))
        // As libvpx's configure builds a release: its asserts are checks on
        // its own state, and one firing would end the Node process.
        .define("NDEBUG", None)
        .warnings(false)
        .pic(true);
    if build.get_compiler().is_like_msvc() {
        build.define("_CRT_SECURE_NO_WARNINGS", None);
    } else {
        build.flag("-std=gnu11");
    }
    build.compile("uloggd_vpx");
}
