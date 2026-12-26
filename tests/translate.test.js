import { test } from 'node:test';
import assert from 'node:assert/strict';
import { modelsFor, groupSentences, spreadText, swapText } from '../src/translate.js';

const cue = (start, end, text) => ({ start, end, text });
const names = (from, to) => modelsFor(from, to).map((step) => step.model);

test('model seçimi', () => {
  assert.deepEqual(names('tr', 'en'), ['Xenova/opus-mt-tr-en']);
  assert.deepEqual(names('tr', 'de'), ['Xenova/opus-mt-tr-en', 'Xenova/opus-mt-en-de']);
  assert.deepEqual(names('en', 'tr'), ['Xenova/m2m100_418M']);
  assert.deepEqual(modelsFor('en', 'tr')[0].options, { src_lang: 'en', tgt_lang: 'tr' });
  assert.deepEqual(modelsFor('en', 'fr')[0].options, {});
  assert.deepEqual(modelsFor('tr', 'tr'), []);
});

test('cümle gruplama', () => {
  const groups = groupSentences([
    cue(0, 1, 'Bu bir'), cue(1, 2, 'cümle.'), cue(2, 3, 'Yeni'), cue(6, 7, 'uzak'),
    ...Array.from({ length: 6 }, (_, i) => cue(7 + i, 8 + i, 've')),
  ]);
  assert.deepEqual(groups.map((group) => group.length), [2, 1, 5, 2]);
});

test('çeviri dağıtılırken kelime kaybolmaz', () => {
  const group = [cue(0, 2, 'uzunca bir özgün metin parçası'), cue(2, 3, 'kısa'), cue(3, 4, 'biraz daha')];
  const translated = 'a fairly long original piece of text then short and a little more';
  const texts = spreadText(translated, group);
  assert.equal(texts.length, 3);
  assert.equal(texts.join(' ').split(/\s+/).join(' '), translated);
  assert.ok(texts.every((text) => text !== ''));
  assert.ok(texts[0].length > texts[1].length);
});

test('tek altyazıda uzun çeviri iki satıra bölünür', () => {
  const [text] = spreadText('one two three four five six seven eight nine ten eleven', [cue(0, 1, 'x')]);
  assert.equal(text.split('\n').length, 2);
  assert.ok(text.split('\n').every((line) => line.length <= 42));
});

test('altyazı sayısından az kelime', () => {
  const texts = spreadText('Yes.', [cue(0, 1, 'evet'), cue(1, 2, 'öyle'), cue(2, 3, 'tabii')]);
  assert.deepEqual(texts, ['Yes.', '', '']);
});

test('özgün metin ve çeviri arasında geçiş', () => {
  const item = { text: 'Hello', original: 'Merhaba', lang: 'en', otherLang: 'tr' };
  swapText(item, 'original');
  assert.deepEqual(item, { text: 'Merhaba', translated: 'Hello', lang: 'tr', otherLang: 'en' });
  swapText(item, 'translated');
  assert.deepEqual(item, { text: 'Hello', original: 'Merhaba', lang: 'en', otherLang: 'tr' });
});
