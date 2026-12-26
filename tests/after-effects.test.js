import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { toAfterEffects } from '../src/after-effects.js';

// Betiği sahte bir After Effects içinde gerçekten çalıştırır.
function run(script, size) {
  const layers = [];
  const alerts = [];
  const undo = [];
  class CompItem {}
  const addText = (text) => {
    const values = {};
    let doc = { text };
    const property = (name) => ({
      property,
      get value() { return { ...doc }; },
      setValue(value) {
        if (name === 'ADBE Text Document') doc = value;
        else values[name] = [...value];
      },
    });
    const layer = {
      property,
      values,
      get doc() { return doc; },
      sourceRectAtTime: () => ({ left: -100, top: -40, width: 200, height: 50 }),
    };
    layers.push(layer);
    return layer;
  };
  const comp = size && Object.assign(new CompItem(), { duration: 10, layers: { addText } }, size);
  vm.runInNewContext(script, {
    CompItem,
    app: {
      project: { activeItem: comp ?? null },
      beginUndoGroup: () => undo.push('begin'),
      endUndoGroup: () => undo.push('end'),
    },
    ParagraphJustification: { CENTER_JUSTIFY: 'center' },
    alert: (message) => alerts.push(message),
  });
  return { layers, alerts, undo };
}

const cues = [
  { start: 0.5, end: 2, text: 'Çığ öşüİ "tırnak" \\ ters' },
  { start: 2, end: 3, text: '<i>İki</i>\nsatır </script> \u2028' },
  { start: 3, end: 4, text: '' },
  { start: 12, end: 13, text: 'Sonradan' },
];

test('betik ASCII ve ES3', () => {
  const script = toAfterEffects(cues, 'wide');
  assert.match(script, /^[\x00-\x7f]*$/);
  assert.doesNotMatch(script, /\b(const|let)\b|=>|`/);
});

test('16:9 kompozisyonda katmanlar, zamanlar, metin, boyut ve konum', () => {
  const { layers, alerts, undo } = run(toAfterEffects(cues, 'wide'), { width: 1920, height: 1080 });
  assert.equal(layers.length, 2);
  assert.deepEqual(layers.map((layer) => [layer.name, layer.inPoint, layer.outPoint]),
    [['Altyazı 1', 0.5, 2], ['Altyazı 2', 2, 3]]);
  assert.equal(layers[0].doc.text, cues[0].text);
  assert.equal(layers[1].doc.text, 'İki\rsatır </script> \u2028');
  assert.equal(layers[0].doc.fontSize, 1080 * 0.048);
  assert.equal(layers[0].doc.strokeOverFill, false);
  assert.equal(layers[0].doc.justification, 'center');
  assert.deepEqual(layers[0].values['ADBE Anchor Point'], [0, 10]);
  assert.deepEqual(layers[0].values['ADBE Position'], [960, 1080 - 1080 * 0.08]);
  assert.deepEqual(undo, ['begin', 'end']);
  assert.equal(alerts.length, 1);
  assert.match(alerts[0], /^1 altyazı/);
});

test('9:16 kompozisyonda boyut ve konum', () => {
  const { layers, alerts } = run(toAfterEffects(cues.slice(0, 1), 'tall'), { width: 1080, height: 1920 });
  assert.equal(layers[0].doc.fontSize, 1080 * 0.062);
  assert.deepEqual(layers[0].values['ADBE Position'], [540, 1440]);
  assert.deepEqual(alerts, []);
});

test('kompozisyon yoksa açıklayıp durur', () => {
  const { layers, alerts, undo } = run(toAfterEffects(cues, 'wide'), null);
  assert.equal(layers.length, 0);
  assert.deepEqual(undo, []);
  assert.match(alerts[0], /kompozisyon/);
});
