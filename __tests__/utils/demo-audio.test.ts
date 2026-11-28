/**
 * Helpers behind the narrated tour (`pnpm run demo:record`).
 */
import fs from 'node:fs';
import path from 'node:path';
import { isUrl, padExpression, piperVoiceUrls, sceneTimestamps, scheduleCues, toVtt, wavSeconds } from '../../script/lib/demo-audio';

const ROOT = path.resolve(__dirname, '../..');

describe('sceneTimestamps', () => {
  it('reads scene labels from Maestro debug output, first occurrence wins', () => {
    const commands = JSON.stringify([
      { command: { defineVariablesCommand: { env: {} } }, metadata: { timestamp: 1000 } },
      { command: { runFlowCommand: { label: 'scene:intro', commands: [] } }, metadata: { timestamp: 2000 } },
      { command: { tapOnElement: { selector: { idRegex: 'x' }, label: 'scene:onboarding' } }, metadata: { timestamp: 5200 } },
      { command: { tapOnElement: { label: 'scene:onboarding' } }, metadata: { timestamp: 9999 } },
      { command: { swipeCommand: { label: 'not a scene' } }, metadata: { timestamp: 7000 } },
    ]);
    expect([...sceneTimestamps(commands)]).toEqual([['intro', 2000], ['onboarding', 5200]]);
  });

  it('returns nothing for invalid input', () => {
    expect(sceneTimestamps('not json').size).toBe(0);
    expect(sceneTimestamps('{}').size).toBe(0);
  });
});

describe('scheduleCues', () => {
  it('starts each line at its scene', () => {
    const { cues, late } = scheduleCues(
      [{ id: 'a', text: 'A', seconds: 2 }, { id: 'b', text: 'B', seconds: 1 }],
      new Map([['a', 1], ['b', 5]]),
    );
    expect(cues.map(c => [c.start, c.end])).toEqual([[1, 3], [5, 6]]);
    expect(late).toEqual([]);
  });

  it('never overlaps lines and reports one that slips past its screen', () => {
    const { cues, late } = scheduleCues(
      [{ id: 'a', text: 'A', seconds: 6 }, { id: 'b', text: 'B', seconds: 1 }],
      new Map([['a', 0], ['b', 2]]),
    );
    expect(cues[1].start).toBeCloseTo(6.35);
    expect(late).toEqual([{ id: 'b', by: 4.4 }]);
  });

  it('plays untimed lines back to back', () => {
    const { cues } = scheduleCues([{ id: 'a', text: 'A', seconds: 1 }, { id: 'b', text: 'B', seconds: 1 }], new Map());
    expect(cues.map(c => c.start)).toEqual([0.35, 1.7]);
  });
});

describe('toVtt', () => {
  it('writes WebVTT cues', () => {
    expect(toVtt([{ id: 'a', start: 1.5, end: 62.25, text: 'Hello' }])).toBe('WEBVTT\n\n1\n00:00:01.500 --> 00:01:02.250\nHello\n');
  });
});

describe('wavSeconds', () => {
  it('reads the length from the header', () => {
    const rate = 22050;
    const samples = rate * 2; // 2 s, mono 16-bit
    const buf = Buffer.alloc(44 + samples * 2);
    buf.write('RIFF', 0);
    buf.writeUInt32LE(36 + samples * 2, 4);
    buf.write('WAVE', 8);
    buf.write('fmt ', 12);
    buf.writeUInt32LE(16, 16);
    buf.writeUInt16LE(1, 20);
    buf.writeUInt16LE(1, 22);
    buf.writeUInt32LE(rate, 24);
    buf.writeUInt32LE(rate * 2, 28);
    buf.writeUInt16LE(2, 32);
    buf.writeUInt16LE(16, 34);
    buf.write('data', 36);
    buf.writeUInt32LE(samples * 2, 40);
    expect(wavSeconds(buf)).toBeCloseTo(2);
  });

  it('rejects other files', () => {
    expect(() => wavSeconds(Buffer.from('not a wav file'))).toThrow();
  });
});

describe('piperVoiceUrls', () => {
  it('maps a voice name to its Hugging Face files', () => {
    expect(piperVoiceUrls('en_US-ljspeech-high').onnx).toBe('https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/ljspeech/high/en_US-ljspeech-high.onnx');
    expect(piperVoiceUrls('fr_FR-siwis-medium').json).toMatch(/fr\/fr_FR\/siwis\/medium\/fr_FR-siwis-medium\.onnx\.json$/);
  });

  it('rejects names that are not Piper voices', () => {
    expect(() => piperVoiceUrls('../../etc')).toThrow();
  });
});

describe('music and sources', () => {
  it('builds an aevalsrc expression with four swelling chords', () => {
    const expr = padExpression(4);
    expect(expr.match(/between\(/g)).toHaveLength(4);
    expect(expr).toContain('pow(sin(PI*mod(t,4)/4),0.7)');
  });

  it('tells URLs (yt-dlp) from files', () => {
    expect(isUrl('https://example.com/a')).toBe(true);
    expect(isUrl('./music/bed.mp3')).toBe(false);
  });
});

describe('tour narration', () => {
  const narration = JSON.parse(fs.readFileSync(path.join(ROOT, '.maestro/demo/narration.json'), 'utf8'));
  const tour = fs.readFileSync(path.join(ROOT, '.maestro/demo/tour.yaml'), 'utf8');
  const labels = [...tour.matchAll(/label: scene:([\w-]+)/g)].map(m => m[1]);

  it('every scene has a labelled step in tour.yaml, and the reverse', () => {
    expect(narration.scenes.map((s: { id: string }) => s.id)).toEqual(labels);
  });

  it('every scene has an English and a French line, and both languages have a voice', () => {
    for (const scene of narration.scenes)
      expect(Object.keys(scene.text).sort()).toEqual(['en', 'fr']);
    expect(() => piperVoiceUrls(narration.voices.en)).not.toThrow();
    expect(() => piperVoiceUrls(narration.voices.fr)).not.toThrow();
  });
});
