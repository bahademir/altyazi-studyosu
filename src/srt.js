// Altyazı dosyası okuma ve yazma. Zamanlar saniye cinsindendir.

export function formatTime(seconds, separator = ',') {
  // Önce milisaniyeye yuvarla: 59.9996 "00:00:60,000" değil "00:01:00,000" olmalı.
  const total = Math.max(0, Math.round(seconds * 1000));
  const pad = (value, length = 2) => String(value).padStart(length, '0');
  const hours = Math.floor(total / 3600000);
  const minutes = Math.floor(total / 60000) % 60;
  const secs = Math.floor(total / 1000) % 60;
  return `${pad(hours)}:${pad(minutes)}:${pad(secs)}${separator}${pad(total % 1000, 3)}`;
}

// "01:02:03,500", "02:03.5" ya da "7" kabul eder; geçersizse null döner.
export function parseTime(text) {
  const match = /^(?:(?:(\d+):)?(\d+):)?(\d+)(?:[.,](\d{1,3}))?$/.exec(String(text).trim());
  if (!match) return null;
  const [, hours, minutes, seconds, fraction = ''] = match;
  if (minutes !== undefined && Number(seconds) >= 60) return null;
  if (hours !== undefined && Number(minutes) >= 60) return null;
  return Number(hours ?? 0) * 3600 + Number(minutes ?? 0) * 60 + Number(seconds)
    + Number(fraction.padEnd(3, '0')) / 1000;
}

// Eski Türkçe altyazı dosyaları çoğunlukla UTF-8 değil, Windows-1254 kodludur.
export function decodeText(buffer) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder('windows-1254').decode(buffer);
  }
}

function decodeVtt(line) {
  return line
    .replace(/<[^>]*>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

// SRT ve VTT aynı yapıdadır: boş satırla ayrılmış bloklar ve "-->" içeren zaman satırı.
export function parseSubtitles(source) {
  const text = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const isVtt = text.startsWith('WEBVTT');
  const cues = [];

  for (const block of text.split(/\n[ \t]*\n/)) {
    const lines = block.split('\n').filter((line) => line.trim() !== '');
    if (lines.length === 0 || lines[0].startsWith('NOTE')) continue;

    const timeIndex = lines.findIndex((line) => line.includes('-->'));
    if (timeIndex === -1) continue;

    const [left, right] = lines[timeIndex].split('-->');
    const start = parseTime(left);
    // VTT'de bitişten sonra konum ayarları gelebilir ("align:start" gibi).
    const end = parseTime(right.trim().split(/\s+/)[0]);
    if (start === null || end === null) continue;

    const body = lines.slice(timeIndex + 1);
    cues.push({ start, end, text: (isVtt ? body.map(decodeVtt) : body).join('\n') });
  }
  return cues;
}

// Metindeki boş satır dosyada bloğu ikiye böler, o yüzden atılır.
function textLines(text) {
  return text.split('\n').filter((line) => line.trim() !== '').join('\n');
}

// Bazı programlar metni boş blokta takılır.
const withText = (cues) => cues.filter((cue) => textLines(cue.text) !== '');

export function toSrt(cues) {
  return withText(cues)
    .map((cue, index) =>
      `${index + 1}\n${formatTime(cue.start)} --> ${formatTime(cue.end)}\n${textLines(cue.text)}\n`)
    .join('\n');
}

export function toVtt(cues) {
  const escape = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const blocks = withText(cues).map((cue) =>
    `${formatTime(cue.start, '.')} --> ${formatTime(cue.end, '.')}\n${escape(textLines(cue.text))}\n`);
  return `WEBVTT\n\n${blocks.join('\n')}`;
}
