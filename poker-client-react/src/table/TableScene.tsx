import React, { useEffect, useLayoutEffect, useMemo, useRef, type MutableRefObject, type RefObject } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { sweep, upholstery, cardTexture, shadowTexture, type Profile } from './furniture'
import type { Look } from './Studio'

/** When the current batch of card motions started, and how it is paced. */
export interface Timeline {
  start: number
  duration: number
  spacing: number
  reduced: boolean
}

const profiles: Record<string, Profile> = {
  wood: [
    [0.16, -0.69],
    [0.06, -0.61],
    [0.05, -0.56],
    [0.05, -0.25],
    [0.01, -0.21],
    [0, -0.17],
    [0, -0.09],
    [0.05, -0.05],
    [0.16, -0.05],
  ],
  trim: [
    [0.06, -0.6],
    [0.035, -0.575],
    [0.035, -0.53],
    [0.06, -0.51],
  ],
  bevel: [
    [0, -0.12],
    [-0.015, -0.085],
    [0, -0.04],
    [0.04, 0.01],
    [0.1, 0.01],
  ],
  pad: [
    [0.04, -0.03],
    [0.04, 0.07],
    [0.06, 0.15],
    [0.1, 0.21],
    [0.16, 0.245],
    [0.25, 0.26],
    [0.34, 0.25],
    [0.41, 0.225],
    [0.46, 0.18],
    [0.49, 0.1],
    [0.49, 0.02],
  ],
  piping: [
    [0.47, 0.025],
    [0.49, 0.105],
    [0.54, 0.115],
    [0.57, 0.09],
    [0.575, -0.025],
  ],
}

function Furniture({ w, h, look }: { w: number; h: number; look: Look }) {
  const parts = useMemo(() => {
    const geo = Object.fromEntries(Object.entries(profiles).map(([id, p]) => [id, sweep(w, h, p, look.shape)]))
    const maps = upholstery(w, h, look.shape, look.texture)
    return { geo, maps }
  }, [w, h, look.shape, look.texture])
  useEffect(
    () => () => {
      Object.values(parts.geo).forEach((g) => g.dispose())
      Object.values(parts.maps).forEach((m) => m.dispose())
    },
    [parts]
  )
  return (
    <>
      {Object.entries(parts.geo).map(([id, geo]) => (
        <mesh geometry={geo} key={id}>
          {id === 'pad' ? (
            <meshPhongMaterial
              color={look.rail}
              map={parts.maps.leather}
              specular="#76605a"
              shininess={32}
              bumpMap={parts.maps.leather}
              bumpScale={0.025}
            />
          ) : id === 'wood' ? (
            <meshPhongMaterial color={look.wood} map={parts.maps.wood} specular="#a05d37" shininess={70} />
          ) : (
            <meshPhongMaterial
              color={look.trim}
              emissive={look.accent}
              emissiveIntensity={id === 'piping' || id === 'trim' ? (look.glow / 100) ** 2 : 0}
              specular="#ffe7a3"
              shininess={45}
            />
          )}
        </mesh>
      ))}
      <mesh>
        <planeGeometry args={[w, h]} />
        <meshStandardMaterial
          color={look.felt}
          roughness={look.texture === 'Velvet' ? 0.64 : 1}
          map={parts.maps.felt}
          transparent
          alphaTest={0.5}
        />
      </mesh>
    </>
  )
}

interface View {
  sin: number
  cos: number
  d: number
}

// Card locations come from the responsive, screen-reader accessible DOM layout.
// Invert the perspective projection onto a plane at a given height.
function project(x: number, y: number, z: number, view: View): [number, number, number, number] {
  const { sin, cos, d } = view
  const depth = (y - z * (sin + (y * cos) / d)) / (cos - (y * sin) / d)
  const scale = 1 + (depth * sin - z * cos) / d
  return [x * scale, depth, z, scale]
}

const clamp = (t: number) => Math.max(0, Math.min(1, t))
const ease = (t: number) => t * t * (3 - 2 * t)
/** The part of a card's height that comes out when a hand is shown: `--peek` in table.css. */
const TUCK = 0.5
/** Hands lie by their pills, over the rail, so they are drawn above its pad (0.26 high). */
const HAND_HEIGHT = 0.3
const WHITE = new THREE.Color('#ffffff')
const DIM = new THREE.Color('#6b6b6b')

interface Location {
  x: number
  y: number
  width: number
  /** One of a player's cards, not the board's. */
  seated: boolean
  tilt: number
  /** How much further up the screen the card was while it was half behind the pill. */
  tucked: number
  map: THREE.Texture | undefined
  order: number
  moving: string | undefined
  dim: boolean
  win: boolean
}

interface SceneProps {
  ring: RefObject<HTMLDivElement>
  top: boolean
  count: number
  round: number
  signature: string
  timeline: MutableRefObject<Timeline>
  look: Look
}

function Scene({ ring, top, count, round, timeline, look }: SceneProps) {
  const { size, camera, invalidate } = useThree()
  const perspective = camera as THREE.PerspectiveCamera
  const table = useRef<THREE.Group>(null)
  const deck = useRef<THREE.Group>(null)
  const cards = useRef<THREE.Group>(null)
  const height = (12 * size.height) / size.width
  const tall = height > 12
  const angle = useRef<number | null>(null)
  const target = top
    ? 0.04
    : tall
      ? 0.43
      : look.shape === 'Round'
        ? Math.acos(Math.min(0.95, (height * 0.71) / 10.68))
        : 0.88
  const maps = useMemo(() => ({ shade: shadowTexture(), faces: new Map<string, THREE.Texture>() }), [])
  useEffect(
    () => () => {
      maps.shade.dispose()
      maps.faces.forEach((m) => m.dispose())
    },
    [maps]
  )
  const back = useMemo(() => cardTexture(null, look.back), [look.back])
  useEffect(() => () => back.dispose(), [back])
  const level = 0.48 + look.brightness * 0.0075
  const keyLight = new THREE.Color('#9bd6ff').lerp(new THREE.Color('#ffd4a0'), look.warmth / 100)
  const locations = useRef<Location[]>([])
  useLayoutEffect(() => {
    if (!ring.current) return
    const area = ring.current.getBoundingClientRect()
    const units = 12 / area.width
    const nodes = [...ring.current.querySelectorAll<HTMLElement>('.card:not(.slot)')]
    locations.current = nodes.map((node) => {
      const rect = node.getBoundingClientRect()
      const seat = node.closest<HTMLElement>('.seat')
      const hangs = /^s[3-6]$/.test(seat?.dataset.position ?? '')
      const front = node.dataset.value
      if (front && !maps.faces.has(front)) maps.faces.set(front, cardTexture(Number(front)))
      return {
        x: ((rect.left + rect.right) / 2 - area.left) * units - 6,
        y: height / 2 - ((rect.top + rect.bottom) / 2 - area.top) * units,
        width: node.offsetWidth * units,
        seated: !!seat,
        // A hand fans out away from its pill, up or down.
        tilt: seat ? (node === node.parentElement?.firstElementChild ? 0.085 : -0.085) * (hangs ? -1 : 1) : 0,
        // Another player's hand slides out from behind the pill as it turns over.
        tucked: seat && !node.closest('.own') ? node.offsetHeight * units * TUCK * (hangs ? 1 : -1) : 0,
        map: front ? maps.faces.get(front) : undefined,
        order: Number(node.dataset.order ?? 0),
        moving: node.dataset.motion,
        dim: node.classList.contains('dim'),
        win: node.classList.contains('win'),
      }
    })
    invalidate()
  })
  useFrame((_, dt) => {
    if (!table.current || !deck.current || !cards.current) return
    const reduced = timeline.current.reduced
    if (angle.current == null) angle.current = reduced ? target : target + 0.15
    const diff = target - angle.current
    if (!reduced && Math.abs(diff) > 0.001) {
      angle.current += diff * (1 - Math.exp(-Math.min(dt, 0.05) * 7))
      invalidate()
    } else angle.current = target
    const sin = Math.sin(angle.current),
      cos = Math.cos(angle.current),
      d = tall ? 45 : 20
    const view = { sin, cos, d }
    perspective.position.set(0, -sin * d, cos * d)
    perspective.fov = (2 * Math.atan(height / (2 * d)) * 180) / Math.PI
    perspective.lookAt(0, 0, 0)
    perspective.updateProjectionMatrix()
    const far = project(0, height * (tall ? 0.416 : 0.36), 0.16, view)[1]
    const near = project(0, -height * (tall ? 0.41 : 0.35), 0.16, view)[1]
    table.current.position.y = (near + far) / 2
    table.current.scale.y = (far - near) / (tall ? 17 : 7.8)
    const [dx, dy] = project(tall ? 0 : -2.78, tall ? height * 0.29 : 0.18, 0, view)
    deck.current.position.set(dx, dy, tall ? 0.17 : 0.11)
    deck.current.scale.setScalar(tall ? 1.52 : 1)
    const elapsed = (performance.now() - timeline.current.start) / 1000
    for (const [i, item] of locations.current.entries()) {
      const group = cards.current.children[i]
      if (!group) continue
      const [shadow, card] = group.children as [THREE.Mesh, THREE.Mesh]
      const { order, x, y, width, seated, tilt, tucked, map, moving, dim, win } = item
      const flip = moving === 'flip'
      const progress =
        reduced || !moving ? 1 : clamp((elapsed - order * timeline.current.spacing) / timeline.current.duration)
      if (progress < 1) invalidate()
      group.visible = progress > 0 || flip
      if (!group.visible) continue
      const t = ease(progress),
        flight = flip ? 1 : t
      const [tx, ty, tz, k] = project(x, y + (flip ? tucked * (1 - t) : 0), (seated ? HAND_HEIGHT : 0.024) + (i % 2) * 0.009 + (win ? 0.07 : 0), view)
      const arc = Math.sin(progress * Math.PI)
      const px = dx + (tx - dx) * flight,
        py = dy + (ty - dy) * flight
      const pz = tz + arc * (flip ? 0.34 : 0.58) + (tall ? 0.35 : 0.22) * (1 - flight)
      const width3 = THREE.MathUtils.lerp(tall ? 0.82 : 0.54, width * k, flight)
      const slope = arc * 0.14
      const length = width3 * 1.37 * THREE.MathUtils.lerp(1, 1 / Math.cos(angle.current), flight)
      card.position.set(px, py, pz)
      // A face card arrives face down and turns over as it lands.
      const overturn = map ? Math.PI * (1 - t) : 0
      card.rotation.set(slope, overturn, tilt * flight + (1 - flight) * 0.3 + arc * x * 0.12, 'ZXY')
      card.scale.set(width3, length, 1)
      const material = card.material as THREE.MeshBasicMaterial
      material.map = map || back
      material.color.copy(dim ? DIM : WHITE)
      const backFace = card.children[0] as THREE.Mesh | undefined
      if (backFace) (backFace.material as THREE.MeshBasicMaterial).map = back
      const floor = seated ? (HAND_HEIGHT - 0.016) * flight : 0
      shadow.position.set(px + 0.05 * (pz - floor), py - 0.1 * (pz - floor), floor + 0.008)
      shadow.rotation.z = tilt * flight
      shadow.scale.set(width3 * 1.2, length * 1.19, 1)
      ;(shadow.material as THREE.MeshBasicMaterial).opacity = 0.43 - arc * 0.31
    }
  })
  return (
    <>
      <ambientLight color="#dcfaff" intensity={1.22 * level} />
      <directionalLight position={[-4, 3, 8]} color={keyLight} intensity={1.82 * level} />
      <directionalLight position={[4, -6, 3]} color={keyLight} intensity={1.1 * level} />
      <pointLight position={[-4, 1, 3]} color={look.accent} intensity={level * (6 + look.glow * 0.21)} />
      <group ref={table}>
        <Furniture look={look} w={10.68} h={tall ? 17 : 7.8} />
      </group>
      <group ref={deck} rotation-z={0.3}>
        <mesh>
          <boxGeometry args={[0.54, 0.74, 0.21]} />
          <meshStandardMaterial color="#ebdcb9" />
        </mesh>
        {Array.from({ length: 7 }, (_, i) => (
          <mesh key={i} position-z={-0.086 + i * 0.028}>
            <boxGeometry args={[0.542, 0.742, 0.005]} />
            <meshBasicMaterial color="#b5a690" />
          </mesh>
        ))}
        <mesh position={[0.03, -0.035, -0.104]}>
          <planeGeometry args={[0.78, 1.02]} />
          <meshBasicMaterial map={maps.shade} transparent opacity={0.6} depthWrite={false} />
        </mesh>
        <mesh position-z={0.107}>
          <planeGeometry args={[0.54, 0.74]} />
          <meshBasicMaterial map={back} />
        </mesh>
      </group>
      <group ref={cards} key={round}>
        {Array.from({ length: count }, (_, i) => (
          <group key={i}>
            <mesh>
              <planeGeometry />
              <meshBasicMaterial transparent depthWrite={false} map={maps.shade} />
            </mesh>
            <mesh>
              <planeGeometry />
              <meshBasicMaterial map={back} alphaTest={0.45} />
              <mesh rotation-y={Math.PI}>
                <planeGeometry />
                <meshBasicMaterial map={back} alphaTest={0.45} />
              </mesh>
            </mesh>
          </group>
        ))}
      </group>
    </>
  )
}

export const TableScene = React.memo(function TableScene({
  failed,
  ...props
}: SceneProps & { failed: () => void }) {
  return (
    <div className="surface" aria-hidden="true">
      <Canvas
        dpr={[1, 2]}
        frameloop="demand"
        gl={{ antialias: true, alpha: true }}
        flat
        onCreated={({ gl }) => {
          // A canvas that was already replaced also loses its context: React Three Fiber
          // drops it on purpose shortly after unmounting. Only the one on screen counts.
          const canvas = gl.domElement
          canvas.addEventListener('webglcontextlost', () => canvas.isConnected && failed(), { once: true })
        }}
      >
        <Scene {...props} />
      </Canvas>
    </div>
  )
})
