/** From where one looks at a single thing that stands in the studio (`studio.ts`). */
import { Box3, type Camera, PerspectiveCamera, Vector3 } from 'three'
import type { Frame } from '../src/contract.js'

export interface View {
  turn: number
  up?: number
}
/** The lamps of the studio are set for a person: the largest piece of a sheet is made as large, this far around its middle. */
export const REACH = 1.5
/** Of a picture, the part that the largest piece fills. */
export const FILLED = 0.86
const LENS = 20

export const radians = (degrees: number) => (degrees * Math.PI) / 180

/** What a camera has to show, or to be compared with. */
export interface Seen {
  view: View
  box: Box3
}

export const radiusOf = (box: Box3) => Math.max(box.getSize(new Vector3()).length() / 2, 0.001)
export const scaled = ({ min, max }: Box3, by: number) =>
  new Box3(min.clone().multiplyScalar(by), max.clone().multiplyScalar(by))

/** From the piece to the camera. */
export function directionOf({ turn, up = 0 }: View): Vector3 {
  const [around, above] = [radians(turn), radians(up)]
  return new Vector3(Math.sin(around) * Math.cos(above), Math.sin(above), Math.cos(around) * Math.cos(above))
}

/** As far away as the largest needs to be seen whole. */
export function cornerCamera(middle: Vector3, view: View, { width, height }: Frame, all: Seen[]): Camera {
  const camera = new PerspectiveCamera(LENS, width / height, 0.1, 100)
  camera.position.copy(directionOf(view))
  camera.lookAt(0, 0, 0)
  const back = camera.quaternion.clone().invert()
  const tall = Math.tan(radians(LENS / 2)) * FILLED
  const away = all.flatMap(({ box }) => {
    const [centre, { x, y, z }] = [box.getCenter(new Vector3()), box.max]
    return [x, 2 * centre.x - x].flatMap((x) =>
      [y, 2 * centre.y - y].flatMap((y) =>
        [z, 2 * centre.z - z].map((z) => {
          const corner = new Vector3(x, y, z).sub(centre).applyQuaternion(back)
          return corner.z + Math.max(Math.abs(corner.y) / tall, Math.abs(corner.x) / (tall * camera.aspect))
        }),
      ),
    )
  })
  const far = Math.max(...away)
  // In a narrow picture it stands far away.
  camera.far = far + REACH * 4
  camera.updateProjectionMatrix()
  camera.position.multiplyScalar(far).add(middle)
  return camera
}
