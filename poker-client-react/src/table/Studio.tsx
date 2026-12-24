import { useEffect, useRef, useState, type CSSProperties } from 'react'
import catalog from './themes.json'
import type { Shape } from './furniture'

/**
 * The room around the table and the table's finishes. These are personal: the
 * server knows nothing about them. Every game starts in a room picked from its ID,
 * so everyone at a game sees the same default, and each player can restyle their
 * own view, kept in this browser.
 */

export interface Look {
  theme: ThemeId
  ambience: ThemeId
  effects: boolean
  felt: string
  rail: string
  wood: string
  trim: string
  accent: string
  texture: string
  shape: Shape
  back: string
  emblem: string
  glow: number
  brightness: number
  warmth: number
}

export type ThemeId = keyof typeof catalog.rooms
export interface Theme {
  name: string
  image: string
  /** Same size as the image: opaque where the outdoors shows, transparent over the room. */
  outside: string
  sound: string
  description: string
  effect: string
  style: Omit<Look, 'theme' | 'ambience' | 'effects'>
}

export const themes = catalog.rooms as unknown as Record<ThemeId, Theme>
const keys = Object.keys(themes) as ThemeId[]
const options = catalog.options as Record<string, string[]>
const colors = catalog.colors as Record<string, Record<string, string>>

const fields: Record<string, string> = {
  felt: 'Felt',
  rail: 'Leather rail',
  wood: 'Wood finish',
  trim: 'Metal trim',
  accent: 'Accent light',
  shape: 'Table shape',
  texture: 'Felt texture',
  emblem: 'Center emblem',
  back: 'Card backs',
  brightness: 'Brightness',
  warmth: 'Warmth',
  glow: 'Rail glow',
}
const pick = <T,>(list: T[]): T => list[Math.floor(Math.random() * list.length)]

export function preset(id: ThemeId): Look {
  return { ...themes[id].style, theme: id, ambience: id, effects: true }
}

/** The room a game opens in, the same for everyone at it. */
export function defaultTheme(gameId: string): ThemeId {
  let hash = 0
  for (const ch of gameId) hash = (hash * 31 + ch.charCodeAt(0)) | 0
  return keys[Math.abs(hash) % keys.length]
}

function valid(style: Partial<Look> | null): style is Look {
  if (!style) return false
  const record = style as Record<string, unknown>
  return (
    keys.includes(style.theme as ThemeId) &&
    keys.includes(style.ambience as ThemeId) &&
    typeof style.effects === 'boolean' &&
    Object.keys(colors).every((k) => /^#[0-9a-f]{6}$/i.test(String(record[k]))) &&
    Object.entries(options).every(([key, list]) => list.includes(String(record[key]))) &&
    ['glow', 'brightness', 'warmth'].every((k) => {
      const v = record[k]
      return Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 100
    })
  )
}
function read(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null')
  } catch {
    return null
  }
}
function write(key: string, value: unknown): boolean {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}
interface Saved {
  name: string
  style: Look
}
const presetKey = (me: string) => 'pokerReact.presets:' + me
function saved(me: string): Saved[] {
  const value = read(presetKey(me))
  return Array.isArray(value) ? value.filter((p) => typeof p?.name === 'string' && valid(p.style)) : []
}
function randomized(current: Look): Look {
  const style = preset(pick(keys.filter((id) => id !== current.theme)))
  const finishes = pick(Object.values(themes)).style
  return {
    ...style,
    wood: finishes.wood,
    rail: finishes.rail,
    trim: finishes.trim,
    back: pick(options.back),
    texture: pick(options.texture),
    shape: pick(options.shape) as Shape,
  }
}

function Tiles({ value, onChange }: { value: ThemeId; onChange: (look: Look) => void }) {
  return (
    <div className="themeTiles">
      {keys.map((id) => (
        <button
          type="button"
          key={id}
          aria-pressed={id === value}
          onClick={() => onChange(preset(id))}
          style={{
            backgroundImage: 'linear-gradient(transparent 23%,#050611ef),url(' + themes[id].image + ')',
          }}
        >
          {id === value && <i aria-hidden="true">✓</i>}
          {themes[id].name}
        </button>
      ))}
    </div>
  )
}

export interface AppearanceSettings {
  look: Look
  change: (style: Look | null) => void
  editing: boolean
  edit: (open: boolean) => void
  warning: string
}

export function useAppearance(gameId: string, me: string): AppearanceSettings {
  const host = preset(defaultTheme(gameId))
  const key = JSON.stringify(['pokerReact.style', me, gameId])
  const [look, setLook] = useState<Look>(() => {
    const local = read(key) as Partial<Look> | null
    return valid(local) ? local : host
  })
  const [editing, edit] = useState(false)
  const [warning, warn] = useState('')
  function change(style: Look | null) {
    setLook(style || host)
    warn(write(key, style) ? '' : 'Your changes will last until you leave this table.')
  }
  return { look, change, editing, edit, warning }
}

interface FieldProps<T> {
  field: string
  value: T
  onChange: (value: T) => void
}

function Swatches({ field, value, onChange }: FieldProps<string>) {
  const choices = colors[field]
  return (
    <div className="samples">
      <div>
        {fields[field]}
        <output>{Object.keys(choices).find((k) => choices[k] === value) || value}</output>
      </div>
      <div className="swatches">
        {Object.entries(choices).map(([name, color]) => (
          <button
            key={name}
            style={{ backgroundColor: color }}
            aria-label={fields[field] + ' · ' + name}
            title={name}
            aria-pressed={value === color}
            onClick={() => onChange(color)}
          />
        ))}
        <label className="spectrum" title="Custom color">
          +
          <input
            type="color"
            aria-label={'Custom ' + fields[field]}
            value={value}
            onChange={(e) => onChange(e.target.value)}
          />
        </label>
      </div>
    </div>
  )
}
function Choices({ field, value, onChange }: FieldProps<string>) {
  return (
    <div className="samples">
      {fields[field]}
      <div className={'choices pick-' + field}>
        {options[field].map((v) => (
          <button key={v} aria-pressed={v === value} onClick={() => onChange(v)}>
            {field === 'back' && (
              <span className={'sampleBack ' + v} aria-hidden="true">
                {({ Crown: '♛', Alpine: '▲', Waves: '≋', Prism: '◇' } as Record<string, string>)[v]}
              </span>
            )}
            {v}
          </button>
        ))}
      </div>
    </div>
  )
}
function Range({ field, value, onChange }: FieldProps<number>) {
  return (
    <label className="samples">
      {fields[field]}
      <output>{value}%</output>
      <input type="range" min="0" max="100" value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  )
}

function Presets({ me, look, change }: { me: string; look: Look; change: (look: Look) => void }) {
  const [list, setList] = useState(() => saved(me))
  const [name, setName] = useState('')
  const [status, setStatus] = useState('')
  const duplicate = list.some((p) => p.name.toLowerCase() === name.trim().toLowerCase())
  function storePresets(next: Saved[], text: string) {
    if (!write(presetKey(me), next)) return setStatus('Browser storage unavailable.')
    setStatus(text)
    setList(next)
    setName('')
  }
  return (
    <>
      <form
        className="savePreset"
        onSubmit={(e) => {
          e.preventDefault()
          if (name.trim() && !duplicate) storePresets([{ name: name.trim(), style: look }, ...list], 'Preset saved.')
        }}
      >
        <label>
          Save this look
          <input
            placeholder="Preset name"
            required
            maxLength={32}
            value={name}
            onChange={(e) => {
              setName(e.target.value)
              setStatus('')
            }}
          />
        </label>
        <button className="gold" disabled={!name.trim() || duplicate}>
          Save
        </button>
      </form>
      <p role="status">{duplicate ? 'Choose a different name.' : status || 'Saved in this browser.'}</p>
      {list.map((entry) => (
        <div key={entry.name} className="savedLook">
          <button
            onClick={() => {
              change(entry.style)
              setStatus('Applied ' + entry.name + '.')
            }}
          >
            <span
              style={{
                backgroundImage: 'url(' + themes[entry.style.theme].image + ')',
                borderColor: entry.style.felt,
              }}
            />
            {entry.name}
          </button>
          <button
            aria-label={'Delete ' + entry.name}
            onClick={() =>
              storePresets(
                list.filter((v) => v !== entry),
                'Preset deleted.'
              )
            }
          >
            ×
          </button>
        </div>
      ))}
    </>
  )
}

export function Studio({ settings, me }: { settings: AppearanceSettings; me: string }) {
  const { look, change, edit, warning } = settings
  const [tab, switchTab] = useState('Room')
  const close = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    close.current?.focus({ preventScroll: true })
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('dialog[open],.reactionWheel,.cancelToss')) edit(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [edit])
  function field<K extends keyof Look>(key: K): FieldProps<Look[K]> {
    return { field: key, value: look[key], onChange: (value) => change({ ...look, [key]: value }) }
  }
  return (
    <aside className="studio" aria-label="Customize table">
      <div className="studioHead">
        <div>
          <small>PERSONAL VIEW</small>
          <h2>Customize table</h2>
        </div>
        <button aria-label="Close customization" ref={close} onClick={() => edit(false)}>
          ×
        </button>
      </div>
      <div className="studioTabs">
        {['Room', 'Table', 'Cards', 'Presets'].map((t) => (
          <button key={t} aria-pressed={tab === t} onClick={() => switchTab(t)}>
            {t}
          </button>
        ))}
      </div>
      <div className="studioBody" key={tab}>
        {warning && <p role="status">{warning}</p>}
        {tab === 'Room' && (
          <>
            <Tiles value={look.theme} onChange={change} />
            <p>Choosing a room applies its matching table and sound. Only you see your changes.</p>
            <Range {...field('brightness')} />
            <Range {...field('warmth')} />
            <label className="fxToggle">
              Environmental effects
              <input
                type="checkbox"
                checked={look.effects}
                onChange={(e) => field('effects').onChange(e.target.checked)}
              />
            </label>
            <label className="samples">
              Soundscape
              <select
                value={look.ambience}
                onChange={(e) => field('ambience').onChange(e.target.value as ThemeId)}
              >
                {keys.map((k) => (
                  <option key={k} value={k}>
                    {themes[k].description}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        {tab === 'Table' && (
          <>
            <Swatches {...field('felt')} />
            <Choices {...field('texture')} />
            <Choices {...(field('shape') as FieldProps<string>)} />
            {(['rail', 'wood', 'trim', 'accent'] as const).map((k) => (
              <Swatches key={k} {...field(k)} />
            ))}
            <Range {...field('glow')} />
          </>
        )}
        {tab === 'Cards' && (
          <>
            <Choices {...field('back')} />
            <Choices {...field('emblem')} />
          </>
        )}
        {tab === 'Presets' && <Presets me={me} look={look} change={change} />}
      </div>
      <div className="studioFoot">
        <button onClick={() => change(null)}>Room default</button>
        <button onClick={() => change(randomized(look))}>Shuffle look</button>
      </div>
    </aside>
  )
}

export function Environment({ look }: { look: Look }) {
  const theme = themes[look.theme]
  return (
    <div className="ambience" aria-hidden="true">
      <div
        className="scenery"
        key={look.theme}
        style={{
          backgroundImage: 'url(' + theme.image + ')',
          filter: 'brightness(' + (0.36 + look.brightness * 0.009) + ')',
        }}
      />
      {look.effects && (
        <div
          className={'environment ' + theme.effect}
          style={{ '--outside': 'url(' + theme.outside + ')' } as CSSProperties}
        />
      )}
    </div>
  )
}
