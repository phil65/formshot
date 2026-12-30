/** Something that stands in a place, by itself in the studio: there houses and lamps would be before it. */
import { bench, type Part } from 'formhouse'
import { buildObject, finishPainting, MaterialLibrary } from 'formhouse/three'
import { Box3, Mesh, Vector3 } from 'three'
import type { Frame } from '../src/contract.js'
import { cornerCamera, radians, radiusOf, REACH, scaled } from './corner.js'
import { createStudio } from './studio.js'
import { assertAlive } from './webgl.js'

const UP = 18

export class ThingStage {
  #studio = createStudio()
  #house = bench()
  #materials = new MaterialLibrary()

  constructor() {
    this.#materials.setHouse(this.#house)
  }

  /** `turn`: degrees around it, 0 before its front. */
  async draw(parts: Part[], turn: number, frame: Frame): Promise<HTMLCanvasElement> {
    const { renderer, scene, light, draw } = this.#studio
    assertAlive(renderer.getContext())
    const thing = { id: 'thing', type: 'custom', parts, position: [0, 0] as [number, number], rotation: 0 }
    const group = buildObject(thing, this.#materials, this.#house.scene)
    await this.#materials.loaded()
    const whole = new Box3().setFromObject(group, true)
    const scale = REACH / radiusOf(whole)
    const box = scaled(whole, scale)
    const middle = box.getCenter(new Vector3())
    const view = { turn, up: UP }
    group.scale.setScalar(scale)
    light(middle, radians(turn), REACH)
    scene.add(group)
    finishPainting()
    try {
      return draw(cornerCamera(middle, view, frame, [{ view, box }]), frame)
    } finally {
      scene.remove(group)
      group.traverse((node) => node instanceof Mesh && node.geometry.dispose())
    }
  }
}
