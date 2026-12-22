# Fallow Wind

Follow `mstyle`, a skill in the `mstyle` plugin of [masseater/agent-plugins](github:masseater/agent-plugins) that says which skills to load in each situation. The project settings of Claude Code enable that plugin and `mstyle-principles`, and `vp install` puts library skills in `.agents/skills/`.

This repository holds one browser game, in `apps/fallow-wind`. Read `apps/fallow-wind/AGENTS.md` before changing it.

## Tech stack

The game is TypeScript 7 and three.js, drawn with WebGPU and TSL. Vite+ builds it, and Alchemy deploys the files to Cloudflare as static assets.

## Commands

- `vp run verify` type-checks and builds the game. The pre-push hook runs it, and the `verify` workflow runs it on each push to main before the deploy.

## Rules

- The game runs in the browser alone. Do not add a Worker script, a request to a server, an account or an external asset.
- Do not write the owner's email address in this repository.
