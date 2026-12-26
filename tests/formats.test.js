import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FORMATS, formatFor, fits, fitCues, previewBox } from '../src/formats.js';
import { checkAll } from '../src/checks.js';
import { wordsToCues } from '../src/speech.js';

const { wide, tall } = FORMATS;
const cue = (start, end, text) => ({ start, end, text });
const words = (cues, key = 'text') => cues.flatMap((item) => item[key].split(/\s+/)).filter(Boolean);
const long = 'Bugün sizlere tarayıcıda altyazı hazırlamanın ne kadar kolay olduğunu adım adım göstereceğim.';

function assertContiguous(parts, start, end) {
  assert.equal(parts[0].start, start);
  assert.equal(parts.at(-1).end, end);
  parts.slice(1).forEach((part, index) => assert.equal(part.start, parts[index].end));
}

test('biçim en-boy oranından seçilir', () => {
  assert.equal(formatFor(1920, 1080), 'wide');
  assert.equal(formatFor(1080, 1920), 'tall');
  assert.equal(formatFor(1080, 1080), 'wide');
});

test('uyan altyazıların zamanı ve metni değişmez', () => {
  const cues = [cue(0, 2, 'Merhaba.'), cue(2.1, 4, 'Kısa bir\ncümle.'), cue(5, 7, '<i>Etiketli</i>')];
  const result = fitCues(cues, wide);
  assert.equal(result.length, 3);
  result.forEach((item, index) => assert.equal(item, cues[index]));
  assert.deepEqual(fitCues([], tall), []);
});

test('uzun cümle dikeye bölünür: kelime ve süre kaybolmaz', () => {
  const result = fitCues([{ id: 7, ...cue(1, 7, long), lang: 'tr' }], tall);
  assert.ok(result.length > 1);
  assert.ok(result.every((item) => fits(item, tall) && item.lang === 'tr' && item.id === undefined));
  assert.ok(result.every((item) => words([item]).length > 1));
  assert.deepEqual(words(result), long.split(' '));
  assertContiguous(result, 1, 7);
  const again = fitCues(result, tall);
  assert.equal(again.length, result.length);
  again.forEach((item, index) => assert.equal(item, result[index]));
});

test('dikeyden yataya aynı cümle birleşir, cümle sonunda ve uzun arada birleşmez', () => {
  const parts = [cue(0, 2, 'Bu cümle dikey'), cue(2, 4, 'ekranda bölünmüştü.'), cue(4, 5, 'Yeni'),
    cue(5.5, 6, 'uzak')];
  const result = fitCues(parts, wide);
  assert.deepEqual(result.map((item) => [item.start, item.end, item.text]), [
    [0, 4, 'Bu cümle dikey ekranda bölünmüştü.'], [4, 5, 'Yeni'], [5.5, 6, 'uzak'],
  ]);
});

test('birleşik süre sınırı aşıp bölünemiyorsa altyazılar olduğu gibi kalır', () => {
  const cues = [cue(0, 3, 'a'), cue(3.1, 6.2, 'b')];
  assert.deepEqual(fitCues(cues, tall), cues);
});

test('gizli dil aynı parçalara dağıtılır', () => {
  const original = 'Today I will show you step by step how easy it is to make subtitles in the browser.';
  const result = fitCues([{ ...cue(0, 6, long), original, lang: 'tr', otherLang: 'en' }], tall);
  assert.ok(result.every((item) => item.lang === 'tr' && item.otherLang === 'en'));
  assert.deepEqual(words(result, 'original'), original.split(' '));
});

test('uzun tek kelime ve boş metin sonsuz döngü yapmaz', () => {
  const word = [cue(0, 20, 'a'.repeat(80))];
  assert.equal(fitCues(word, tall)[0], word[0]);
  const mixed = fitCues([cue(0, 3, `bir ${'b'.repeat(60)} iki`)], tall);
  assert.deepEqual(words(mixed), ['bir', 'b'.repeat(60), 'iki']);
  const empty = [cue(0, 20, ''), cue(20, 21, '  ')];
  assert.deepEqual(fitCues(empty, tall), empty);
});

test('noktalamasız uzun listede kelime kaybı ve çakışma yok', () => {
  const cues = Array.from({ length: 300 }, (_, i) => cue(i, i + 1, 'biraz uzunca bir satır parçası'));
  const result = fitCues(cues, tall);
  assert.deepEqual(words(result), words(cues));
  assertContiguous(result, 0, 300);
  assert.ok(result.every((item) => fits(item, tall)));
});

test('uyarılar seçilen biçimin sınırını yazar', () => {
  const items = [cue(0, 5, 'a'.repeat(30))];
  assert.deepEqual(checkAll(items), [[]]);
  assert.match(checkAll(items, tall)[0][0], /24 karakterden uzun/);
});

test('konuşmadan dikey altyazı', () => {
  const spoken = Array.from({ length: 40 }, (_, i) => ({ text: ' kelime', timestamp: [i * 0.4, i * 0.4 + 0.4] }));
  const cues = wordsToCues(spoken, Infinity, tall);
  assert.ok(cues.every((item) => fits(item, tall)));
  assert.equal(words(cues).length, 40);
});

test('önizleme kutusu videonun görüntü alanında ortalanır', () => {
  const box = previewBox(1000, 1000, 1920, 1080, 9 / 16);
  assert.equal(box.height, 562.5);
  assert.equal(box.width, 562.5 * (9 / 16));
  assert.equal(box.top, 218.75);
  assert.equal(box.left, (1000 - box.width) / 2);
});
