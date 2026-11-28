#!/usr/bin/env node
/// <reference types="node" />
/**
 * Records a narrated guided tour of the app and puts it in the README.
 *
 *   1. starts a screen recording on the connected device
 *        Android: `adb shell screenrecord` (emulator or phone)
 *        iOS:     `xcrun simctl io booted recordVideo` (Simulator, macOS only)
 *   2. drives the app through .maestro/demo/tour.yaml with Maestro, keeping its
 *      debug output: the steps labelled `scene:<id>` give each scene's time
 *   3. voice-over: reads .maestro/demo/narration.json and speaks each scene's
 *      line with Piper (open-source, offline TTS; voices downloaded once from
 *      huggingface.co/rhasspy/piper-voices), placed at its scene's time
 *   4. music bed under the voice, ducked while it speaks:
 *        generated (default) — a calm pad ffmpeg synthesises itself, no rights
 *        <file> or <url>     — a local file, or anything yt-dlp can fetch
 *   5. optional intro clip (<file> or <url>, via yt-dlp) before the tour
 *   6. ffmpeg writes
 *        docs/assets/demo.gif  — silent, plays inline on GitHub (≤ ~9 MB)
 *        docs/assets/demo.mp4  — H.264 + AAC voice-over + soft subtitles
 *        docs/assets/demo.<lang>.vtt — the subtitles on their own
 *   7. rewrites the README block between <!-- demo:start --> and <!-- demo:end -->
 *
 * Needs: a device with the dev build installed, Metro in E2E mode
 * (`pnpm run e2e:metro` in another terminal), Maestro and ffmpeg on PATH;
 * Piper for the voice (`pip install piper-tts`, or set PIPER_BIN), yt-dlp only
 * for URLs (`winget install yt-dlp` / `brew install yt-dlp` / `pip install yt-dlp`).
 *
 * Usage:
 *   pnpm run demo:record                          # android, English voice, generated music
 *   pnpm run demo:record -- --lang fr             # French voice-over and subtitles
 *   pnpm run demo:record -- --lang none --music none   # silent, like before
 *   pnpm run demo:record -- --music ./bed.mp3
 *   pnpm run demo:record -- --music <url> --music-credit "Title — Artist (CC BY 4.0)"
 *   pnpm run demo:record -- --intro <url|file> --intro-credit "…" [--intro-seconds 4]
 *   pnpm run demo:record -- --skip-record         # re-narrate / re-mix the last recording
 *   pnpm run demo:record -- --offset 0.3          # nudge every line later (seconds)
 *   pnpm run demo:record -- --platform ios --width 360 --fps 12
 *
 * Rights: music or an intro from a URL is only used with --music-credit /
 * --intro-credit, which the README shows. Use material you may redistribute
 * (your own, CC0/CC BY, or a library whose licence allows it).
 */

import type { ChildProcess } from 'node:child_process'
import { spawn as spawnAsync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { type Cue, isUrl, type Narration, padExpression, piperVoiceUrls, sceneTimestamps, scheduleCues, toVtt, wavSeconds } from './lib/demo-audio.ts'
import { spawn } from './lib/spawn.ts'

const ROOT = process.cwd()
const argv = process.argv.slice(2)
const flag = (name: string, fallback: string) => {
  const i = argv.indexOf(name)
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback
}
const PLATFORM = flag('--platform', 'android')
const WIDTH = Number(flag('--width', '360'))
const FPS = Number(flag('--fps', '12'))
const LANG = flag('--lang', 'en')
const MUSIC = flag('--music', 'generated')
const MUSIC_CREDIT = flag('--music-credit', '')
const INTRO = flag('--intro', '')
const INTRO_CREDIT = flag('--intro-credit', '')
const INTRO_SECONDS = Number(flag('--intro-seconds', '4'))
const OFFSET = Number(flag('--offset', '0'))
const PIPER = flag('--piper', process.env.PIPER_BIN ?? 'piper')

const OUT_DIR = path.join(ROOT, 'docs', 'assets')
const WORK = path.join(ROOT, 'dist', 'demo')
const RAW = path.join(WORK, `raw-${PLATFORM}.mp4`)
const TIMINGS = path.join(WORK, `timings-${PLATFORM}.json`)
const GIF = path.join(OUT_DIR, 'demo.gif')
const MP4 = path.join(OUT_DIR, 'demo.mp4')
const NARRATION = path.join(ROOT, '.maestro', 'demo', 'narration.json')
const MAX_GIF_BYTES = 9 * 1024 * 1024
// screenrecord / recordVideo start a moment after they are spawned.
const RECORD_LATENCY_MS = 600
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
const APP_ID: string = pkg.scripts['e2e:android'].match(/APP_ID=(\S+)/)?.[1] ?? 'com.rntemplate.app'

function fail(message: string): never {
  console.error(`\n✖ ${message}`)
  process.exit(1)
}

function need(command: string, args: string[], hint: string): void {
  if (spawn(command, args).status !== 0)
    fail(`${command} not found — ${hint}`)
}

function ffmpeg(args: string[], what: string): void {
  const result = spawn('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', ...args])
  if (result.status !== 0)
    fail(`ffmpeg could not ${what}:\n${result.stderr}`)
}

function probeSeconds(file: string): number {
  const out = spawn('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).stdout.trim()
  const seconds = Number(out)
  if (!Number.isFinite(seconds))
    fail(`ffprobe could not read the length of ${path.relative(ROOT, file)}.`)
  return seconds
}

function hasAudio(file: string): boolean {
  return spawn('ffprobe', ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', file]).stdout.trim() !== ''
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

// ── 1–2. Record ──────────────────────────────────────────────────────────────

function runTour(platform: string): { ok: boolean, debugDir: string } {
  const debugDir = path.join(WORK, 'maestro')
  fs.rmSync(debugDir, { recursive: true, force: true })
  const tour = spawn('maestro', ['test', '--platform', platform, '--debug-output', debugDir, '-e', `APP_ID=${APP_ID}`, '.maestro/demo/tour.yaml'], { cwd: ROOT, stdio: 'inherit' })
  return { ok: tour.status === 0, debugDir }
}

async function recordAndroid(): Promise<{ startedAt: number, debugDir: string }> {
  const remote = '/sdcard/rn-demo.mp4'
  spawn('adb', ['shell', 'rm', '-f', remote])
  console.log('● Recording the device screen…')
  const startedAt = Date.now() + RECORD_LATENCY_MS
  const recorder: ChildProcess = spawnAsync('adb', ['shell', 'screenrecord', '--bit-rate', '8000000', '--time-limit', '175', remote], { stdio: 'ignore' })
  await sleep(1500)
  const tour = runTour('android')
  spawn('adb', ['shell', 'pkill', '-INT', 'screenrecord']) // SIGINT finalises the mp4
  await new Promise(resolve => recorder.once('exit', resolve))
  await sleep(1500)
  if (!tour.ok)
    fail('The tour flow failed — fix it (or the app) before recording. Nothing was changed.')
  fs.mkdirSync(WORK, { recursive: true })
  if (spawn('adb', ['pull', remote, RAW], { stdio: 'inherit' }).status !== 0)
    fail('Could not pull the recording from the device.')
  return { startedAt, debugDir: tour.debugDir }
}

async function recordIos(): Promise<{ startedAt: number, debugDir: string }> {
  if (process.platform !== 'darwin')
    fail('iOS recording needs the iOS Simulator (macOS).')
  fs.mkdirSync(WORK, { recursive: true })
  console.log('● Recording the booted Simulator…')
  const startedAt = Date.now() + RECORD_LATENCY_MS
  const recorder = spawnAsync('xcrun', ['simctl', 'io', 'booted', 'recordVideo', '--codec', 'h264', '--force', RAW], { stdio: 'ignore' })
  await sleep(1500)
  const tour = runTour('ios')
  recorder.kill('SIGINT')
  await new Promise(resolve => recorder.once('exit', resolve))
  if (!tour.ok)
    fail('The tour flow failed — fix it (or the app) before recording. Nothing was changed.')
  return { startedAt, debugDir: tour.debugDir }
}

/** Seconds into the recording at which each `scene:<id>` step started. */
function saveTimings(startedAt: number, debugDir: string): void {
  const files: string[] = []
  const walk = (dir: string) => {
    for (const entry of fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }) : []) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory())
        walk(full)
      else if (/^commands.*\.json$/.test(entry.name))
        files.push(full)
    }
  }
  walk(debugDir)
  const offsets: Record<string, number> = {}
  for (const file of files) {
    for (const [id, ms] of sceneTimestamps(fs.readFileSync(file, 'utf8')))
      offsets[id] ??= Math.max(0, (ms - startedAt) / 1000)
  }
  if (Object.keys(offsets).length === 0)
    console.warn('⚠ No scene:<id> labels found in Maestro\'s debug output — lines will play back to back.')
  fs.writeFileSync(TIMINGS, `${JSON.stringify(offsets, null, 2)}\n`)
}

// ── 3. Voice-over ────────────────────────────────────────────────────────────

async function download(url: string, file: string): Promise<void> {
  const res = await fetch(url)
  if (!res.ok)
    fail(`Download failed (${res.status}): ${url}`)
  fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()))
}

async function voiceModel(voice: string): Promise<string> {
  const dir = path.join(WORK, 'voices')
  fs.mkdirSync(dir, { recursive: true })
  const onnx = path.join(dir, `${voice}.onnx`)
  if (!fs.existsSync(onnx) || !fs.existsSync(`${onnx}.json`)) {
    const urls = piperVoiceUrls(voice)
    console.log(`↓ Piper voice ${voice} (once, cached in dist/demo/voices)`)
    await download(urls.json, `${onnx}.json`)
    await download(urls.onnx, onnx)
  }
  return onnx
}

/** Speaks every scene's line; returns the timed cues and the WAV per cue. */
async function narrate(videoSeconds: number): Promise<{ cues: Cue[], wavs: string[] } | null> {
  if (LANG === 'none')
    return null
  if (spawn(PIPER, ['--help']).status !== 0)
    fail(`Piper not found (${PIPER}) — \`pip install piper-tts\` (or set PIPER_BIN / --piper), or pass --lang none for a silent tour.`)
  const narration = JSON.parse(fs.readFileSync(NARRATION, 'utf8')) as Narration
  const voice = flag('--voice', narration.voices[LANG] ?? '')
  if (!voice)
    fail(`narration.json has no voice for "${LANG}".`)
  const model = await voiceModel(voice)
  const dir = path.join(WORK, 'narration', LANG)
  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(dir, { recursive: true })

  const lines: { id: string, text: string, seconds: number }[] = []
  const wavs: string[] = []
  for (const [i, scene] of narration.scenes.entries()) {
    const text = scene.text[LANG]
    if (!text)
      continue
    const wav = path.join(dir, `${String(i).padStart(2, '0')}-${scene.id}.wav`)
    const rate = narration.lengthScale?.[LANG]
    const result = spawn(PIPER, ['-m', model, '-f', wav, ...(rate ? ['--length-scale', String(rate)] : [])], { input: text })
    if (result.status !== 0 || !fs.existsSync(wav))
      fail(`Piper failed on scene "${scene.id}":\n${result.stderr}`)
    lines.push({ id: scene.id, text, seconds: wavSeconds(fs.readFileSync(wav)) })
    wavs.push(wav)
  }

  const timings: Record<string, number> = fs.existsSync(TIMINGS) ? JSON.parse(fs.readFileSync(TIMINGS, 'utf8')) : {}
  const starts = new Map(Object.entries(timings).map(([id, s]) => [id, s + OFFSET]))
  const { cues, late } = scheduleCues(lines, starts)
  for (const cue of cues)
    console.log(`  ${cue.start.toFixed(1).padStart(5)}s–${cue.end.toFixed(1).padStart(5)}s  ${cue.id}`)
  for (const { id, by } of late)
    console.warn(`⚠ "${id}" starts ${by}s after its screen — shorten the line or slow the tour.`)
  const last = cues.at(-1)
  if (last && last.end > videoSeconds)
    console.warn(`⚠ The narration runs ${(last.end - videoSeconds).toFixed(1)}s past the end of the recording — it is cut off.`)
  return { cues, wavs }
}

// ── 4–5. Music and intro (yt-dlp for URLs) ───────────────────────────────────

function fetchWithYtDlp(url: string, kind: 'audio' | 'video'): string {
  need('yt-dlp', ['--version'], 'install it (winget install yt-dlp / brew install yt-dlp / pip install yt-dlp).')
  const dir = path.join(WORK, 'media')
  fs.mkdirSync(dir, { recursive: true })
  const stem = `${kind}-${crypto.createHash('sha1').update(url).digest('hex').slice(0, 10)}`
  const cached = fs.readdirSync(dir).find(f => f.startsWith(`${stem}.`))
  if (cached)
    return path.join(dir, cached)
  const format = kind === 'audio'
    ? ['-f', 'bestaudio/best', '-x', '--audio-format', 'wav']
    : ['-f', 'bv*[height<=1080]+ba/b[height<=1080]/b', '--merge-output-format', 'mp4']
  console.log(`↓ yt-dlp (${kind}): ${url}`)
  const result = spawn('yt-dlp', ['--no-playlist', ...format, '-o', path.join(dir, `${stem}.%(ext)s`), url], { stdio: 'inherit' })
  const file = fs.readdirSync(dir).find(f => f.startsWith(`${stem}.`) && !f.endsWith('.part'))
  if (result.status !== 0 || !file)
    fail(`yt-dlp could not fetch ${url}`)
  return path.join(dir, file)
}

function resolveMedia(value: string, kind: 'audio' | 'video', credit: string, option: string): string {
  if (isUrl(value)) {
    if (!credit)
      fail(`${option} from a URL needs ${option}-credit "Title — Author (licence)": only use material you may redistribute; the README credits it.`)
    return fetchWithYtDlp(value, kind)
  }
  const file = path.resolve(ROOT, value)
  if (!fs.existsSync(file))
    fail(`${option}: ${value} not found.`)
  return file
}

/** The voice + music mix for a video of `seconds`; null when silent. */
function mixAudio(seconds: number, narration: { cues: Cue[], wavs: string[] } | null): string | null {
  if (!narration && MUSIC === 'none')
    return null
  const out = path.join(WORK, `mix-${LANG}.wav`)
  const inputs: string[] = []
  const filters: string[] = []
  let voice = ''
  if (narration) {
    narration.wavs.forEach((wav, i) => {
      inputs.push('-i', wav)
      const ms = Math.round(narration.cues[i].start * 1000)
      filters.push(`[${i}:a]aresample=48000,adelay=${ms}|${ms},apad[v${i}]`)
    })
    filters.push(`${narration.wavs.map((_, i) => `[v${i}]`).join('')}amix=inputs=${narration.wavs.length}:normalize=0:duration=longest,atrim=0:${seconds}[voice]`)
    voice = '[voice]'
  }
  let music = ''
  if (MUSIC !== 'none') {
    const n = narration ? narration.wavs.length : 0
    if (MUSIC === 'generated') {
      inputs.push('-f', 'lavfi', '-i', `aevalsrc='${padExpression()}':s=48000:d=${Math.ceil(seconds)}`)
      filters.push(`[${n}:a]lowpass=f=2200,aecho=0.8:0.7:120:0.25,volume=1.6[m0]`)
    }
    else {
      inputs.push('-stream_loop', '-1', '-i', resolveMedia(MUSIC, 'audio', MUSIC_CREDIT, '--music'))
      filters.push(`[${n}:a]aresample=48000,volume=0.35[m0]`)
    }
    const fadeOut = Math.max(0, seconds - 2.5)
    filters.push(`[m0]atrim=0:${seconds},afade=t=in:d=1.5,afade=t=out:st=${fadeOut}:d=2.5[bed]`)
    music = '[bed]'
  }
  if (voice && music) {
    filters.push('[voice]asplit[vmix][vkey]')
    filters.push('[bed][vkey]sidechaincompress=threshold=0.03:ratio=8:attack=20:release=450[ducked]')
    filters.push('[ducked][vmix]amix=inputs=2:normalize=0:duration=first,loudnorm=I=-16:TP=-1.5:LRA=11[out]')
  }
  else {
    filters.push(`${voice || music}loudnorm=I=-16:TP=-1.5:LRA=11[out]`)
  }
  ffmpeg([...inputs, '-filter_complex', filters.join(';'), '-map', '[out]', '-ar', '48000', '-ac', '2', out], 'mix the voice-over and music')
  return out
}

// ── 6. Encode ────────────────────────────────────────────────────────────────

/** Two-pass palette GIF; shrinks width/fps until it fits GitHub's inline limit. */
function encodeGif(): { width: number, fps: number } {
  let width = WIDTH
  let fps = FPS
  for (let attempt = 0; attempt < 5; attempt++) {
    const filter = `fps=${fps},scale=${width}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`
    ffmpeg(['-i', RAW, '-vf', filter, '-loop', '0', GIF], 'encode the GIF')
    if (fs.statSync(GIF).size <= MAX_GIF_BYTES)
      return { width, fps }
    width = Math.round(width * 0.85)
    fps = Math.max(8, fps - 2)
    console.log(`  GIF over ${MAX_GIF_BYTES / 1024 / 1024} MB — retrying at ${width}px / ${fps} fps`)
  }
  return { width, fps }
}

const LANG_TAG: Record<string, string> = { en: 'eng', fr: 'fra' }

/** The MP4: tour video + mix, the optional intro before it, soft subtitles. */
function encodeMp4(mix: string | null, cues: Cue[]): void {
  const tour = path.join(WORK, 'tour.mp4')
  ffmpeg([
    '-i',
    RAW,
    ...(mix ? ['-i', mix] : []),
    '-map',
    '0:v',
    ...(mix ? ['-map', '1:a', '-c:a', 'aac', '-b:a', '128k'] : ['-an']),
    '-vf',
    'scale=540:-2,fps=30',
    '-c:v',
    'libx264',
    '-crf',
    '28',
    '-preset',
    'slow',
    '-pix_fmt',
    'yuv420p',
    '-shortest',
    tour,
  ], 'encode the tour video')

  let body = tour
  let shift = 0
  if (INTRO) {
    const source = resolveMedia(INTRO, 'video', INTRO_CREDIT, '--intro')
    const size = spawn('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0:s=x', tour]).stdout.trim()
    const [w, h] = size.split('x').map(Number)
    shift = Math.min(INTRO_SECONDS, probeSeconds(source))
    const joined = path.join(WORK, 'with-intro.mp4')
    const introAudio = hasAudio(source) ? '[0:a]' : `anullsrc=r=48000:cl=stereo,atrim=0:${shift}[sil];[sil]`
    const graph = [
      `[0:v]trim=0:${shift},setpts=PTS-STARTPTS,scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p,fade=t=out:st=${Math.max(0, shift - 0.5)}:d=0.5[iv]`,
      '[1:v]setsar=1[tv]',
      `${introAudio}atrim=0:${shift},asetpts=PTS-STARTPTS,aresample=48000,afade=t=out:st=${Math.max(0, shift - 0.5)}:d=0.5[ia]`,
      mix ? '[1:a]aresample=48000[ta]' : `anullsrc=r=48000:cl=stereo,atrim=0:${probeSeconds(tour)}[ta]`,
      '[iv][ia][tv][ta]concat=n=2:v=1:a=1[v][a]',
    ].join(';')
    ffmpeg(['-i', source, '-i', tour, '-filter_complex', graph, '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-crf', '28', '-preset', 'slow', '-c:a', 'aac', '-b:a', '128k', joined], 'join the intro and the tour')
    body = joined
  }

  if (cues.length === 0) {
    fs.copyFileSync(body, MP4)
    return
  }
  const vtt = path.join(OUT_DIR, `demo.${LANG}.vtt`)
  fs.writeFileSync(vtt, toVtt(cues.map(c => ({ ...c, start: c.start + shift, end: c.end + shift }))))
  ffmpeg(['-i', body, '-i', vtt, '-map', '0', '-map', '1', '-c', 'copy', '-c:s', 'mov_text', '-metadata:s:s:0', `language=${LANG_TAG[LANG] ?? LANG}`, '-movflags', '+faststart', MP4], 'add the subtitles')
}

// ── 7. README ────────────────────────────────────────────────────────────────

function updateReadme(narrated: boolean): void {
  const readme = path.join(ROOT, 'README.md')
  const raw = fs.readFileSync(readme, 'utf8')
  const eol = raw.includes('\r\n') ? '\r\n' : '\n'
  const text = raw.replace(/\r\n/g, '\n')
  const start = '<!-- demo:start -->'
  const end = '<!-- demo:end -->'
  const from = text.indexOf(start)
  const to = text.indexOf(end)
  if (from < 0 || to < from)
    fail(`README.md has no ${start} … ${end} block.`)
  const date = new Date().toISOString().slice(0, 10)
  const mp4 = narrated ? `<a href="docs/assets/demo.mp4">▶ narrated MP4 (${LANG.toUpperCase()}, subtitles)</a>` : '<a href="docs/assets/demo.mp4">full-quality MP4</a>'
  const credits = [
    MUSIC === 'generated' ? 'Music: generated with ffmpeg' : MUSIC_CREDIT ? `Music: ${MUSIC_CREDIT}` : '',
    INTRO_CREDIT ? `Intro: ${INTRO_CREDIT}` : '',
    narrated ? 'Voice: Piper TTS' : '',
  ].filter(Boolean).join(' · ')
  const body = [
    '<p align="center">',
    `  <img src="docs/assets/demo.gif" width="300" alt="App tour: onboarding, login, home, tabs and drawer" />`,
    '</p>',
    '',
    `<p align="center"><sub>Recorded ${date} on ${PLATFORM === 'ios' ? 'iOS Simulator' : 'Android'} · v${pkg.version} · ${mp4} · regenerate with <code>pnpm run demo:record</code>${credits ? `<br/>${credits}` : ''}</sub></p>`,
  ].join('\n')
  fs.writeFileSync(readme, `${text.slice(0, from + start.length)}\n${body}\n${text.slice(to)}`.replace(/\n/g, eol))
}

async function main(): Promise<void> {
  need('ffmpeg', ['-version'], 'install it (winget install ffmpeg / brew install ffmpeg / apt install ffmpeg).')
  fs.mkdirSync(OUT_DIR, { recursive: true })
  fs.mkdirSync(WORK, { recursive: true })
  if (!argv.includes('--skip-record')) {
    need('maestro', ['--version'], 'install it from https://docs.maestro.dev/getting-started/installing-maestro')
    let run: { startedAt: number, debugDir: string }
    if (PLATFORM === 'android') {
      const devices = spawn('adb', ['devices']).stdout.split('\n').filter(l => /\tdevice\r?$/.test(l))
      if (devices.length === 0)
        fail('No Android device or emulator connected (adb devices).')
      run = await recordAndroid()
    }
    else {
      run = await recordIos()
    }
    saveTimings(run.startedAt, run.debugDir)
  }
  else if (!fs.existsSync(RAW)) {
    fail(`No previous recording at ${path.relative(ROOT, RAW)}.`)
  }

  const seconds = probeSeconds(RAW)
  const narration = await narrate(seconds)
  const mix = mixAudio(seconds, narration)
  const { width, fps } = encodeGif()
  encodeMp4(mix, narration?.cues ?? [])
  updateReadme(Boolean(narration))
  const mb = (file: string) => (fs.statSync(file).size / 1024 / 1024).toFixed(1)
  console.log(`\n✔ ${path.relative(ROOT, GIF)} (${mb(GIF)} MB, ${width}px @ ${fps} fps) · ${path.relative(ROOT, MP4)} (${mb(MP4)} MB${narration ? `, ${LANG} voice-over` : ''}) · README demo updated`)
}

await main()
