---
bump: patch
audience: developers
---
### Dependency updates, December 2026

MapLibre GL 6.21.0, Tauri's dialog plugin 2.9.0 and tauri-build 2.8.0, the Tauri command line 2.13.0, Vite 8.4.1, Playwright 1.65.2 and globals 17.15.0 (Dependabot PRs 1098, 1099, 1100 and 1102, folded into one). The `windows` 0.101 and `windows-sys` 0.101 updates (PRs 1101 and 1103) are left out: Tauri, wry and wgpu still build on `windows` 0.62 and `windows-sys` 0.61, so a newer version for MR Studio's own Windows calls would only add a second copy of these large crates to the Windows build. They move when Tauri does. Dependabot now proposes updates once a month, in at most two grouped PRs per kind (minor and patch together, majors together).
