# Clicker Generator

Design a multicolor clicker in the browser — from your own image or
logo, a ready-made preset, text, shapes and icons — then download a
file ready to 3D print.

**Live site:** https://yanai-lez.github.io/Clicker-Generator/

## Two modes

- **Desktop (full editor):** wide three-column layout with a large
  preview, controls panel and layers panel. Printing happens from the
  computer, so every feature lives here.
- **Phone (simplified):** upload an image, pick a preset, see how it
  will look, tweak size and body color, and copy a link to open the
  same design on the computer for full editing and printing.

## Features

- Light, clean Hebrew RTL design; the default clicker is a smooth
  rounded body with a heart and name on top
- Layered element editor:
  - Add your own image/logo (upload or drag & drop), ready presets,
    text elements with font choices, shapes and icons
  - Drag elements to move them; scale/rotate handles, flip, center,
    duplicate, delete, reorder layers, show/hide
  - Undo/redo, keyboard arrows, Delete, Ctrl+Z / Ctrl+Y
  - Zoom, grid overlay and 1 mm snapping
- Artwork quality: resolution, max colors, brightness/contrast,
  near-white background removal with tolerance for uploaded images,
  single-pixel smoothing, palette lock to common filament colors,
  editable palette
- Body: 10 shapes (rounded, circle, square, hexagon, heart, star,
  diamond, oval, triangle, cloud), width/depth/thickness, artwork
  height, body color, keychain ring in 4 positions, real 14×14 mm
  Cherry MX socket hole cut through shaped bodies too
- Cap piece with a Cherry MX stem cross (~3.9 mm), printed beside
  the body and shown floating above it in the 3D preview
- Live 3D preview (drag to rotate, pinch/wheel to zoom, two fingers
  to pan) rendering the same meshes that get exported, plus the 2D
  editor view
- Save/load project as a JSON file, autosave in the browser, and
  share a design through a URL
- Export:
  - **Multicolor 3MF** generated in the browser: one object per
    color plus body and cap, with Bambu Studio extruder assignments
    for the AMS. Text and icons are included.
  - Color OpenSCAD (`.scad`) with one module per color
  - Binary STL of the full model in a single color
  - Copy-parameters button

## How to print

1. Design your clicker on the site (full editor on a computer).
2. Download `clicker.3mf` and open it in Bambu Studio, or download
   `clicker.scad` for [OpenSCAD](https://openscad.org/), or the STL.
3. Slice and print: PLA, 0.2 mm layer height, no supports.
   Use the AMS Lite to assign one filament per color object.
4. Press a Cherry MX switch into the center socket. Print a small
   test first and check the switch and cap stem fit.

## Tech

Vanilla HTML/CSS/JS, no build step. `app.js` holds the editor,
rasterizer and UI, `mesh.js` is the original millimeter geometry
engine (closed triangle meshes, shaped bodies with a real socket
hole, 3MF writer), and `preview3d.js` renders the same meshes with
Three.js from CDN.

See [CREDITS.md](CREDITS.md) for the feature inspiration credit.
