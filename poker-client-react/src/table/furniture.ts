import * as THREE from 'three'

export type Shape = 'Racetrack' | 'Oval' | 'Round' | 'Octagon'
export type Profile = Array<[number, number]>
type Paint = (ctx: CanvasRenderingContext2D, w: number, h: number) => void

// Each rail profile is swept around the same rounded table perimeter.
// Profile coordinates are (inset from outside, height above cloth).
const TAU = Math.PI * 2
function rim(t: number, w: number, h: number, inset: number, shape: Shape): [number, number] {
  const exponent = { Racetrack: 0.74, Oval: 0.94, Round: 1, Octagon: 1 }[shape] ?? 1
  let scale = 1
  if (shape === 'Octagon') {
    const x = Math.abs(Math.cos(t)),
      y = Math.abs(Math.sin(t))
    scale = 1 / Math.max(x, y, (x + y) / 1.58)
  }
  const curve = (x: number) => scale * Math.sign(x) * Math.abs(x) ** exponent
  return [(w / 2 - inset) * curve(Math.cos(t)), (h / 2 - inset) * curve(Math.sin(t))]
}

export function sweep(w: number, h: number, profile: Profile, shape: Shape) {
  const vertices: number[] = [],
    indices: number[] = [],
    uv: number[] = [],
    n = profile.length
  for (let i = 0; i <= 256; i++) {
    for (let j = 0; j < n; j++) {
      const [inset, z] = profile[j]
      vertices.push(...rim((i * TAU) / 256, w, h, inset, shape), z)
      uv.push(i / 256, j / (n - 1))
      if (i && j) {
        const k = i * n + j
        indices.push(k - n - 1, k - 1, k, k - n - 1, k, k - n)
      }
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

function texture(w: number, h: number, paint: Paint) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  paint(canvas.getContext('2d')!, w, h)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 4
  return map
}
function grain(ctx: CanvasRenderingContext2D, w: number, h: number, amount: number) {
  const pixels = ctx.getImageData(0, 0, w, h)
  for (let i = 0; i < pixels.data.length; i += 4) {
    const v = (Math.random() - 0.5) * amount
    for (let c = 0; c < 3; c++) pixels.data[i + c] += v
  }
  ctx.putImageData(pixels, 0, 0)
}

export function upholstery(w: number, h: number, shape: Shape, textureStyle: string) {
  const leather = texture(2048, 128, (ctx, width, height) => {
    ctx.fillStyle = '#ededed'
    ctx.fillRect(0, 0, width, height)
    for (let i = 0; i < width; i += 256) {
      ctx.fillStyle = '#4b4b4b'
      ctx.fillRect(i, 0, 3, height)
      ctx.fillStyle = '#888888'
      ctx.fillRect(i + 3, 0, 1, height)
    }
    grain(ctx, width, height, 38)
    ctx.fillStyle = '#ffffff'
    for (let i = 0; i < width; i += 6) for (const j of [37, 91]) ctx.fillRect(i, j, 4, 2)
  })
  const wood = texture(2048, 128, (ctx, width, height) => {
    ctx.fillStyle = '#eeeeee'
    ctx.fillRect(0, 0, width, height)
    for (let y = 0; y < height; y++) {
      ctx.strokeStyle = y % 2 ? '#00000060' : '#ffffff50'
      ctx.beginPath()
      for (let i = 0; i <= width; i += 4)
        ctx.lineTo(i, y + 3 * Math.sin(i * 0.04 + y * 0.36) + 7 * Math.cos(i * 0.008 + y * 0.06))
      ctx.stroke()
    }
    grain(ctx, width, height, 14)
  })
  const felt = texture(w > h ? 2048 : 1024, w > h ? 1024 : 2048, (ctx, width, height) => {
    ctx.translate(width / 2, height / 2)
    ctx.scale(width / w, -height / h)
    const path = (d: number) => {
      ctx.beginPath()
      for (let i = 0; i < 256; i++) ctx.lineTo(...rim((TAU * i) / 256, w, h, d, shape))
      ctx.closePath()
    }
    path(0.535)
    ctx.clip()
    ctx.fillStyle = '#454545'
    ctx.fillRect(-w / 2, -h / 2, w, h)
    for (let i = 0; i <= 60; i++) {
      path(0.48 + i * 0.012)
      ctx.fillStyle = 'rgb(210 210 210 / 5%)'
      ctx.fill()
    }
    const light = ctx.createRadialGradient(0, 0.4, 0, 0, 0.4, w * 0.5)
    light.addColorStop(0, '#ffffffad')
    light.addColorStop(1, '#14141450')
    ctx.fillStyle = light
    ctx.fillRect(-w / 2, -h / 2, w, h)
    ctx.strokeStyle = '#ffffffdd'
    for (const d of [0.91, 0.96]) {
      path(d)
      ctx.lineWidth = d === 0.91 ? 0.015 : 0.007
      ctx.stroke()
    }
    for (let i = 0; i < 16; i++) {
      ctx.save()
      ctx.translate(...rim((TAU * i) / 16, w, h, 0.935, shape))
      ctx.rotate(Math.PI / 4)
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(-0.043, -0.043, 0.086, 0.086)
      ctx.restore()
    }
    if (textureStyle === 'Diamond') {
      ctx.strokeStyle = '#1010101b'
      ctx.lineWidth = 0.012
      for (let x = -24; x < 24; x += 0.26) {
        ctx.beginPath()
        ctx.moveTo(x - 10, -10)
        ctx.lineTo(x + 10, 10)
        ctx.moveTo(x - 10, 10)
        ctx.lineTo(x + 10, -10)
        ctx.stroke()
      }
    }
    grain(ctx, width, height, ({ Classic: 42, Diamond: 25, Suede: 75, Velvet: 17 } as Record<string, number>)[textureStyle] ?? 42)
  })
  return { leather, wood, felt }
}

export function cardTexture(card: number | null, design = 'Crown') {
  return texture(256, 352, (ctx, w, h) => {
    const back = card == null
    ctx.beginPath()
    ctx.roundRect(1, 1, w - 2, h - 2, 18)
    ctx.clip()
    ctx.fillStyle = '#fff9e8'
    ctx.fillRect(0, 0, w, h)
    ctx.textAlign = 'center'
    if (back) {
      const [base, ink, symbol] = ({
        Crown: ['#36162e', '#f8ce88', '♛'],
        Alpine: ['#17342a', '#e9c98b', '▲'],
        Waves: ['#005570', '#acf7ff', '≋'],
        Prism: ['#341056', '#51faff', '◇'],
      } as Record<string, [string, string, string]>)[design] ?? ['#36162e', '#f8ce88', '♛']
      ctx.fillStyle = base
      ctx.fillRect(9, 9, w - 18, h - 18)
      ctx.lineWidth = 2
      ctx.strokeStyle = ink + '50'
      for (let i = -h; i < w; i += 23) {
        ctx.beginPath()
        ctx.moveTo(i, 10)
        ctx.lineTo(i + h, h - 10)
        ctx.moveTo(i, h - 10)
        ctx.lineTo(i + h, 10)
        ctx.stroke()
      }
      ctx.fillStyle = base
      ctx.fillRect(0, 0, 9, h)
      ctx.fillRect(w - 9, 0, 9, h)
      ctx.strokeStyle = ink
      ctx.lineWidth = 5
      ctx.strokeRect(19, 19, w - 38, h - 38)
      ctx.fillStyle = base
      ctx.beginPath()
      ctx.arc(128, 176, 69, 0, TAU)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = ink
      ctx.font = '100px Georgia'
      ctx.fillText(symbol, 128, 210)
    } else {
      const suit = Math.floor(card / 13)
      const rank = '23456789TJQKA'[card % 13].replace('T', '10')
      ctx.fillStyle = suit === 1 || suit === 2 ? '#c01732' : '#131528'
      ctx.font = 'bold 134px Georgia'
      ctx.fillText(rank, 128, 142)
      ctx.font = '182px Georgia'
      ctx.fillText('♣♦♥♠'[suit], 128, 305)
    }
  })
}

export function shadowTexture() {
  return texture(256, 352, (ctx) => {
    ctx.shadowColor = 'black'
    ctx.shadowBlur = 19
    ctx.fillStyle = 'black'
    ctx.beginPath()
    ctx.roundRect(23, 24, 210, 304, 18)
    ctx.fill()
  })
}
