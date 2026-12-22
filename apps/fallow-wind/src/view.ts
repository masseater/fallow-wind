import * as THREE from 'three/webgpu'
import type { Env } from './core/env.ts'
import type { World } from './world/world.ts'
import { Sky, QUALITY, type QualityName } from './render/atmosphere.ts'
import { Baker, bakeGround } from './render/bake.ts'
import { Forest, Grass } from './render/foliage.ts'
import { U, WorldTextures } from './render/shared.ts'
import { Props } from './render/props.ts'
import { Water } from './render/water.ts'
import { Terrain } from './render/terrain.ts'

export class View {
  r: THREE.WebGPURenderer
  scene = new THREE.Scene()
  cam = new THREE.PerspectiveCamera(62, 1, 0.08, 16000)
  hand = new THREE.Scene()
  handCam = new THREE.PerspectiveCamera(50, 1, 0.01, 10)
  tex!: WorldTextures
  sky!: Sky
  terrain!: Terrain
  forest!: Forest
  grass!: Grass
  props!: Props
  water!: Water
  world: World
  env: Env
  quality: QualityName
  scale = 1
  bare = false
  constructor(world: World, env: Env, quality: QualityName) {
    this.world = world
    this.env = env
    this.quality = quality
    this.r = new THREE.WebGPURenderer({ antialias: false, powerPreference: 'high-performance' })
  }
  async init(groundBase: Float32Array[], progress: (t: number) => void) {
    const q = QUALITY[this.quality]
    await this.r.init()
    document.body.prepend(this.r.domElement)
    const baker = new Baker(this.r)
    this.tex = new WorldTextures(this.world)
    progress(0.1)
    const ground = await bakeGround(baker, groundBase, this.world.seed)
    progress(0.4)
    this.sky = new Sky(this.env, this.world, this.tex, q)
    this.terrain = new Terrain(this.tex, ground)
    if (this.bare) {
      this.scene.add(this.terrain.group)
      this.sky.attach(this.scene)
      this.sky.setupPipeline(this.r, this.scene, this.cam, { scene: this.hand, cam: this.handCam })
      this.resize()
      return
    }
    this.forest = new Forest(this.world, this.tex)
    await this.forest.build(baker, q.trees)
    progress(0.8)
    this.grass = new Grass(this.world, this.tex, q.grass)
    this.props = new Props(this.world, this.tex, this.forest.cards, ground.albedo, ground.normal)
    this.water = new Water(this.world, this.tex, this.sky)
    this.scene.add(this.terrain.group, this.forest.group, this.grass.group, this.props.group, this.water.group)
    this.sky.attach(this.scene)
    this.sky.setupPipeline(this.r, this.scene, this.cam, { scene: this.hand, cam: this.handCam })
    this.resize()
    addEventListener('resize', () => this.resize())
    progress(1)
  }
  resize() {
    const w = innerWidth, h = innerHeight
    this.r.setPixelRatio(Math.min(devicePixelRatio, 2) * QUALITY[this.quality].scale * this.scale)
    this.r.setSize(w, h)
    this.r.domElement.style.width = '100vw'
    this.r.domElement.style.height = '100vh'
    this.cam.aspect = this.handCam.aspect = w / h
    this.cam.updateProjectionMatrix()
    this.handCam.updateProjectionMatrix()
    this.sky.uAspect.value = w / h
    this.sky.csm.updateFrustums()
  }
  setFov(f: number) {
    if (Math.abs(this.cam.fov - f) < 0.01) return
    this.cam.fov = f
    this.cam.updateProjectionMatrix()
    this.sky.csm.updateFrustums()
  }
  update(dt: number, full = false) {
    const eye = this.cam.position
    this.cam.updateMatrixWorld()
    U.eye.value.copy(eye)
    U.lod.value = Math.max(1, Math.tan((62 * Math.PI) / 360) / Math.tan((this.cam.fov * Math.PI) / 360))
    this.sky.update(dt, eye, full)
    this.terrain.update(eye)
    if (!this.bare) {
      this.forest.update(this.cam, eye, full)
      this.grass.update(this.cam, eye)
      this.props.update(eye, full)
    }
    this.sky.renderClouds(this.r, full ? 16 : 1)
  }
  render() {
    this.sky.pipeline.render()
  }
}
