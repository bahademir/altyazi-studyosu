// Altyazı denetimleri. Her uyarı nasıl düzeltileceğini de söyler.

import { FORMATS } from './formats.js';

export const MAX_CPS = 17;

// previousEnd: daha önce başlayan altyazıların en geç bitişi.
export function checkCue(cue, previousEnd = 0, format = FORMATS.wide) {
  const warnings = [];
  const lines = cue.text.replace(/<[^>]*>/g, '').split('\n');
  const length = lines.join('').length;
  const duration = cue.end - cue.start;

  if (duration <= 0) {
    warnings.push('Bitiş, başlangıçtan sonra olmalı. Bitiş zamanını ileri al.');
  } else if (length / duration > MAX_CPS + 0.001) {
    const needed = (Math.ceil((length / MAX_CPS) * 10) / 10).toFixed(1).replace('.', ',');
    warnings.push(`Çok hızlı okunuyor (saniyede ${Math.ceil(length / duration)} karakter, sınır ${MAX_CPS}). `
      + `Süreyi en az ${needed} saniyeye uzat ya da metni kısalt.`);
  }
  if (lines.some((line) => line.length > format.maxLine)) {
    warnings.push(`Satır ${format.maxLine} karakterden uzun. Enter ile ikiye böl ya da kısalt.`);
  }
  if (lines.length > format.maxLines) {
    warnings.push(`İkiden fazla satır var. Metni ${format.maxLines} satıra indir ya da yeni bir altyazıya böl.`);
  }
  if (cue.start < previousEnd) {
    warnings.push('Önceki altyazıyla çakışıyor. Başlangıcı ileri al ya da öncekinin bitişini geri çek.');
  }
  return warnings;
}

// Listedeki her altyazı için uyarı dizisi döner. Liste başlangıca göre sıralı olmalı.
export function checkAll(cues, format = FORMATS.wide) {
  let previousEnd = 0;
  return cues.map((cue) => {
    const warnings = checkCue(cue, previousEnd, format);
    previousEnd = Math.max(previousEnd, cue.end);
    return warnings;
  });
}
