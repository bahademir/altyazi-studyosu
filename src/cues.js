// Altyazı listesi üzerinde arayüzden bağımsız işlemler.

export const SAMPLE_CUES = [
  { start: 0.5, end: 3, text: 'Bu bir örnek altyazıdır.' },
  { start: 3.2, end: 6, text: 'Metni listeden\ndeğiştirebilirsin.' },
  { start: 6.2, end: 7.2, text: 'Bu satır bilerek çok hızlı geçiyor.' },
  { start: 7.5, end: 10.5, text: 'Blokları sürükleyip zamanı kaydır.' },
  { start: 11, end: 14, text: 'Bitince SRT ya da VTT olarak indir.' },
];

export function sortCues(cues) {
  return [...cues].sort((a, b) => a.start - b.start || a.end - b.end);
}

export function findActive(cues, time) {
  return cues.find((cue) => time >= cue.start && time < cue.end);
}

// Süreyi koruyarak kaydırır; 0 ile video sonu dışına taşırmaz.
export function shiftCue(cue, delta, duration) {
  const length = cue.end - cue.start;
  const latest = Math.max(0, duration - length);
  const start = Math.round(Math.min(Math.max(cue.start + delta, 0), latest) * 1000) / 1000;
  return { ...cue, start, end: Math.round((start + length) * 1000) / 1000 };
}

// Zaman çizelgesinde en fazla 10 aralık olacak çentik adımı (saniye).
export function tickStep(duration) {
  const steps = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800];
  return steps.find((step) => duration / step <= 10) ?? 3600;
}

// localStorage'daki taslak bozuk ya da elle değiştirilmiş olabilir.
export function parseDraft(raw) {
  try {
    const data = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return data
      .filter((cue) => Number.isFinite(cue?.start) && Number.isFinite(cue?.end)
        && typeof cue.text === 'string')
      .map((cue) => {
        const result = { start: cue.start, end: cue.end, text: cue.text };
        // Çeviri alanları eski taslaklarda yoktur.
        for (const key of ['original', 'translated', 'lang', 'otherLang']) {
          if (typeof cue[key] === 'string') result[key] = cue[key];
        }
        return result;
      });
  } catch {
    return [];
  }
}
