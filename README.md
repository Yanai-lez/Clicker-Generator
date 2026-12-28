# Clicker Generator

Turn an image — or a shape with your name — into a multicolor clicker
you can 3D print, right in the browser.

**Live site:** https://yanai-lez.github.io/Clicker-Generator/

## Features

- Hebrew RTL, phone-first UI with a live preview
- Image mode: upload a picture, it is reduced to a small color palette
  (2–8 colors) on a pixel grid (12–40 px wide), with optional light
  background removal and single-pixel smoothing
- Built-in pixel presets: heart, smiley, star, lightning bolt
- Editable palette — swap any color for a filament you actually own
- Shape mode: circle, rounded square, hexagon, heart, star, with
  raised or engraved text
- Body options: width 28–90 mm, body thickness, drawing height,
  body color, keychain hole, and a 14×14 mm Cherry MX plate-mount
  switch socket
- Export:
  - Color OpenSCAD (`.scad`) with one module per color, ready to
    assign AMS filaments
  - Binary STL of the same model in a single color (image mode)
- Copy-parameters button

## How to print

1. Design your clicker on the site.
2. Download `clicker.scad` and open it in
   [OpenSCAD](https://openscad.org/), or download the STL directly.
3. Slice and print: PLA, 0.2 mm layer height, no supports.
   Use the AMS Lite to assign one filament per color module.
4. Press a Cherry MX switch into the center socket. Print a small
   test first and check the switch fit before the final print.

## Tech

Vanilla HTML/CSS/JS, no build step. `app.js` holds the palette
quantization, preview, and OpenSCAD/STL generation logic.

See [CREDITS.md](CREDITS.md) for the feature inspiration credit.
