// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

/// The icon of Nihonic.exe.
fn main() {
    #[cfg(windows)]
    winresource::WindowsResource::new().set_icon("icon.ico").set("ProductName", "Nihonic").set("FileDescription", "Nihonic").compile().expect("the icon");
}
