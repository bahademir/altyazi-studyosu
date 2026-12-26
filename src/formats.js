// Video biçimleri (16:9 ve 9:16) ve altyazıları biçimin sınırlarına uydurma.
// speech.js ve translate.js de bu dosyayı içe aktarır; döngü zararsız, çünkü değerler yalnız çağrı anında okunur.

import { SENTENCE_END, splitLines, fitsLines } from './speech.js';
import { spreadText } from './translate.js';

// Yazı boyu çerçevenin fontBase kenarının fontShare katıdır; bottomShare alttaki boşluk.
// Dikeydeki büyük boşluk TikTok, Reels ve Shorts yazılarının üstünde kalmak için.
export const FORMATS = {
  wide: { label: 'Yatay 16:9', ratio: 16 / 9, maxLine: 42, maxLines: 2, maxDuration: 6, minDuration: 1,
    fontBase: 'height', fontShare: 0.048, bottomShare: 0.08 },
  tall: { label: 'Dikey 9:16', ratio: 9 / 16, maxLine: 24, maxLines: 2, maxDuration: 3, minDuration: 0.7,
    fontBase: 'width', fontShare: 0.062, bottomShare: 0.25 },
};

// <i> gibi biçim etiketleri; "a < b" gibi yazılar kelime sayılmaya devam etsin.
export const STYLE_TAGS = /<\/?(?:i|b|u|font)\b[^>]*>/gi;

const MERGE_GAP = 0.3;
const MAX_MERGE = 30; // saniye; noktalamasız listede her şey tek altyazıya toplanmasın

export const formatFor = (width, height) => (height > width ? 'tall' : 'wide');

// Oynatıcıda videonun görüntü alanına sığan, verilen orandaki en büyük ortalı dikdörtgen.
export function previewBox(playerWidth, playerHeight, videoWidth, videoHeight, ratio) {
  const scale = Math.min(playerWidth / videoWidth, playerHeight / videoHeight);
  const width = Math.min(videoWidth * scale, videoHeight * scale * ratio);
  const height = width / ratio;
  return { left: (playerWidth - width) / 2, top: (playerHeight - height) / 2, width, height };
}

const plain = (text) => text.replace(STYLE_TAGS, '');
const round = (time) => Math.round(time * 1000) / 1000;
const hiddenKey = (cue) => ['original', 'translated'].find((key) => cue[key] !== undefined);
const usable = (cue) => plain(cue.text).trim() !== '' && cue.end > cue.start;

export function fits(cue, format) {
  const lines = plain(cue.text).split('\n');
  return lines.length <= format.maxLines && lines.every((line) => line.length <= format.maxLine)
    && cue.end - cue.start <= format.maxDuration + 0.002;
}

// Aynı cümlenin parçası mı?
function continues(first, previous, cue) {
  const gap = cue.start - previous.end;
  return usable(previous) && usable(cue)
    && gap > -0.001 && gap < MERGE_GAP - 0.000001
    && !SENTENCE_END.test(plain(previous.text).trim())
    && cue.end - first.start <= MAX_MERGE
    && hiddenKey(cue) === hiddenKey(previous)
    && cue.lang === previous.lang && cue.otherLang === previous.otherLang;
}

// Kelimeleri count parçaya, parçalar birbirine yakın uzunlukta olacak şekilde böler. Sığmazsa undefined.
function balance(words, count, format) {
  let best = [{ cost: 0, texts: [] }]; // best[i]: ilk i kelimenin en dengeli bölünüşü
  for (let part = 1; part <= count; part++) {
    const next = [];
    best.forEach((previous, from) => {
      let text = '';
      for (let to = from + 1; to <= words.length; to++) {
        text = text ? `${text} ${words[to - 1]}` : words[to - 1];
        // Satıra sığmayan tek kelime yine de bir parça olur.
        if (to - from > 1 && !fitsLines(text, format)) break;
        // Sonda tek kelime kalmasın.
        const orphan = count > 1 && part === count && to === words.length && to - from === 1;
        const cost = previous.cost + text.length ** 2 + (orphan ? 1e9 : 0);
        if (!next[to] || cost < next[to].cost) next[to] = { cost, texts: [...previous.texts, text] };
      }
    });
    best = next;
  }
  return best[words.length]?.texts;
}

const totalLength = (texts) => texts.reduce((sum, text) => sum + text.length, 0);

// Önce satıra sığan en az parça bulunur, bir parça uzun sürüyorsa parça sayısı artırılır.
// durations(texts): her parçanın saniye olarak süresi.
export function splitWords(words, durations, format) {
  // Uzun tek kelimede tahmin kelime sayısını geçebilir.
  let count = Math.min(words.length,
    Math.ceil(words.join(' ').length / (format.maxLine * format.maxLines + 1)));
  let shortest = balance(words, count, format);
  while (!shortest) shortest = balance(words, ++count, format);

  for (; count <= words.length; count++) {
    const texts = balance(words, count, format);
    if (texts && durations(texts).every((duration) => duration <= format.maxDuration + 0.001)) return texts;
  }
  return shortest; // süre kelime bölerek kısaltılamıyor
}

function fitGroup(group, format) {
  const [first] = group;
  const { start } = first;
  const { end } = group[group.length - 1];
  if (!usable(first) || (group.length === 1 && fits(first, format))) return group;

  const words = plain(group.map((cue) => cue.text).join(' ')).split(/\s+/).filter(Boolean);
  // Kelime zamanları bilinmediği için süre, parçaların uzunluğuyla orantılı sayılır.
  const texts = splitWords(words,
    (parts) => parts.map((text) => ((end - start) * text.length) / totalLength(parts)), format);
  const length = totalLength(texts);
  const { id, original, translated, ...base } = first;
  let used = 0;
  let from = start;
  const parts = texts.map((text, index) => {
    used += text.length;
    const to = index === texts.length - 1 ? end : round(start + ((end - start) * used) / length);
    const part = { ...base, start: from, end: to, text: splitLines(text, format) };
    from = to;
    return part;
  });

  if (group.length > 1) {
    // Birleştirmek sınırı aşıyorsa altyazılar tek tek ele alınır.
    if (!parts.every((part) => fits(part, format))) return group.flatMap((cue) => fitGroup([cue], format));
    // Hepsi uyuyorsa yalnız sayı azalıyorsa birleştirmeye değer.
    if (group.every((cue) => fits(cue, format)) && parts.length >= group.length) return group;
  }

  const key = hiddenKey(first);
  if (key) {
    const hidden = plain(group.map((cue) => cue[key]).join(' '));
    spreadText(hidden, parts, format).forEach((text, index) => { parts[index][key] = text; });
  }

  const same = parts.length === group.length && parts.every((part, index) =>
    part.start === group[index].start && part.end === group[index].end && part.text === group[index].text);
  return same ? group : parts;
}

// Liste başlangıca göre sıralı olmalı. Değişmeyen altyazılar aynı nesne olarak, yeniler id'siz döner.
export function fitCues(cues, format) {
  const groups = [];
  for (const cue of cues) {
    const group = groups[groups.length - 1];
    if (group && continues(group[0], group[group.length - 1], cue)) group.push(cue);
    else groups.push([cue]);
  }
  return groups.flatMap((group) => fitGroup(group, format));
}
