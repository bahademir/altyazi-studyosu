import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSubtitles, toSrt, toVtt, formatTime, parseTime, decodeText } from '../src/srt.js';

test('SRT: CRLF, BOM ve çok satırlı metin', () => {
  const source = '\uFEFF1\r\n00:00:01,000 --> 00:00:02,500\r\nİlk satır\r\nİkinci satır\r\n\r\n'
    + '2\r\n00:00:03,000 --> 00:00:04,000\r\nSon\r\n';
  assert.deepEqual(parseSubtitles(source), [
    { start: 1, end: 2.5, text: 'İlk satır\nİkinci satır' },
    { start: 3, end: 4, text: 'Son' },
  ]);
});

test('SRT: numara eksik ve 1 saatten uzun zaman', () => {
  const source = '01:02:03,004 --> 01:02:05,000\nNumarasız';
  assert.deepEqual(parseSubtitles(source), [{ start: 3723.004, end: 3725, text: 'Numarasız' }]);
});

test('VTT: başlık, not, kimlik, konum ayarı, etiket ve kısa zaman', () => {
  const source = 'WEBVTT\n\nNOTE bu bir not\n\ngiris\n00:01.000 --> 00:02.000 align:start\n<i>A &amp; B</i>\n';
  assert.deepEqual(parseSubtitles(source), [{ start: 1, end: 2, text: 'A & B' }]);
});

test('bozuk içerik boş liste verir', () => {
  assert.deepEqual(parseSubtitles('merhaba'), []);
  assert.deepEqual(parseSubtitles('1\nabc --> def\nmetin'), []);
});

const cues = [
  { start: 0.5, end: 2, text: 'Bir <iki> & üç' },
  { start: 3600.25, end: 3602, text: 'İki\nsatır' },
];

test('SRT ve VTT gidiş-dönüş', () => {
  assert.deepEqual(parseSubtitles(toVtt(cues)), cues);
  assert.deepEqual(parseSubtitles(toSrt(cues)), cues);
});

test('metindeki boş satır dosyayı bölmez', () => {
  const [cue] = parseSubtitles(toSrt([{ start: 1, end: 2, text: 'a\n\nb' }]));
  assert.equal(cue.text, 'a\nb');
});

test('zaman biçimi ve yuvarlama taşması', () => {
  assert.equal(formatTime(0), '00:00:00,000');
  assert.equal(formatTime(59.9996), '00:01:00,000');
  assert.equal(formatTime(3599.9999, '.'), '01:00:00.000');
  assert.equal(formatTime(-1), '00:00:00,000');
});

test('zaman okuma', () => {
  assert.equal(parseTime('00:01:05,500'), 65.5);
  assert.equal(parseTime('01:05.5'), 65.5);
  assert.equal(parseTime('7'), 7);
  assert.equal(parseTime('00:61:00'), null);
  assert.equal(parseTime('1:75'), null);
  assert.equal(parseTime('-3'), null);
  assert.equal(parseTime(''), null);
});

test('UTF-8 olmayan dosya Windows-1254 olarak okunur', () => {
  assert.equal(decodeText(new TextEncoder().encode('şğı')), 'şğı');
  assert.equal(decodeText(new Uint8Array([0xfe, 0xf0, 0xfd])), 'şğı');
});

test('boş altyazı atlanır, numaralar kesintisiz kalır', () => {
  const items = [{ start: 0, end: 1, text: 'a' }, { start: 1, end: 2, text: ' \n' }, { start: 2, end: 3, text: 'b' }];
  assert.equal(toSrt(items), '1\n00:00:00,000 --> 00:00:01,000\na\n\n2\n00:00:02,000 --> 00:00:03,000\nb\n');
  assert.equal(toVtt(items).match(/-->/g).length, 2);
});
