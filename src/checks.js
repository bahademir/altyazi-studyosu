// Altyazı denetimleri. Her uyarı nasıl düzeltileceğini de söyler.

export const MAX_CPS = 17;
export const MAX_LINE_LENGTH = 42;
export const MAX_LINES = 2;

// previousEnd: daha önce başlayan altyazıların en geç bitişi.
export function checkCue(cue, previousEnd = 0) {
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
  if (lines.some((line) => line.length > MAX_LINE_LENGTH)) {
    warnings.push(`Satır ${MAX_LINE_LENGTH} karakterden uzun. Enter ile ikiye böl ya da kısalt.`);
  }
  if (lines.length > MAX_LINES) {
    warnings.push(`İkiden fazla satır var. Metni ${MAX_LINES} satıra indir ya da yeni bir altyazıya böl.`);
  }
  if (cue.start < previousEnd) {
    warnings.push('Önceki altyazıyla çakışıyor. Başlangıcı ileri al ya da öncekinin bitişini geri çek.');
  }
  return warnings;
}

// Listedeki her altyazı için uyarı dizisi döner. Liste başlangıca göre sıralı olmalı.
export function checkAll(cues) {
  let previousEnd = 0;
  return cues.map((cue) => {
    const warnings = checkCue(cue, previousEnd);
    previousEnd = Math.max(previousEnd, cue.end);
    return warnings;
  });
}
