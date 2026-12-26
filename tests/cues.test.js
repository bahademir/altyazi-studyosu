import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SAMPLE_CUES, sortCues, findActive, shiftCue, tickStep, parseDraft } from '../src/cues.js';
import { checkAll } from '../src/checks.js';

test('sıralama ve o anki altyazı', () => {
  const cues = sortCues([{ start: 5, end: 6 }, { start: 1, end: 2 }]);
  assert.equal(cues[0].start, 1);
  assert.equal(findActive(cues, 1.5), cues[0]);
  assert.equal(findActive(cues, 2), undefined);
});

test('kaydırma süreyi korur ve sınırda durur', () => {
  const cue = { start: 2, end: 4, text: 'a' };
  assert.deepEqual(shiftCue(cue, 1.5, 15), { start: 3.5, end: 5.5, text: 'a' });
  assert.deepEqual(shiftCue(cue, -10, 15), { start: 0, end: 2, text: 'a' });
  assert.deepEqual(shiftCue(cue, 100, 15), { start: 13, end: 15, text: 'a' });
});

test('çentik adımı', () => {
  assert.equal(tickStep(15), 2);
  assert.equal(tickStep(600), 60);
});

test('bozuk taslak çökertmez', () => {
  assert.deepEqual(parseDraft(null), []);
  assert.deepEqual(parseDraft('{bozuk'), []);
  assert.deepEqual(parseDraft('{"a":1}'), []);
  assert.deepEqual(parseDraft('[null,{"start":"1"},{"start":1,"end":2,"text":"a","x":1}]'),
    [{ start: 1, end: 2, text: 'a' }]);
});

test('örnek veride yalnız hızlı okunan satır uyarı verir', () => {
  const result = checkAll(SAMPLE_CUES);
  assert.deepEqual(result.map((warnings) => warnings.length), [0, 0, 1, 0, 0]);
  assert.match(result[2][0], /hızlı/);
});

test('taslakta çeviri alanları saklanır, eski biçim de okunur', () => {
  const old = [{ start: 1, end: 2, text: 'a' }];
  assert.deepEqual(parseDraft(JSON.stringify(old)), old);
  const translated = [{ start: 1, end: 2, text: 'b', original: 'a', lang: 'en', otherLang: 'tr' }];
  assert.deepEqual(parseDraft(JSON.stringify(translated)), translated);
  assert.deepEqual(parseDraft('[{"start":1,"end":2,"text":"a","original":5}]'), old);
});
