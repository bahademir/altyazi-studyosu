import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkCue, checkAll } from '../src/checks.js';

const cue = (start, end, text) => ({ start, end, text });

test('sorunsuz altyazıda uyarı yok', () => {
  assert.deepEqual(checkCue(cue(0, 2, 'Merhaba')), []);
});

test('saniyede 17 karakter sınırı', () => {
  assert.deepEqual(checkCue(cue(0, 1, 'a'.repeat(17))), []);
  const [warning] = checkCue(cue(0, 1, 'a'.repeat(34)));
  assert.match(warning, /hızlı.*2,0 saniyeye/);
});

test('42 karakterden uzun satır', () => {
  assert.deepEqual(checkCue(cue(0, 10, 'a'.repeat(42))), []);
  assert.match(checkCue(cue(0, 10, 'a'.repeat(43)))[0], /42 karakterden uzun/);
});

test('ikiden fazla satır', () => {
  assert.match(checkCue(cue(0, 5, 'a\nb\nc'))[0], /İkiden fazla satır/);
});

test('bitiş başlangıçtan önce ya da eşit', () => {
  assert.match(checkCue(cue(5, 4, 'a'))[0], /Bitiş/);
  assert.match(checkCue(cue(5, 5, 'a'))[0], /Bitiş/);
});

test('çakışma, aradaki kısa altyazıdan sonra da yakalanır', () => {
  const result = checkAll([cue(0, 10, 'a'), cue(1, 2, 'b'), cue(3, 4, 'c'), cue(10, 11, 'd')]);
  assert.deepEqual(result.map((warnings) => warnings.length), [0, 1, 1, 0]);
  assert.match(result[2][0], /çakışıyor/);
});
