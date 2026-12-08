# Banqeer brand assets

Vector sources are in `svg/`; everything else is rendered from them. The
outlines were traced from the original JPEG logo (2026-12-08) with potrace.

## Colors

| Name  | Hex       | Use                         |
| ----- | --------- | --------------------------- |
| Ink   | `#0A0A0A` | Backgrounds, dark logo      |
| White | `#FFFFFF` | Logo on dark backgrounds    |

## Files

| File                                    | Use                                                        |
| --------------------------------------- | ---------------------------------------------------------- |
| `svg/banqeer-wordmark-white.svg`        | Full logo on dark backgrounds (transparent)                |
| `svg/banqeer-wordmark-black.svg`        | Full logo on light backgrounds (transparent)               |
| `svg/banqeer-wordmark-on-black.svg`     | Full logo with its black background                        |
| `svg/banqeer-mark-white.svg`, `-black`  | The "b" mark alone (transparent)                           |
| `svg/banqeer-app-icon.svg`              | Desktop app icon (macOS grid: 824 px tile on 1024 canvas)  |
| `svg/banqeer-avatar.svg`                | Square, full bleed: GitHub / social avatars                |
| `svg/favicon.svg`                       | Website favicon (modern browsers)                          |
| `svg/banqeer-social-1280x640.svg`       | Link preview / GitHub social preview                       |
| `pdf/banqeer-wordmark-*.pdf`            | Vector PDFs; open in Illustrator and save as `.ai`         |
| `png/app-icon/`                         | App icon at 16–1024 px                                     |
| `png/wordmark/`                         | Full logo at 512, 1024, 2048 px wide                       |
| `png/mark/`                             | "b" mark at 256, 512, 1024 px high                         |
| `png/web/`                              | `favicon.ico` (16/32/48), favicon PNGs, `apple-touch-icon` |
|                                         | (180), Android / PWA icons (192, 512), avatar, social card |

The desktop app icons in `src-tauri/icons/` were generated from
`png/app-icon/banqeer-app-icon-1024.png` with `pnpm tauri icon`.

## Website snippet

```html
<link rel="icon" href="/favicon.ico" sizes="48x48" />
<link rel="icon" href="/favicon.svg" type="image/svg+xml" />
<link rel="apple-touch-icon" href="/apple-touch-icon.png" />
<meta property="og:image" content="/banqeer-social-1280x640.png" />
```

## Usage

- Keep clear space around the logo of at least the height of the "a".
- Do not stretch, rotate, recolor beyond Ink / White, or add effects.
- Below 120 px wide, use the "b" mark instead of the full logo.
