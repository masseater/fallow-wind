# fallow-wind

A single-player hunting game that runs in the browser with WebGPU. `DECISIONS.md` records why it is built the way it is.

- `src/core`, `src/world` and `src/sim` do not touch the DOM or three.js, so the scripts in `tools/` run them in Node.
- `src/render`, `src/audio` and `src/ui` read the simulation and never change it.
- The simulation steps at a fixed 1/60 second, and the same seed gives the same world and animals.
- Shapes, textures, motion and sound all come from code.
