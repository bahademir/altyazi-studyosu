import { FORMATS } from '../src/formats.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitAtSilence, wordsToCues } from '../src/speech.js';

const RATE = 1000; // testte küçük örnekleme hızı yeter
const tone = (seconds) => new Float32Array(seconds * RATE).fill(0.5);
const word = (text, start, end) => ({ text: ` ${text}`, timestamp: [start, end] });

function assertContiguous(parts, samples) {
  let position = 0;
  for (const part of parts) {
    assert.equal(Math.round(part.offset * RATE), position);
    assert.ok(part.samples.length <= 28 * RATE);
    position += part.samples.length;
  }
  assert.equal(position, samples.length);
}

test('kesintisiz seste örnek kaybolmaz', () => {
  const samples = tone(100);
  const parts = splitAtSilence(samples, RATE);
  assertContiguous(parts, samples);
  assert.ok(parts.every((part) => !part.silent));
});

test('sessiz yerden keser', () => {
  const samples = tone(40);
  samples.fill(0, 23 * RATE, 24 * RATE);
  const parts = splitAtSilence(samples, RATE);
  assertContiguous(parts, samples);
  assert.ok(parts[1].offset >= 23 && parts[1].offset <= 24);
});

test('kısa ses tek parça, sessiz parça işaretli', () => {
  assert.equal(splitAtSilence(tone(3), RATE).length, 1);
  assert.equal(splitAtSilence(new Float32Array(3 * RATE), RATE)[0].silent, true);
  assert.deepEqual(splitAtSilence(new Float32Array(0), RATE), []);
});

test('satırlar 42 karakteri, altyazı 2 satırı ve 6 saniyeyi geçmez, çakışma yok', () => {
  const words = Array.from({ length: 80 }, (_, i) => word('kelimeler', i * 0.4, i * 0.4 + 0.4));
  const cues = wordsToCues(words);
  cues.forEach((cue, index) => {
    const lines = cue.text.split('\n');
    assert.ok(lines.length <= 2 && lines.every((line) => line.length <= 42));
    assert.ok(cue.end - cue.start <= 6.001 && cue.end > cue.start);
    if (index > 0) assert.ok(cue.start >= cues[index - 1].end);
  });
  assert.equal(cues.flatMap((cue) => cue.text.split(/\s+/)).length, 80);
});

test('cümle sonu ve uzun boşluk yeni altyazı başlatır', () => {
  const cues = wordsToCues([
    word('Merhaba.', 0, 0.5), word('Bugün', 0.6, 1), word('hava', 2, 2.4), word('güzel', 2.5, 3),
  ]);
  assert.deepEqual(cues.map((cue) => cue.text), ['Merhaba.', 'Bugün', 'hava güzel']);
});

test('süre en az 1 saniyeye ve okuma hızına göre uzar, sonrakine taşmaz', () => {
  const cues = wordsToCues([word('Evet.', 0, 0.2), word('Hayır.', 0.6, 0.8)]);
  assert.deepEqual(cues.map((cue) => [cue.start, cue.end]), [[0, 0.6], [0.6, 1.6]]);
  const [fast] = wordsToCues([word('a'.repeat(34), 0, 0.5)]);
  assert.equal(fast.end, 2);
});

test('null zaman, boş girdi ve çok uzun kelime', () => {
  assert.deepEqual(wordsToCues([]), []);
  const cues = wordsToCues([word('bir', 0, null), word('iki', null, null)], 10);
  assert.ok(cues.every((cue) => Number.isFinite(cue.start) && cue.end > cue.start && cue.end <= 10));
  const long = wordsToCues([word('a'.repeat(100), 0, 1), word('b'.repeat(100), 1, 2)]);
  assert.equal(long.length, 2);
});

test('cümlenin son kelimesi tek başına altyazı olmaz', () => {
  const texts = "And I'm looking for just 5 serious people that want to join my one on one coaching program.".split(' ');
  const words = texts.map((text, i) => ({ text: ` ${text}`, timestamp: [i * 0.2, i * 0.2 + 0.2] }));
  for (const format of [FORMATS.wide, FORMATS.tall]) {
    const cues = wordsToCues(words, 10, format);
    assert.ok(cues.every((cue) => cue.text.split(/\s/).length > 1));
    assert.equal(cues.map((cue) => cue.text).join(' ').replace(/\s+/g, ' '), texts.join(' '));
  }
});
