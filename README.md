# Fallow Wind

![Fallow Wind logo](.github/logo.svg)

Fallow Wind is a single-player hunting game in a 4 km square of forest, marsh and ridge. You read tracks, approach from downwind, shoot, follow the blood trail and recover the animal. It runs in the browser alone, saves to the browser, and makes every shape, texture, motion and sound from code.

## Usage

You need [Node.js](https://nodejs.org) 26.15.1, [Vite+](https://viteplus.dev), and Chrome or Edge with WebGPU. The game is drawn with [three.js](https://threejs.org) and deployed to [Cloudflare](https://developers.cloudflare.com/workers/static-assets/) with [Alchemy](https://alchemy.run).

```sh
vp install
cd apps/fallow-wind
vp dev
```

Open `/fallow-wind/` on the address that `vp dev` prints. `vp build` writes static files to `dist/`.

## Checking the game

In the same directory, these scripts play the game without a person.

```sh
node tools/hunt.ts 7
node tools/wind.ts 7
```

`hunt.ts` finds, shoots and recovers an animal, then saves and loads. `wind.ts` compares approaching the same animal from upwind and from downwind.
