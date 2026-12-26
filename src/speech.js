// Konuşma tanımanın arayüzden bağımsız kısmı: sesi bölme ve kelimeleri altyazıya toplama.

import { MAX_CPS } from './checks.js';
import { FORMATS, splitWords } from './formats.js';

const WHISPER = 'onnx-community/whisper-small_timestamped';
const MAX_PART = 28; // saniye; Whisper bir seferde en çok 30 saniye dinler
const SEARCH = 8; // kesim yeri parçanın son 8 saniyesinde aranır
const FRAME = 0.2;
const SILENCE = 0.005; // RMS; bunun altı sessizlik sayılır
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

// Satır sınırından uzun metni, uzun satırı en kısa yapan boşluktan ikiye böler.
export function splitLines(text, format = FORMATS.wide) {
  if (text.length <= format.maxLine) return text;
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

export const fitsLines = (text, format) =>
  splitLines(text, format).split('\n').every((line) => line.length <= format.maxLine);

const round = (time) => Math.round(time * 1000) / 1000;

// Kelimeleri cümle sonundan ve uzun sessizlikten ayırır.
function wordsToSentences(words, limit) {
  const sentences = [];
  let previous = null;
  words.forEach((word, index) => {
    // Model bazen bitiş (ya da başlangıç) zamanı vermez.
    const start = Math.min(word.timestamp[0] ?? previous?.end ?? 0, limit);
    const nextStart = words[index + 1]?.timestamp[0] ?? start + 0.5;
    const end = Math.min(Math.max(word.timestamp[1] ?? nextStart, start), limit);

    for (const text of word.text.split(/\s+/).filter(Boolean)) {
      if (!previous || SENTENCE_END.test(previous.text) || start - previous.end > MAX_GAP) sentences.push([]);
      previous = { text, start, end };
      sentences.at(-1).push(previous);
    }
  });
  return sentences;
}

// Cümleyi dengeli parçalara böler; sonda tek kelimelik altyazı kalmaz.
function sentenceToCues(sentence, format) {
  const toCues = (texts) => {
    let used = 0;
    return texts.map((text) => {
      const first = sentence[used];
      used += text.split(' ').length;
      return { start: first.start, end: sentence[used - 1].end, text };
    });
  };
  const durations = (texts) => toCues(texts).map((cue) => cue.end - cue.start);
  return toCues(splitWords(sentence.map((word) => word.text), durations, format));
}

// words: [{ text, timestamp: [başlangıç, bitiş] }]. limit: altyazıların geçemeyeceği saniye.
export function wordsToCues(words, limit = Infinity, format = FORMATS.wide) {
  const cues = wordsToSentences(words, limit).flatMap((sentence) => sentenceToCues(sentence, format));

  cues.forEach((item, index) => {
    // Aynı zaman damgası verilen altyazılar üst üste binmesin.
    if (index > 0) item.start = Math.max(item.start, cues[index - 1].start + 0.1);
  });
  return cues.map((item, index) => {
    const nextStart = cues[index + 1]?.start ?? Math.max(limit, item.start + 0.1);
    const readable = item.start + Math.max(format.minDuration, item.text.length / MAX_CPS);
    const end = Math.min(Math.max(item.end, readable), item.start + format.maxDuration, nextStart);
    return { start: round(item.start), end: round(end), text: splitLines(item.text, format) };
  });
}
