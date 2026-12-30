/** A plain room with three lamps, where people and pieces of furniture stand for their pictures. */
import {
  type Camera,
  Color,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  PCFSoftShadowMap,
  PlaneGeometry,
  Scene,
  ShadowMaterial,
  Vector3,
  WebGLRenderer,
} from 'three'
import type { Frame } from '../src/contract.js'

const BACKGROUND = '#e8e6e1'

export interface Studio {
  renderer: WebGLRenderer
  scene: Scene
  /** What takes the shadows, at height 0. */
  ground: Mesh
  /**
   * Puts the lamps where they light what a camera at this angle sees: every view is lit alike. `reach`: how far around the
   * centre something throws a shadow; without it as far as a person does.
   */
  light(centre: Vector3, turn: number, reach?: number): void
  draw(camera: Camera, frame: Frame): HTMLCanvasElement
}

export function createStudio(): Studio {
  // Drawn twice as large instead: finer than what a card makes of edges, and the same without one.
  const renderer = new WebGLRenderer({ antialias: false, preserveDrawingBuffer: true })
  renderer.setPixelRatio(2)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFSoftShadowMap
  const scene = new Scene()
  // Lamps only: mirrored surroundings would take a software renderer seconds to prepare.
  const fill = new DirectionalLight(0xe8f0ff, 0.7)
  const key = keyLamp()
  const ground = floor()
  scene.add(new HemisphereLight(0xffffff, 0xb5aea6, 1.55), fill, fill.target, key, key.target, ground)

  return {
    renderer,
    scene,
    ground,
    light(centre, turn, reach) {
      const side = new Vector3(Math.cos(turn), 0, -Math.sin(turn))
      const front = new Vector3(Math.sin(turn), 0, Math.cos(turn))
      const put = (lamp: DirectionalLight, aside: number, high: number, near: number) => {
        lamp.position.copy(centre).addScaledVector(side, aside).addScaledVector(front, near)
        lamp.position.y += high
        lamp.target.position.copy(centre)
        lamp.target.updateMatrixWorld()
      }
      put(key, -2, 3.2, 2.6)
      put(fill, 3, 0.6, 2)
      if (reach !== undefined) {
        Object.assign(key.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach })
        key.shadow.camera.updateProjectionMatrix()
      }
      // The floor that takes the shadows is under whoever goes far, too.
      ground.position.set(centre.x, 0, centre.z)
    },
    draw(camera, { width, height, background }) {
      renderer.setSize(width, height, false)
      scene.background = new Color(background ?? BACKGROUND)
      renderer.render(scene, camera)
      return renderer.domElement
    },
  }
}

function keyLamp(): DirectionalLight {
  const lamp = new DirectionalLight(0xfff1e2, 1.9)
  lamp.castShadow = true
  lamp.shadow.mapSize.set(1024, 1024)
  lamp.shadow.bias = -0.0012
  lamp.shadow.normalBias = 0.03
  lamp.shadow.radius = 5
  Object.assign(lamp.shadow.camera, { left: -1.6, right: 1.6, top: 2.4, bottom: -0.4, near: 0.5, far: 12 })
  return lamp
}

function floor(): Mesh {
  const plane = new Mesh(new PlaneGeometry(40, 40), new ShadowMaterial({ opacity: 0.22 }))
  plane.rotation.x = -Math.PI / 2
  plane.receiveShadow = true
  return plane
}
