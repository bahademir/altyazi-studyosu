// Konuşma tanımanın arayüzden bağımsız kısmı: sesi bölme ve kelimeleri altyazıya toplama.

import { MAX_CPS, MAX_LINE_LENGTH } from './checks.js';

const WHISPER = 'onnx-community/whisper-small_timestamped';
const MAX_PART = 28; // saniye; Whisper bir seferde en çok 30 saniye dinler
const SEARCH = 8; // kesim yeri parçanın son 8 saniyesinde aranır
const FRAME = 0.2;
const SILENCE = 0.005; // RMS; bunun altı sessizlik sayılır
const MAX_DURATION = 6;
const MIN_DURATION = 1;
const MAX_GAP = 0.7;

export const SENTENCE_END = /[.?!…؟]["'”’)\]]*$/;

export function speechModel(device) {
  return device === 'webgpu'
    ? { model: WHISPER, mb: 413, device, dtype: { encoder_model: 'fp16', decoder_model_merged: 'q4' } }
    : { model: WHISPER, mb: 252, device: 'wasm', dtype: 'q8' };
}

function energy(samples, from, to) {
  let sum = 0;
  for (let i = from; i < to; i++) sum += samples[i] * samples[i];
  return Math.sqrt(sum / (to - from));
}

// Kısa bir konuşma uzun sessizlikte kaybolmasın diye ortalamaya değil pencerelere bakılır.
function isSilent(samples, frame) {
  for (let from = 0; from < samples.length; from += frame) {
    if (energy(samples, from, Math.min(from + frame, samples.length)) >= SILENCE) return false;
  }
  return true;
}

// En sessiz 0,2 saniyenin ortasını döner. Eşitlikte sondaki seçilir, parça uzun kalsın.
function quietestPoint(samples, from, to, frame) {
  const step = Math.max(1, Math.round(frame / 4));
  let best = to - frame;
  let lowest = Infinity;
  for (let start = from; start + frame <= to; start += step) {
    const value = energy(samples, start, start + frame);
    if (value <= lowest) {
      lowest = value;
      best = start;
    }
  }
  return best + Math.floor(frame / 2);
}

// Parçalar bitişiktir; offset parçanın videodaki başlangıç saniyesidir.
export function splitAtSilence(samples, sampleRate) {
  const max = Math.round(MAX_PART * sampleRate);
  const search = Math.round(SEARCH * sampleRate);
  const frame = Math.max(1, Math.round(FRAME * sampleRate));
  const parts = [];
  let from = 0;
  while (from < samples.length) {
    let to = samples.length;
    if (to - from > max) to = quietestPoint(samples, from + max - search, from + max, frame);
    const part = samples.subarray(from, to);
    parts.push({ offset: from / sampleRate, samples: part, silent: isSilent(part, frame) });
    from = to;
  }
  return parts;
}

// 42 karakterden uzun metni, uzun satırı en kısa yapan boşluktan ikiye böler.
export function splitLines(text) {
  if (text.length <= MAX_LINE_LENGTH) return text;
  let best = text;
  let longest = text.length;
  for (let i = text.indexOf(' '); i !== -1; i = text.indexOf(' ', i + 1)) {
    const length = Math.max(i, text.length - i - 1);
    if (length < longest) {
      longest = length;
      best = `${text.slice(0, i)}\n${text.slice(i + 1)}`;
    }
  }
  return best;
}

const fitsTwoLines = (text) => splitLines(text).split('\n').every((line) => line.length <= MAX_LINE_LENGTH);

const round = (time) => Math.round(time * 1000) / 1000;

// words: [{ text, timestamp: [başlangıç, bitiş] }]. limit: altyazıların geçemeyeceği saniye.
export function wordsToCues(words, limit = Infinity) {
  const cues = [];
  let cue = null;
  let previousEnd = 0;

  words.forEach((word, index) => {
    const text = word.text.trim();
    if (!text) return;
    // Model bazen bitiş (ya da başlangıç) zamanı vermez.
    const start = Math.min(word.timestamp[0] ?? previousEnd, limit);
    const nextStart = words[index + 1]?.timestamp[0] ?? start + 0.5;
    const end = Math.min(Math.max(word.timestamp[1] ?? nextStart, start), limit);

    const joined = cue ? `${cue.text} ${text}` : text;
    if (!cue || SENTENCE_END.test(cue.text) || start - previousEnd > MAX_GAP
        || end - cue.start > MAX_DURATION || !fitsTwoLines(joined)) {
      cue = { start, end, text };
      cues.push(cue);
    } else {
      Object.assign(cue, { end, text: joined });
    }
    previousEnd = end;
  });

  cues.forEach((item, index) => {
    // Aynı zaman damgası verilen altyazılar üst üste binmesin.
    if (index > 0) item.start = Math.max(item.start, cues[index - 1].start + 0.1);
  });
  return cues.map((item, index) => {
    const nextStart = cues[index + 1]?.start ?? Math.max(limit, item.start + 0.1);
    const readable = item.start + Math.max(MIN_DURATION, item.text.length / MAX_CPS);
    const end = Math.min(Math.max(item.end, readable), item.start + MAX_DURATION, nextStart);
    return { start: round(item.start), end: round(end), text: splitLines(item.text) };
  });
}
