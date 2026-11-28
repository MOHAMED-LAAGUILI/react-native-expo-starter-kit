/// <reference types="node" />
/**
 * Pure helpers for the narrated tour (script/record-demo.ts): scene timing from
 * Maestro's debug output, line scheduling, WebVTT subtitles and the generated
 * music bed. No ffmpeg, adb or Piper here, so it is unit-tested.
 */

export type Scene = { id: string, text: Record<string, string> }
export type Narration = {
  /** Piper voice per language (rhasspy/piper-voices names). */
  voices: Record<string, string>
  /** Piper speaking rate per language (`--length-scale`; below 1 = faster). */
  lengthScale?: Record<string, number>
  scenes: Scene[]
}
export type Cue = { id: string, start: number, end: number, text: string }

/** Labels in the tour flow that start a scene: `label: scene:<id>`. */
export const SCENE_LABEL = /^scene:([\w-]+)$/

type MaestroEntry = { command?: Record<string, { label?: unknown }>, metadata?: { timestamp?: unknown } }

/**
 * Start time (epoch ms) of every `scene:<id>` label in Maestro's
 * `commands*.json` (written with `maestro test --debug-output <dir>`).
 * Each entry is `{ command: { <type>: { …, label } }, metadata: { timestamp } }`.
 * The first occurrence of a label wins.
 */
export function sceneTimestamps(commandsJson: string): Map<string, number> {
  const found = new Map<string, number>()
  let entries: unknown
  try {
    entries = JSON.parse(commandsJson)
  }
  catch {
    return found
  }
  if (!Array.isArray(entries))
    return found
  for (const entry of entries as MaestroEntry[]) {
    const timestamp = entry?.metadata?.timestamp
    if (typeof timestamp !== 'number' || !entry.command)
      continue
    for (const body of Object.values(entry.command)) {
      const label = typeof body?.label === 'string' ? body.label.match(SCENE_LABEL) : null
      if (label && !found.has(label[1]))
        found.set(label[1], timestamp)
    }
  }
  return found
}

/**
 * When each line is spoken. A line starts at its scene (seconds into the
 * video), but never before the previous line has finished plus `gap`; if it
 * slips more than `maxLate` seconds past its scene it is reported, because the
 * voice then talks over the wrong screen (shorten the line or slow the tour).
 * Scenes without a time are spread after the last timed one.
 */
export function scheduleCues(
  lines: { id: string, text: string, seconds: number }[],
  sceneStart: Map<string, number>,
  options: { gap?: number, maxLate?: number } = {},
): { cues: Cue[], late: { id: string, by: number }[] } {
  const gap = options.gap ?? 0.35
  const maxLate = options.maxLate ?? 1.5
  const cues: Cue[] = []
  const late: { id: string, by: number }[] = []
  let cursor = 0
  for (const line of lines) {
    const wanted = sceneStart.get(line.id) ?? cursor + gap
    const start = Math.max(wanted, cues.length ? cursor + gap : wanted)
    if (start - wanted > maxLate)
      late.push({ id: line.id, by: Math.round((start - wanted) * 10) / 10 })
    const end = start + line.seconds
    cues.push({ id: line.id, start: round(start), end: round(end), text: line.text })
    cursor = end
  }
  return { cues, late }
}

function round(s: number): number {
  return Math.round(s * 1000) / 1000
}

function vttTime(seconds: number): string {
  const ms = Math.max(0, Math.round(seconds * 1000))
  const h = Math.floor(ms / 3_600_000)
  const m = Math.floor((ms % 3_600_000) / 60_000)
  const s = Math.floor((ms % 60_000) / 1000)
  const pad = (n: number, w = 2) => String(n).padStart(w, '0')
  return `${pad(h)}:${pad(m)}:${pad(s)}.${pad(ms % 1000, 3)}`
}

/** WebVTT subtitles for the spoken lines. */
export function toVtt(cues: Cue[]): string {
  const blocks = cues.map((cue, i) => `${i + 1}\n${vttTime(cue.start)} --> ${vttTime(cue.end)}\n${cue.text}`)
  return `WEBVTT\n\n${blocks.join('\n\n')}\n`
}

const NOTE = (midi: number) => 440 * 2 ** ((midi - 69) / 12)

/**
 * An ffmpeg `aevalsrc` expression for a calm pad: I–V–vi–IV in C, one chord
 * every `chordSeconds`, each swelling in and out (sin envelope, so chord
 * changes never click). Synthesised from sines — no third-party rights.
 */
export function padExpression(chordSeconds = 4): string {
  const chords = [[48, 52, 55, 60], [43, 47, 50, 55], [45, 48, 52, 57], [41, 45, 48, 53]] // C, G, Am, F
  const bar = chords.length * chordSeconds
  const parts = chords.map((notes, i) => {
    const sines = notes.map((n, j) => `${(j === 0 ? 0.09 : 0.06).toFixed(2)}*sin(2*PI*${NOTE(n).toFixed(3)}*t)`).join('+')
    return `between(mod(t,${bar}),${i * chordSeconds},${(i + 1) * chordSeconds})*(${sines})`
  })
  return `(${parts.join('+')})*pow(sin(PI*mod(t,${chordSeconds})/${chordSeconds}),0.7)`
}

/** Length in seconds of a PCM WAV file (what Piper writes), from its header. */
export function wavSeconds(wav: Uint8Array): number {
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength)
  const tag = (at: number) => String.fromCharCode(wav[at], wav[at + 1], wav[at + 2], wav[at + 3])
  if (wav.length < 12 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE')
    throw new Error('not a WAV file')
  let byteRate = 0
  for (let at = 12; at + 8 <= wav.length;) {
    const id = tag(at)
    const size = view.getUint32(at + 4, true)
    if (id === 'fmt ')
      byteRate = view.getUint32(at + 16, true)
    else if (id === 'data' && byteRate > 0)
      return Math.min(size, wav.length - at - 8) / byteRate
    at += 8 + size + (size % 2)
  }
  throw new Error('WAV file has no data chunk')
}

/** Piper voice name → its two files on huggingface.co/rhasspy/piper-voices. */
export function piperVoiceUrls(voice: string): { onnx: string, json: string } {
  const m = voice.match(/^(([a-z]{2,3})_[A-Z]{2})-([\w]+)-(x_low|low|medium|high)$/)
  if (!m)
    throw new Error(`"${voice}" is not a Piper voice name like en_US-ljspeech-high`)
  const [, locale, family, speaker, quality] = m
  const base = `https://huggingface.co/rhasspy/piper-voices/resolve/main/${family}/${locale}/${speaker}/${quality}/${voice}`
  return { onnx: `${base}.onnx`, json: `${base}.onnx.json` }
}

/** Is `value` an http(s) URL (fetched with yt-dlp) rather than a local file? */
export function isUrl(value: string): boolean {
  return /^https?:\/\//i.test(value)
}
