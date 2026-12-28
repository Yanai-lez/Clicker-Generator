# Clicker Generator

Turn an image — or a shape with your name — into a multicolor clicker
you can 3D print, right in the browser.

**Live site:** https://yanai-lez.github.io/Clicker-Generator/

## Features

- Hebrew RTL, phone-first UI with a live **3D preview** (drag to
  rotate, pinch/wheel to zoom, two fingers to pan) plus a 2D view
- Image mode: upload a picture, it is reduced to a small color palette
  (2–8 colors) on a pixel grid (12–40 px wide), with optional light
  background removal and single-pixel smoothing
- Built-in pixel presets: heart, smiley, star, lightning bolt, crown,
  mushroom, rocket, cat, flower, ghost, dice, music note
- Image adjustments: brightness, contrast, and palette lock to common
  filament colors
- Editable palette — swap any color for a filament you actually own
- Shape mode: circle, rounded square, hexagon, heart, star, diamond,
  oval, triangle, cloud, with raised or engraved text and font choices
- Body options: width 28–90 mm, body thickness, drawing height,
  body color, keychain ring, and a 14×14 mm Cherry MX plate-mount
  switch socket
- Cap piece with a Cherry MX stem cross (~3.9 mm), printed beside the
  body and shown floating above it in the 3D preview
- Export:
  - **Multicolor 3MF** generated in the browser: one object per color
    plus the cap, with Bambu Studio extruder assignments for the AMS
  - Color OpenSCAD (`.scad`) with one module per color
  - Binary STL of the full model in a single color
- Copy-parameters button

## How to print

1. Design your clicker on the site.
2. Download `clicker.3mf` and open it in Bambu Studio, or download
   `clicker.scad` for [OpenSCAD](https://openscad.org/), or the STL.
3. Slice and print: PLA, 0.2 mm layer height, no supports.
   Use the AMS Lite to assign one filament per color module.
4. Press a Cherry MX switch into the center socket. Print a small
   test first and check the switch fit before the final print.

## Tech

Vanilla HTML/CSS/JS, no build step. `app.js` holds quantization and
UI, `mesh.js` is the original millimeter geometry engine (closed
triangle meshes, 3MF writer), and `preview3d.js` renders the same
meshes with Three.js from CDN.

See [CREDITS.md](CREDITS.md) for the feature inspiration credit.
