# Clicker Generator

Design your own clicker / fidget keychain in the browser and download a
ready-to-print OpenSCAD file.

**Live site:** https://yanai-lez.github.io/Clicker-Generator/

## Features

- Hebrew RTL, phone-first UI with a live preview
- Shapes: circle, rounded square, hexagon, heart, star
- Custom text/name, base color and text color
- Size slider (20–80 mm)
- Optional keychain hole
- Raised or engraved text
- Downloads a generated `.scad` file (OpenSCAD) sized in mm,
  ready to export as STL and print on a Bambu Lab A1
- Copy-parameters button

## How to print

1. Design your clicker on the site.
2. Download `clicker.scad`.
3. Open it in [OpenSCAD](https://openscad.org/), render (F6) and export STL.
4. Slice and print: PLA, 0.2 mm layer height, no supports.
   Use the AMS Lite for the two colors if you want raised text in a second color.

## Tech

Vanilla HTML/CSS/JS, no build step. `app.js` holds the shared logic for the
SVG preview and the OpenSCAD generation.
