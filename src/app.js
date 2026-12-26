import { parseSubtitles, toSrt, toVtt, formatTime, parseTime, decodeText } from './srt.js';
import { checkAll } from './checks.js';
import { SAMPLE_CUES, sortCues, findActive, shiftCue, tickStep, parseDraft } from './cues.js';
import { createAiPanel } from './ai-panel.js';
import { FORMATS, formatFor, fitCues, previewBox } from './formats.js';
import { toAfterEffects } from './after-effects.js';

const DRAFT_KEY = 'altyazi-studyosu-taslak';
const SAMPLE_VIDEO = './ornek.mp4';

const $ = (selector) => document.querySelector(selector);
const video = $('#video');
const list = $('#cue-list');
const track = $('#track');
const playhead = $('#playhead');
const rows = new Map(); // altyazı id -> liste satırı

let cues = [];
let nextId = 1;
let selectedId = null;
let activeId = null;
let undoState = null; // silme ya da bölme öncesi liste
let downloaded = false; // liste son değişiklikten sonra indirildi mi
let objectUrl = null;
let videoName = 'altyazi';
let videoSource = null; // File ya da örnek videonun adresi; sesini okumak için
let frame = 0;

const withIds = (items) => sortCues(items.map((cue) => ({ ...cue, id: nextId++ })));
const findCue = (id) => cues.find((cue) => cue.id === id);
const formatKey = () => $('#format').value;
const currentFormat = () => FORMATS[formatKey()];

function announce(message) {
  $('#status').textContent = message;
}

// Taslak

function saveDraft() {
  try {
    const data = cues.map(({ id, ...cue }) => cue);
    localStorage.setItem(DRAFT_KEY, JSON.stringify(data));
  } catch {
    announce('Taslak bu tarayıcıda saklanamıyor. Kapatmadan önce dosyayı indir.');
  }
}

function loadDraft() {
  try {
    return parseDraft(localStorage.getItem(DRAFT_KEY));
  } catch {
    return [];
  }
}

// Video

function hasVideo() {
  return video.readyState > 0;
}

function timelineDuration() {
  const lastEnd = Math.max(0, ...cues.map((cue) => cue.end));
  if (Number.isFinite(video.duration)) return Math.max(video.duration, lastEnd);
  return Math.max(15, lastEnd + 2);
}

// source: File ya da adres.
function setVideo(source, name) {
  ai.cancel('generate'); // eski videonun altyazısı yeni videoya gelmesin
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  videoSource = source;
  objectUrl = source instanceof Blob ? URL.createObjectURL(source) : null;
  videoName = name.replace(/\.[^.]+$/, '') || 'altyazi';
  $('#video-error').hidden = true;
  $('#empty-video').hidden = true;
  $('#player').hidden = false;
  video.src = objectUrl ?? source;
  updateNewVideo();
}

function clearVideo() {
  video.pause();
  video.removeAttribute('src');
  video.load(); // adres kalkınca oynatıcıyı boşaltır
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = null;
  videoSource = null;
  videoName = 'altyazi';
  $('#player').hidden = true;
  $('#player').classList.remove('tall');
  $('#video-error').hidden = true;
  $('#empty-video').hidden = false;
}

function seek(time) {
  if (!hasVideo()) return;
  video.currentTime = Math.min(Math.max(time, 0), video.duration);
}

function togglePlay() {
  if (!hasVideo()) return;
  if (video.paused) video.play().catch(() => announce('Video oynatılamadı.'));
  else video.pause();
}

video.addEventListener('error', () => {
  $('#player').hidden = true;
  $('#empty-video').hidden = false;
  ai.update();
  const error = $('#video-error');
  error.hidden = false;
  error.textContent = video.getAttribute('src') === SAMPLE_VIDEO
    ? 'Örnek video (ornek.mp4) açılamadı. Kendi videonu seçebilirsin.'
    : 'Bu video açılamadı. MP4 (H.264) ya da WebM biçiminde bir dosya dene.';
});

// Ekranı güncelleme

function updatePlayback() {
  const time = video.currentTime;
  const active = findActive(cues, time);
  // SRT'deki <i> gibi etiketler ekranda yazı olarak görünmesin.
  $('#overlay').textContent = active?.text.replace(/<[^>]*>/g, '') ?? '';
  playhead.style.left = `${(time / timelineDuration()) * 100}%`;
  $('#clock').textContent = formatTime(time);

  const id = active?.id ?? null;
  if (id === activeId) return;
  activeId = id;
  markRows();
  // Kullanıcı listede yazarken liste kaymasın.
  if (id !== null && !list.contains(document.activeElement)) {
    const row = rows.get(id);
    // Sayfayı değil yalnız listeyi kaydır.
    const top = row.offsetTop - list.offsetTop;
    if (top < list.scrollTop || top + row.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = top;
    }
  }
}

// Yazı, videonun görüntü alanındaki seçili orana göre yerleşir.
function layoutOverlay() {
  const player = $('#player');
  const overlay = $('#overlay');
  const crop = $('#crop');
  const { clientWidth: width, clientHeight: height } = player;
  if (!width || !height) return;

  const format = currentFormat();
  const videoWidth = video.videoWidth || width;
  const videoHeight = video.videoHeight || height;
  const box = previewBox(width, height, videoWidth, videoHeight, format.ratio);

  const fontBase = format.fontBase === 'width' ? box.width : box.height;
  const bottom = height - box.top - box.height + box.height * format.bottomShare;
  overlay.style.fontSize = `${fontBase * format.fontShare}px`;
  overlay.style.bottom = `${Math.max(76, bottom)}px`; // video denetimlerinin üstünde kalsın
  overlay.style.left = `${box.left + box.width * 0.085}px`;
  overlay.style.width = `${box.width * 0.83}px`;

  // Videonun oranı farklıysa kesit sınırı gösterilir.
  crop.hidden = Math.abs(videoWidth / videoHeight / format.ratio - 1) < 0.01;
  for (const key of ['left', 'top', 'width', 'height']) crop.style[key] = `${box[key]}px`;
}

function markRows() {
  for (const [id, row] of rows) {
    row.classList.toggle('active', id === activeId);
    row.classList.toggle('selected', id === selectedId);
  }
  for (const block of track.querySelectorAll('.block')) {
    block.classList.toggle('selected', Number(block.dataset.id) === selectedId);
  }
}

function updateWarnings() {
  const all = checkAll(cues, currentFormat());
  cues.forEach((cue, index) => {
    const items = all[index].map((message) => {
      const item = document.createElement('li');
      item.textContent = message;
      return item;
    });
    rows.get(cue.id).querySelector('.warnings').replaceChildren(...items);
  });
}

function createRow(id) {
  const row = $('#cue-template').content.firstElementChild.cloneNode(true);
  row.dataset.id = id;
  return row;
}

// Var olan satırlar yeniden kullanılır; böylece odak ve imleç kaybolmaz.
function renderList() {
  const focused = document.activeElement;

  for (const [id, row] of rows) {
    if (!findCue(id)) {
      row.remove();
      rows.delete(id);
    }
  }

  cues.forEach((cue, index) => {
    if (!rows.has(cue.id)) rows.set(cue.id, createRow(cue.id));
    const row = rows.get(cue.id);
    if (list.children[index] !== row) list.insertBefore(row, list.children[index] ?? null);
    row.setAttribute('aria-label', `Altyazı ${index + 1}`);
    row.querySelector('.number').textContent = index + 1;
    row.querySelector('.start').value = formatTime(cue.start);
    row.querySelector('.end').value = formatTime(cue.end);
    const text = row.querySelector('.text');
    if (text.value !== cue.text) text.value = cue.text;
  });

  if (focused !== document.activeElement && list.contains(focused)) focused.focus();
  updateWarnings();
}

function positionBlock(block, cue, duration) {
  block.style.left = `${(cue.start / duration) * 100}%`;
  block.style.width = `${(Math.max(cue.end - cue.start, 0) / duration) * 100}%`;
}

function renderTimeline() {
  const duration = timelineDuration();

  const step = tickStep(duration);
  const ticks = [];
  for (let time = 0; time < duration; time += step) {
    const tick = document.createElement('span');
    tick.style.left = `${(time / duration) * 100}%`;
    tick.textContent = formatTime(time).slice(time >= 3600 ? 0 : 3, 8);
    ticks.push(tick);
  }
  $('#ticks').replaceChildren(...ticks);

  const blocks = cues.map((cue) => {
    const block = document.createElement('button');
    block.type = 'button';
    block.className = 'block';
    block.dataset.id = cue.id;
    block.textContent = cue.text;
    block.setAttribute('aria-label', `${formatTime(cue.start)} altyazısı: ${cue.text || 'boş'}`);
    positionBlock(block, cue, duration);
    return block;
  });
  $('#blocks').replaceChildren(...blocks);
}

function render() {
  renderList();
  renderTimeline();
  const empty = cues.length === 0;
  $('#empty-list').hidden = !empty;
  $('#download-srt').disabled = empty;
  $('#download-vtt').disabled = empty;
  $('#download-ae').disabled = empty;
  updateNewVideo();
  ai.update();
  updatePlayback();
  markRows();
}

function updateNewVideo() {
  $('#new-video').disabled = !videoSource && cues.length === 0;
}

function updateFit() {
  const fitted = fitCues(cues, currentFormat());
  const changes = fitted.length !== cues.length || fitted.some((cue, index) => cue !== cues[index]);
  $('#fit').disabled = ai.busy() || !changes;
}

// Geri al yalnız hemen sonrasında geçerli; yeni düzenlemenin üstüne eski liste gelmesin.
function dropUndo() {
  undoState = null;
  $('#undo').hidden = true;
}

function keepUndo(state) {
  undoState = state;
  $('#undo').hidden = false;
  $('#undo').focus();
}

const snapshot = () => ({ cues: cues.map((cue) => ({ ...cue })), selectedId });

// Listedeki items yerine replacements konur; yeni altyazılar numara alır.
function replaceItems(items, replacements) {
  const removed = new Set(items);
  cues = cues.filter((cue) => !removed.has(cue))
    .concat(replacements.map((cue) => (cue.id ? cue : { ...cue, id: nextId++ })));
  if (!findCue(selectedId)) selectedId = null;
}

function commit() {
  dropUndo();
  downloaded = false;
  cues = sortCues(cues);
  render();
  saveDraft();
}

// Düzenleme

function select(id) {
  selectedId = id;
  markRows();
}

function addCue() {
  const start = Math.round(video.currentTime * 1000) / 1000;
  let end = start + 2;
  if (hasVideo() && video.duration > start) end = Math.min(end, video.duration);
  const cue = { id: nextId++, start, end, text: '' };
  cues.push(cue);
  selectedId = cue.id;
  commit();
  rows.get(cue.id).querySelector('.text').focus();
}

// edge: 'start' ya da 'end'
function setToNow(edge, id = selectedId ?? activeId) {
  const cue = findCue(id);
  if (!cue) {
    announce('Önce listeden bir altyazı seç.');
    return;
  }
  cue[edge] = Math.round(video.currentTime * 1000) / 1000;
  selectedId = id;
  commit();
}

function deleteCue(id) {
  const before = snapshot();
  cues = cues.filter((cue) => cue.id !== id);
  if (selectedId === id) selectedId = null;
  commit();
  keepUndo(before);
  announce('Altyazı silindi.');
}

function fitToFormat() {
  const before = snapshot();
  replaceItems(cues, fitCues(cues, currentFormat()));
  commit();
  keepUndo(before);
  announce(`Altyazılar ${currentFormat().label} biçimine göre bölündü.`);
}

function undo() {
  if (!undoState) return;
  ({ cues, selectedId } = undoState);
  commit();
  announce('Geri alındı.');
}

// Var olan liste sorulmadan silinmesin.
function confirmReplace() {
  return cues.length === 0 || confirm('Listedeki altyazıların yerine yenileri gelecek. Devam edilsin mi?');
}

function replaceCues(items) {
  if (!confirmReplace()) return false;
  ai.cancel();
  loadCues(items);
  return true;
}

function loadCues(items) {
  cues = withIds(items);
  selectedId = null;
  list.scrollTop = 0;
  commit();
}

// Videoyu ve listeyi kaldırıp başlangıç ekranına döner. Dil seçimleri kalır.
function newVideo() {
  if (cues.length > 0 && !downloaded
      && !confirm('Bu altyazıları son haliyle indirmedin, silinecekler. Yeni videoya geçilsin mi?')) return;
  ai.cancel();
  clearVideo();
  $('#format').value = 'wide';
  loadCues([]);
  announce('Ekran sıfırlandı. Yeni videonu seç.');
  $('#empty-video [data-open]').focus();
}

// Dosyalar

async function openFile(file) {
  if (!file) return;
  if (/\.(srt|vtt)$/i.test(file.name)) {
    const items = parseSubtitles(decodeText(await file.arrayBuffer()));
    if (items.length === 0) {
      announce('Bu dosyada altyazı bulunamadı. SRT ya da VTT dosyası seç.');
    } else if (replaceCues(items)) {
      announce(`${items.length} altyazı içe aktarıldı.`);
    }
  } else if (file.type.startsWith('video/') || /\.(mp4|webm|mov|mkv|ogv)$/i.test(file.name)) {
    setVideo(file, file.name);
    announce(`${file.name} açıldı.`);
  } else {
    announce('Bu dosya türü desteklenmiyor. Video, SRT ya da VTT seç.');
  }
}

function download(content, extension) {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  // Dil biliniyorsa dosya adına eklenir: video.en.srt
  const lang = (cues.find((cue) => cue.original !== undefined) ?? cues.find((cue) => cue.lang))?.lang;
  link.download = [videoName, lang, extension].filter(Boolean).join('.');
  link.click();
  downloaded = true;
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Olaylar: düğmeler ve dosyalar

for (const button of document.querySelectorAll('[data-open]')) {
  button.addEventListener('click', () => $(button.dataset.open).click());
}

for (const input of [$('#video-input'), $('#subtitle-input')]) {
  input.addEventListener('change', () => {
    openFile(input.files[0]);
    input.value = ''; // aynı dosya tekrar seçilebilsin
  });
}

document.addEventListener('dragover', (event) => event.preventDefault());
document.addEventListener('drop', (event) => {
  event.preventDefault();
  for (const file of event.dataTransfer.files) openFile(file);
});

$('#sample').addEventListener('click', () => {
  setVideo(SAMPLE_VIDEO, 'ornek');
  replaceCues(SAMPLE_CUES);
});
$('#add').addEventListener('click', addCue);
$('#undo').addEventListener('click', undo);
$('#new-video').addEventListener('click', newVideo);
$('#fit').addEventListener('click', fitToFormat);
$('#download-srt').addEventListener('click', () => download(toSrt(cues), 'srt'));
$('#download-vtt').addEventListener('click', () => download(toVtt(cues), 'vtt'));
$('#download-ae').addEventListener('click',
  () => download(toAfterEffects(cues, formatKey()), 'after-effects.jsx'));

function showFormat() {
  updateWarnings();
  updateFit();
  layoutOverlay();
}

$('#format').addEventListener('change', showFormat);
new ResizeObserver(layoutOverlay).observe($('#player'));

// Olaylar: altyazı listesi

list.addEventListener('click', (event) => {
  const row = event.target.closest('.cue');
  if (!row) return;
  const id = Number(row.dataset.id);
  const action = event.target.closest('button')?.dataset.action;

  if (action === 'delete') deleteCue(id);
  else if (action === 'start' || action === 'end') setToNow(action, id);
  else {
    select(id);
    seek(findCue(id).start);
  }
});

list.addEventListener('focusin', (event) => {
  const row = event.target.closest('.cue');
  if (row) select(Number(row.dataset.id));
});

list.addEventListener('input', (event) => {
  if (!event.target.matches('.text')) return;
  const cue = findCue(Number(event.target.closest('.cue').dataset.id));
  cue.text = event.target.value;
  dropUndo();
  downloaded = false;
  updateWarnings();
  renderTimeline();
  updatePlayback();
  markRows();
  saveDraft();
  ai.update();
});

list.addEventListener('change', (event) => {
  const input = event.target;
  if (!input.matches('.start, .end')) return;
  const cue = findCue(Number(input.closest('.cue').dataset.id));
  const edge = input.matches('.start') ? 'start' : 'end';
  const time = parseTime(input.value);
  if (time === null) {
    input.value = formatTime(cue[edge]);
    announce('Zaman anlaşılamadı. Örnek biçim: 00:01:05,500');
    return;
  }
  cue[edge] = time;
  // Sıralama, odak sonraki alana geçtikten sonra yapılsın.
  setTimeout(commit);
});

// Olaylar: zaman çizelgesi

track.addEventListener('click', (event) => {
  if (event.target.closest('.block')) return;
  const box = track.getBoundingClientRect();
  seek(((event.clientX - box.left) / box.width) * timelineDuration());
});

track.addEventListener('pointerdown', (event) => {
  const block = event.target.closest('.block');
  if (!block || event.button !== 0) return;
  const original = findCue(Number(block.dataset.id));
  const duration = timelineDuration();
  const width = track.getBoundingClientRect().width;
  let moved = original;
  let dragging = false;

  const move = (moveEvent) => {
    const distance = moveEvent.clientX - event.clientX;
    // Birkaç piksellik titreme sürükleme sayılmaz.
    if (!dragging && Math.abs(distance) < 4) return;
    dragging = true;
    moved = shiftCue(original, (distance / width) * duration, duration);
    positionBlock(block, moved, duration);
  };

  const finish = (endEvent) => {
    block.removeEventListener('pointermove', move);
    block.removeEventListener('pointerup', finish);
    block.removeEventListener('pointercancel', finish);
    selectedId = original.id;
    if (endEvent.type === 'pointercancel') {
      renderTimeline();
      markRows();
    } else if (dragging) {
      Object.assign(original, { start: moved.start, end: moved.end });
      commit();
      seek(original.start);
    } else {
      markRows();
      seek(original.start);
    }
  };

  block.setPointerCapture(event.pointerId);
  block.addEventListener('pointermove', move);
  block.addEventListener('pointerup', finish);
  block.addEventListener('pointercancel', finish);
});

// Klavyeyle basılan blok (fare tıklaması yukarıda ele alınıyor).
track.addEventListener('click', (event) => {
  const block = event.target.closest('.block');
  if (!block || event.detail !== 0) return;
  const cue = findCue(Number(block.dataset.id));
  select(cue.id);
  seek(cue.start);
});

// Olaylar: oynatma

function followPlayback() {
  updatePlayback();
  if (!video.paused) frame = requestAnimationFrame(followPlayback);
}

video.addEventListener('play', () => {
  cancelAnimationFrame(frame);
  followPlayback();
});
for (const name of ['pause', 'seeked', 'timeupdate']) video.addEventListener(name, updatePlayback);
video.addEventListener('loadedmetadata', () => {
  if (video.videoWidth) $('#format').value = formatFor(video.videoWidth, video.videoHeight);
  // Telefonda dikey video için oynatıcı uzar, yoksa önizleme yazısı okunmaz.
  $('#player').classList.toggle('tall', video.videoHeight > video.videoWidth);
  showFormat();
  renderTimeline();
  markRows();
  updatePlayback();
  ai.update();
});
video.addEventListener('emptied', () => ai.update());

// Olaylar: kısayollar. Videonun kendi tuş davranışından önce yakalanır (capture).

const shortcuts = {
  ' ': togglePlay,
  n: addCue,
  i: () => setToNow('start'),
  ı: () => setToNow('start'), // Türkçe klavyede noktasız ı
  İ: () => setToNow('start'),
  o: () => setToNow('end'),
  ArrowLeft: () => seek(video.currentTime - 1),
  ArrowRight: () => seek(video.currentTime + 1),
};

document.addEventListener('keydown', (event) => {
  if ($('#consent').open) return;
  const typing = event.target.matches('input, textarea, select');
  if (typing && event.key === 'Escape') event.target.blur();
  if (typing || event.ctrlKey || event.metaKey || event.altKey) return;
  // Odaktaki düğmede boşluk, düğmeye basmalı.
  if (event.key === ' ' && event.target.matches('button, summary')) return;

  const key = event.key.length === 1 && event.key !== 'İ' ? event.key.toLowerCase() : event.key;
  const action = shortcuts[key];
  if (!action) return;
  event.preventDefault();
  event.stopPropagation();
  action();
}, true);

const ai = createAiPanel({
  getCues: () => cues,
  getSource: () => videoSource,
  hasVideo,
  confirmReplace,
  loadCues,
  appendCues: (items) => {
    cues.push(...items.map((cue) => ({ ...cue, id: nextId++ })));
    commit();
  },
  commit,
  announce,
  getFormat: currentFormat,
  replaceItems,
  updateFit,
});

cues = withIds(loadDraft());
render();
