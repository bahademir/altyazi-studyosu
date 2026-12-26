// Çevirinin arayüzden bağımsız kısmı: model seçimi, cümle gruplama ve çeviriyi dağıtma.

import { SENTENCE_END, splitLines } from './speech.js';
import { FORMATS } from './formats.js';

const MAX_GROUP = 5;
const MAX_GAP = 1.5;

const opus = (pair) => ({ model: `Xenova/opus-mt-${pair}`, mb: 110, options: {} });

// Her adım bir model. Türkçeden İngilizce dışındaki dillere İngilizce üzerinden gidilir.
export function modelsFor(from, to) {
  if (from === to) return [];
  if (from === 'tr') return to === 'en' ? [opus('tr-en')] : [opus('tr-en'), ...modelsFor('en', to)];
  if (to === 'tr') {
    return [{ model: 'Xenova/m2m100_418M', mb: 632, options: { src_lang: 'en', tgt_lang: 'tr' } }];
  }
  return [opus(`en-${to}`)];
}

// Cümle altyazılara bölünmüşse bütün olarak çevrilsin diye gruplanır.
export function groupSentences(cues) {
  const groups = [];
  let group = null;
  for (const cue of cues) {
    const previous = group?.at(-1);
    if (!previous || group.length === MAX_GROUP || cue.start - previous.end > MAX_GAP
        || SENTENCE_END.test(previous.text.trim())) {
      group = [];
      groups.push(group);
    }
    group.push(cue);
  }
  return groups;
}

// Gruptaki her altyazıya, özgün metninin uzunluğuyla orantılı sayıda karakterlik kelime verir.
export function spreadText(translated, group, format = FORMATS.wide) {
  const words = translated.split(/\s+/).filter(Boolean);
  const length = words.join(' ').length;
  const total = group.reduce((sum, cue) => sum + cue.text.length, 0) || 1;
  let used = 0; // dağıtılan kelime sayısı
  let position = 0; // dağıtılan karakter sayısı
  let share = 0;

  return group.map((cue, index) => {
    share += cue.text.length;
    const target = (length * share) / total;
    const later = group.length - index - 1;
    const first = used;
    // Her altyazıya en az bir kelime; sonrakilere de kelime kalsın.
    while (used < words.length && (later === 0 || used === first
        || (words.length - used > later && position + words[used].length / 2 <= target))) {
      position += words[used].length + 1;
      used++;
    }
    return splitLines(words.slice(first, used).join(' '), format);
  });
}

// Özgün metin ile çeviri arasında geçiş. from: geri getirilecek alan ('original' ya da 'translated').
export function swapText(cue, from) {
  if (cue[from] === undefined) return;
  cue[from === 'original' ? 'translated' : 'original'] = cue.text;
  cue.text = cue[from];
  delete cue[from];
  [cue.lang, cue.otherLang] = [cue.otherLang, cue.lang];
}
