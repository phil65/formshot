/** The light, the sky and the camera for a place, and the places that were built last. */
import { type Grown, heightAt } from 'formhouse/scenery'
import { type BuiltScenery, MaterialLibrary, SceneryBuilder } from 'formhouse/three'
import {
  ACESFilmicToneMapping,
  Color,
  type DataTexture,
  DirectionalLight,
  Fog,
  HemisphereLight,
  PCFShadowMap,
  PerspectiveCamera,
  Scene,
  type Texture,
  Vector3,
  WebGLRenderer,
} from 'three'
import { mood, skyTexture } from 'formhouse/view'
import type { Frame } from '../src/contract.js'
import type { Lookout, P3, Time } from './scenery-views.js'
import { assertAlive } from './webgl.js'

/** So many built places stay: a city has some 100 MB. */
const KEPT = 3
/** From where the sun shines, high in the south-west. */
const SUN = new Vector3(-90, 100, 70).normalize()
/** How dark the windows find it, and how much light the sky gives: the layout has to be seen at night as well. */
const DARK: Record<Time, number> = { day: 0, evening: 0.6, night: 1 }
const SKYLIGHT: Record<Time, number> = { day: 1.5, evening: 4.5, night: 4 }
/** Metres from the ground that no camera goes below. */
const CLEARANCE = 0.8

const inScene = ([x, y, z]: P3) => new Vector3(x, z, -y)

export class PlaceStage {
  #renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
  #scene = new Scene()
  #sun = new DirectionalLight()
  #fill = new HemisphereLight()
  #haze = new Fog('#ffffff')
  #skies = new Map<Time, Texture | DataTexture>()
  #materials = new MaterialLibrary()
  #builder = new SceneryBuilder(this.#materials)
  #built = new Map<string, { place: BuiltScenery; seconds: number }>()
  #shown: { place: BuiltScenery; grown: Grown } | undefined

  constructor() {
    const { shadowMap } = this.#renderer
    shadowMap.enabled = true
    shadowMap.type = PCFShadowMap
    this.#renderer.toneMapping = ACESFilmicToneMapping
    this.#sun.castShadow = true
    this.#sun.shadow.mapSize.set(4096, 4096)
    this.#scene.fog = this.#haze
    this.#scene.add(this.#sun, this.#sun.target, this.#fill)
  }

  /** Builds the place unless it is there, and says how many seconds that took. */
  async show(key: string, grown: Grown, time: Time): Promise<number> {
    assertAlive(this.#renderer.getContext())
    let one = this.#built.get(key)
    if (!one) {
      const began = performance.now()
      const place = await this.#builder.build(grown)
      one = { place, seconds: (performance.now() - began) / 1000 }
    }
    this.#built.delete(key)
    this.#built.set(key, one)
    if (this.#shown) this.#scene.remove(this.#shown.place.group)
    this.#scene.add(one.place.group)
    this.#shown = { place: one.place, grown }
    for (const [old, { place }] of this.#built) {
      if (this.#built.size <= KEPT) break
      this.#built.delete(old)
      place.dispose()
    }
    this.#light(time)
    await this.#materials.loaded()
    return one.seconds
  }

  #light(time: Time): void {
    const { sky, sun, exposure } = mood({ time, season: 'summer' } as Parameters<typeof mood>[0])
    const day = time === 'day'
    this.#materials.darkness = DARK[time]
    this.#sun.color.set(sun.color)
    this.#sun.intensity = day ? sun.intensity : 2 * sun.intensity
    this.#sun.userData.from = day ? SUN : new Vector3(...sun.from).normalize()
    this.#fill.color.set(day ? '#cfe2f5' : sky[1])
    this.#fill.groundColor.set(day ? '#8a8468' : '#3a3a44')
    this.#fill.intensity = SKYLIGHT[time]
    this.#renderer.toneMappingExposure = exposure * 1.05
    let above = this.#skies.get(time)
    if (!above) {
      above = skyTexture(mood({ time, season: 'summer' } as Parameters<typeof mood>[0]))
      this.#skies.set(time, above)
    }
    this.#scene.background = above
    this.#haze.color = new Color(sky[2])
  }

  draw({ at, to, lens }: Lookout, { width, height }: Frame): HTMLCanvasElement {
    const { grown } = this.#shown!
    const camera = new PerspectiveCamera(lens, width / height, 0.3)
    camera.position.copy(inScene(at))
    camera.position.y = Math.max(camera.position.y, heightAt(grown, [at[0], at[1]]) + CLEARANCE)
    const target = inScene(to)
    camera.lookAt(target)
    // Haze behind the place, however far away one is.
    this.#haze.near = Math.max(60, camera.position.length())
    this.#haze.far = this.#haze.near + 380
    camera.far = this.#haze.far
    camera.updateProjectionMatrix()
    // Shadows as sharp as what one sees is small.
    const reach = Math.min(260, Math.max(30, 0.8 * camera.position.distanceTo(target)))
    const { shadow, position, target: middle } = this.#sun
    middle.position.copy(target)
    position.copy(target).addScaledVector(this.#sun.userData.from as Vector3, reach + 160)
    shadow.normalBias = reach / 1200
    Object.assign(shadow.camera, {
      left: -reach,
      right: reach,
      top: reach,
      bottom: -reach,
      near: 1,
      far: 2 * reach + 320,
    })
    shadow.camera.updateProjectionMatrix()
    this.#renderer.setSize(width, height, false)
    this.#renderer.render(this.#scene, camera)
    assertAlive(this.#renderer.getContext())
    return this.#renderer.domElement
  }

  /** Of the last picture, with the pass for shadows. */
  get drawn(): { triangles: number; calls: number } {
    const { triangles, calls } = this.#renderer.info.render
    return { triangles, calls }
  }
}
