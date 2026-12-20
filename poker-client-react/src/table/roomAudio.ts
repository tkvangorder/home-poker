// Short, locally synthesized effects. Variations are rendered once, then each event
// schedules a source on the audio clock instead of using one timer per card.

export type Bus = 'room' | 'chips' | 'cards' | 'reactions'
export interface Mix extends Record<Bus, number> {
  muted: boolean
}
/** One note of a reaction: [offsetMs, startHz, endHz, durationMs, waveform?]. A 0 Hz start plays a paper noise. */
export type Note = [number, number, number, number, OscillatorType?]

const rand = (lo: number, hi: number) => lo + Math.random() * (hi - lo)

function sample(ctx: AudioContext, seconds: number, paint: (t: number, noise: number) => number) {
  const buffer = ctx.createBuffer(1, Math.round(seconds * ctx.sampleRate), ctx.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = paint(i / ctx.sampleRate, rand(-1, 1))
  return buffer
}
function paper(ctx: AudioContext) {
  let previous = 0,
    low = 0
  const rate = rand(30, 56)
  return sample(ctx, 0.21, (t, noise) => {
    low += 0.48 * (noise - low)
    const hiss = low - previous
    previous += 0.21 * hiss
    const flutter = 0.72 + 0.28 * Math.sin(t * rate)
    return hiss * flutter * Math.sin((t * Math.PI) / 0.21) ** 2
  })
}
function tap(ctx: AudioContext) {
  const pitch = rand(140, 212)
  return sample(
    ctx,
    0.12,
    (t, noise) =>
      0.62 * noise * Math.exp(-150 * t) +
      0.38 * Math.sin(6.28 * t * (pitch + 120 * Math.exp(-85 * t))) * Math.exp(-46 * t)
  )
}
function ceramic(ctx: AudioContext) {
  const f = rand(1760, 2220) * Math.PI * 2
  return sample(
    ctx,
    0.085,
    (t, n) =>
      n * 0.34 * Math.exp(-530 * t) +
      Math.sin(f * t) * 0.29 * Math.exp(-92 * t) +
      Math.sin(f * 1.64 * t) * 0.26 * Math.exp(-136 * t) +
      Math.sin(f * 0.42 * t) * 0.2 * Math.exp(-275 * t)
  )
}

export type RoomAudio = ReturnType<typeof createRoomAudio>

export function createRoomAudio() {
  const ctx = new AudioContext()
  const master = ctx.createGain()
  const compressor = ctx.createDynamicsCompressor()
  master.connect(compressor).connect(ctx.destination)
  const buses = {} as Record<Bus, GainNode>
  for (const key of ['room', 'chips', 'cards', 'reactions'] as Bus[]) {
    const bus = ctx.createGain()
    bus.connect(master)
    buses[key] = bus
  }
  const reflections = ctx.createConvolver()
  const impulse = ctx.createBuffer(2, Math.round(ctx.sampleRate * 0.6), ctx.sampleRate)
  for (let i = 0; i < 2; i++) {
    const channel = impulse.getChannelData(i)
    for (let k = 0; k < channel.length; k++) channel[k] = rand(-1, 1) * Math.exp((-8 * k) / channel.length)
  }
  reflections.buffer = impulse
  const wet = ctx.createGain()
  wet.gain.value = 0.16
  buses.cards.connect(reflections)
  buses.chips.connect(reflections)
  buses.reactions.connect(reflections)
  reflections.connect(wet).connect(master)
  const variants = (fn: (ctx: AudioContext) => AudioBuffer) => Array.from({ length: 6 }, () => fn(ctx))
  const slides = variants(paper),
    taps = variants(tap),
    clinks = variants(ceramic)
  function play(samples: AudioBuffer[], bus: Bus, time: number, pan: number, volume: number) {
    const source = ctx.createBufferSource(),
      gain = ctx.createGain(),
      panner = ctx.createStereoPanner()
    source.buffer = samples[Math.floor(rand(0, samples.length))]
    source.playbackRate.value = rand(0.91, 1.11)
    gain.gain.value = volume
    panner.pan.value = pan
    source.connect(gain).connect(panner).connect(buses[bus])
    source.start(time)
  }
  /** A handful of chips riffled somewhere in the room. */
  function shuffle(pan = rand(-0.8, 0.8), count = Math.floor(rand(6, 13)), volume = 1) {
    let t = ctx.currentTime + 0.06
    for (let i = 0; i < count; i++) {
      t += rand(0.021, 0.052)
      play(clinks, 'chips', t, pan, rand(0.13, 0.32) * volume)
      play(clinks, 'chips', t + rand(0.006, 0.016), pan, 0.09 * volume)
    }
    play(clinks, 'chips', t + 0.13, pan, 0.29 * volume)
  }
  // Other tables in the room, now and then.
  let timer: ReturnType<typeof setTimeout>
  function nearby() {
    shuffle(rand(-0.8, 0.8), Math.floor(rand(6, 13)), 0.55)
    timer = setTimeout(nearby, rand(4600, 11400))
  }
  timer = setTimeout(nearby, 950)
  let activeTrack: { source: AudioBufferSourceNode; gain: GainNode } | null = null
  let pending: AbortController | undefined
  let requested: string | undefined
  async function ambience(url: string | undefined) {
    if (url === requested) return
    requested = url
    pending?.abort()
    const job = new AbortController()
    pending = job
    try {
      let next: typeof activeTrack = null
      if (url) {
        const response = await fetch(url, { signal: job.signal })
        if (!response.ok) throw new Error('Missing room audio')
        const buffer = await ctx.decodeAudioData(await response.arrayBuffer())
        if (job.signal.aborted) return
        const source = ctx.createBufferSource(),
          gain = ctx.createGain()
        source.buffer = buffer
        source.loop = true
        gain.gain.value = 0
        gain.gain.setTargetAtTime(1, ctx.currentTime, 0.24)
        source.connect(gain).connect(buses.room)
        source.start(0, rand(0, buffer.duration))
        next = { source, gain }
      }
      if (activeTrack) {
        activeTrack.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.15)
        activeTrack.source.stop(ctx.currentTime + 0.85)
      }
      activeTrack = next
    } catch (err) {
      if (!job.signal.aborted) {
        requested = undefined
        console.warn('Room audio unavailable', err)
      }
    }
  }
  let muted = false
  function resume() {
    ctx.resume().catch((err) => {
      if (ctx.state !== 'closed') console.warn(err)
    })
  }
  function visibility() {
    if (document.hidden) ctx.suspend()
    else if (!muted) resume()
  }
  document.addEventListener('visibilitychange', visibility)
  const silent = () => muted || document.hidden
  function tone(bus: Bus, at: number, start: number, end: number, seconds: number, pan: number, wave: OscillatorType, peak: number) {
    const source = ctx.createOscillator(),
      envelope = ctx.createGain(),
      stereo = ctx.createStereoPanner()
    source.type = wave
    source.frequency.setValueAtTime(start, at)
    source.frequency.exponentialRampToValueAtTime(end, at + seconds)
    envelope.gain.setValueAtTime(0, at)
    envelope.gain.linearRampToValueAtTime(peak, at + 0.012)
    envelope.gain.exponentialRampToValueAtTime(0.0001, at + seconds)
    stereo.pan.value = pan
    source.connect(envelope).connect(stereo).connect(buses[bus])
    source.start(at)
    source.stop(at + seconds)
  }
  return {
    ambience,
    mix(settings: Mix) {
      muted = settings.muted
      const at = ctx.currentTime
      master.gain.setTargetAtTime(muted ? 0 : 0.86, at, 0.02)
      for (const key of Object.keys(buses) as Bus[]) buses[key].gain.setTargetAtTime(settings[key] / 100, at, 0.04)
      if (!muted && !document.hidden) resume()
    },
    /** Cards sliding out (or turning over) one after another, panned toward each seat. */
    deal({ spacing, duration }: { spacing: number; duration: number }, pans: number[], flip: boolean) {
      if (silent()) return
      const now = ctx.currentTime + 0.01
      pans.forEach((pan, i) => {
        const t = now + spacing * i
        play(slides, 'cards', t, flip ? pan : -0.36, flip ? 0.33 : 0.48)
        play(taps, 'cards', t + duration - 0.02, pan, flip ? 0.31 : 0.5)
      })
    },
    /** Chips going into the pot from a seat; bigger bets riffle longer. */
    chips(pan: number, weight = 1) {
      if (silent()) return
      shuffle(pan, Math.round(4 + Math.min(10, weight * 3)), 1.15)
    },
    /** The pot pushed to a winner. */
    sweep(pan: number) {
      if (silent()) return
      shuffle(pan * 0.5, 16, 1.2)
      shuffle(pan, 9, 0.9)
    },
    /** A short rising flourish when this player wins a pot, `delay` seconds from now. */
    fanfare(delay = 0) {
      if (silent()) return
      const at = ctx.currentTime + 0.02 + delay
      ;[523, 659, 784, 1047].forEach((note, i) =>
        tone('chips', at + i * 0.085, note, note, i === 3 ? 0.9 : 0.35, 0, 'triangle', 0.1)
      )
    },
    /** A soft two-note bell when the action reaches this player. */
    chime() {
      if (silent()) return
      const at = ctx.currentTime + 0.02
      tone('cards', at, 784, 784, 0.5, 0, 'sine', 0.11)
      tone('cards', at + 0.12, 1175, 1175, 0.7, 0, 'sine', 0.09)
    },
    reaction(score: Note[], pan: number, flightMs: number) {
      if (silent()) return
      const impact = ctx.currentTime + flightMs / 1000
      for (const [offset, start, end, ms, wave = 'sine'] of score) {
        if (offset < 0 && !flightMs) continue
        const at = Math.max(ctx.currentTime, impact + offset / 1000),
          length = ms / 1000
        if (!start) {
          play(slides, 'reactions', at, pan, 0.7)
          continue
        }
        tone('reactions', at, start, end, length, pan, wave, wave === 'sine' ? 0.16 : 0.08)
      }
    },
    close() {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', visibility)
      pending?.abort()
      ctx.close()
    },
  }
}
