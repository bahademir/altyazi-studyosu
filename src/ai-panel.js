// Otomatik altyazı ve çeviri arayüzü. Modellerin kendisi ai-worker.js içinde çalışır.

import { speechModel, splitAtSilence, wordsToCues } from './speech.js';
import { modelsFor, groupSentences, spreadText, swapText } from './translate.js';
import { fits, fitCues } from './formats.js';

const MODELS_KEY = 'altyazi-studyosu-modeller';
const SAMPLE_RATE = 16000;
const MAX_FILE = 1024 ** 3;
const NO_SPEECH = 'Bu videoda konuşma bulunamadı. Altyazıyı elle ekleyebilirsin.';
const CHECK_NOTE = 'Otomatik metinde hata olabilir. İndirmeden önce oku.';
const ERRORS = {
  network: 'İnternete ulaşılamadı. Bağlantını kontrol edip tekrar dene.',
  memory: 'Bellek yetmedi. Diğer sekmeleri kapatıp tekrar dene ya da daha kısa bir video kullan.',
  other: 'İşlem tamamlanamadı. Sayfayı yenileyip tekrar dene; tarayıcının belleği yetmemiş de olabilir.',
};

const $ = (selector) => document.querySelector(selector);

// Kullanıcıya gösterilecek hata.
class UserError extends Error {}

function downloadedModels() {
  try {
    const data = JSON.parse(localStorage.getItem(MODELS_KEY));
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

function rememberModel(key) {
  try {
    localStorage.setItem(MODELS_KEY, JSON.stringify([...new Set([...downloadedModels(), key])]));
  } catch {
    // Saklanamazsa bir dahaki sefere yeniden sorulur.
  }
}

const totalMb = (models) => models.reduce((sum, model) => sum + model.mb, 0);

async function detectDevice() {
  try {
    const adapter = await navigator.gpu?.requestAdapter();
    return adapter?.features.has('shader-f16') ? 'webgpu' : 'wasm';
  } catch {
    return 'wasm';
  }
}

// İlk indirmeden önce açık onay ister.
function askDownload(models) {
  const saved = downloadedModels();
  const missing = models.filter((model) => !saved.includes(model.key));
  if (missing.length === 0) return true;

  const items = missing.map(({ model, mb }) => {
    const item = document.createElement('li');
    item.textContent = `${model} (${mb} MB)`;
    return item;
  });
  $('#consent-models').replaceChildren(...items);
  $('#consent-total').textContent = `Toplam ${totalMb(missing)} MB.`;

  const dialog = $('#consent');
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'ok'), { once: true });
  });
}

// Videonun sesini 16 kHz tek kanala çevirir.
async function readAudio(source) {
  let buffer;
  try {
    buffer = await (source instanceof Blob ? source : await (await fetch(source)).blob()).arrayBuffer();
  } catch {
    throw new UserError('Video dosyası okunamadı. Dosyayı yeniden seç.');
  }

  const context = new AudioContext({ sampleRate: SAMPLE_RATE });
  let audio;
  try {
    audio = await context.decodeAudioData(buffer);
  } catch {
    throw new UserError('Videonun sesi çözülemedi. Videoda ses olmayabilir ya da ses biçimi desteklenmiyor. '
      + 'MP4 (AAC) ya da WebM dene.');
  } finally {
    context.close();
  }
  if (audio.length === 0) throw new UserError('Bu videoda ses yok.');

  const mono = new Float32Array(audio.length);
  for (let channel = 0; channel < audio.numberOfChannels; channel++) {
    const data = audio.getChannelData(channel);
    for (let i = 0; i < data.length; i++) mono[i] += data[i] / audio.numberOfChannels;
  }
  return mono;
}

// app: listeye erişim için app.js'in verdiği işlevler.
export function createAiPanel(app) {
  let worker = null;
  let job = null; // süren iş: { kind: 'generate' | 'translate' }
  let wasEmpty = true;

  const speechLang = () => $('#speech-lang').value;
  const targetLang = () => ($('#target-lang').value === 'same' ? speechLang() : $('#target-lang').value);
  const hasText = () => app.getCues().some((cue) => cue.text.trim() !== '');

  function update() {
    const cues = app.getCues();
    // Liste dolunca bölüm kapanır, altyazılara yer kalsın.
    if (wasEmpty !== (cues.length === 0)) {
      wasEmpty = cues.length === 0;
      $('#ai').open = wasEmpty;
    }
    // Örnek videoda yalnız bip sesi var; Whisper böyle seslerde olmayan sözler uydurur.
    const isSample = app.hasVideo() && !(app.getSource() instanceof Blob);
    $('#generate').disabled = job !== null || !app.hasVideo() || isSample;
    $('#ai-reason').hidden = app.hasVideo() && !isSample;
    $('#ai-reason').textContent = isSample
      ? 'Örnek videoda konuşma yok. Denemek için konuşma olan bir video aç.'
      : 'Otomatik altyazı için önce konuşma olan bir video aç.';
    $('#translate').disabled = job !== null || !hasText() || speechLang() === targetLang();
    $('#speech-lang').disabled = job !== null;
    $('#target-lang').disabled = job !== null;

    const translated = cues.some((cue) => cue.original !== undefined);
    const toggle = $('#toggle-text');
    toggle.hidden = !translated && !cues.some((cue) => cue.translated !== undefined);
    toggle.disabled = job !== null;
    toggle.textContent = translated ? 'Özgün metne dön' : 'Çeviriyi göster';
    app.updateFit();
  }

  // value verilmezse çubuk belirsiz durumda döner.
  function showStep(message, value, max) {
    const bar = $('#ai-bar');
    if (value === undefined) {
      bar.removeAttribute('value');
    } else {
      bar.max = max;
      bar.value = value;
    }
    $('#ai-step').textContent = message;
  }

  function finish(message) {
    job = null;
    $('#ai-progress').hidden = true;
    app.announce(message);
    update();
  }

  // Worker'ı kapatmak süren indirmeyi ve modeli de durdurur; gelen altyazılar kalır.
  function stopWorker() {
    if (worker) worker.onmessage = null; // yoldaki mesaj sıfırlanan listeye altyazı eklemesin
    worker?.terminate();
    worker = null;
  }

  function cancel(kind) {
    if (!job || (kind && job.kind !== kind)) return;
    stopWorker();
    if ($('#consent').open) $('#consent').close();
    finish('Durduruldu.');
  }

  // Worker'a bir iş verir. İş durdurulursa söz hiç sonuçlanmaz.
  function runWorker(message, transfer, { mb, label, total, onPartial }) {
    worker ??= new Worker(new URL('./ai-worker.js', import.meta.url), { type: 'module' });
    let expected = mb;
    let cached = false;
    let notice = '';
    showStep('Model hazırlanıyor');

    return new Promise((resolve, reject) => {
      const fail = (kind) => {
        stopWorker();
        reject(new UserError(ERRORS[navigator.onLine ? kind : 'network']));
      };
      worker.onerror = () => fail('other');
      worker.onmessage = ({ data }) => {
        if (data.type === 'done') resolve();
        else if (data.type === 'error') fail(data.kind);
        else if (data.type === 'partial') {
          onPartial(data);
          showStep(`${notice}${label}: ${data.index + 1} / ${total} ${message.type === 'translate' ? 'cümle' : 'bölüm'}`,
            data.index + 1, total);
        } else if (data.stage === 'download' && !cached) {
          const all = Math.max(expected, Math.round(data.total / 1e6));
          const loaded = Math.min(Math.round(data.loaded / 1e6), all);
          showStep(`${notice}Model iniyor: ${loaded} / ${all} MB`, loaded, all);
        } else if (data.stage === 'ready') {
          rememberModel(data.key);
        } else if (data.stage === 'work') {
          showStep(`${notice}${label}: ${data.done} / ${total} ${message.type === 'translate' ? 'cümle' : 'bölüm'}`,
            data.done, total);
        } else if (data.stage === 'fallback') {
          notice = 'Ekran kartı kullanılamadı, daha yavaş yöntemle sürüyor. ';
          app.announce(notice.trim());
          expected = speechModel('wasm').mb;
          cached = downloadedModels().includes(`${speechModel('wasm').model}:wasm`);
          showStep(`${notice}Model hazırlanıyor`);
        }
      };
      // Daha önce inen model diskten okunur, "iniyor" denmez.
      const saved = downloadedModels();
      cached = message.keys.every((key) => saved.includes(key));
      worker.postMessage(message, transfer);
    });
  }

  // Kuruluma ve onaya kadar olan ortak başlangıç. run, işin kendisi.
  async function start(kind, run) {
    const current = { kind };
    job = current;
    $('#ai-progress').hidden = false;
    showStep('Hazırlanıyor');
    app.announce('');
    update();
    try {
      const message = await run(() => job === current);
      if (job === current) finish(message);
    } catch (error) {
      if (job !== current) return;
      if (!(error instanceof UserError)) console.error(error);
      finish(error instanceof UserError ? error.message : ERRORS.other);
    }
  }

  // Listedeki altyazıları cümle cümle çevirir.
  async function translateCues(from, to, format, isCurrent) {
    const sources = app.getCues()
      .map((cue) => ({ id: cue.id, start: cue.start, end: cue.end,
        text: (cue.original ?? cue.text).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim(),
        raw: cue.original ?? cue.text }))
      .filter((cue) => cue.text !== '');
    const groups = groupSentences(sources);
    const models = modelsFor(from, to);

    const onPartial = ({ index, text }) => {
      const group = groups[index];
      const texts = spreadText(text, group, format);
      const done = [];
      group.forEach((source, i) => {
        const cue = app.getCues().find((item) => item.id === source.id);
        // Bu arada silinen ya da elle değiştirilen altyazıya dokunma.
        if (!cue || (cue.original ?? cue.text) !== source.raw) return;
        Object.assign(cue, { original: source.raw, text: texts[i], lang: to, otherLang: from });
        delete cue.translated;
        done.push(cue);
      });
      // Çeviri uzayabilir; sınırı aşan cümle yeniden bölünür.
      if (done.some((cue) => !fits(cue, format))) app.replaceItems(done, fitCues(done, format));
      app.commit();
    };

    if (!isCurrent()) return;
    await runWorker(
      { type: 'translate', texts: groups.map((group) => group.map((cue) => cue.text).join(' ')),
        models, keys: models.map(({ model }) => model) },
      [],
      { mb: totalMb(models.filter(({ model }) => !downloadedModels().includes(model))), label: 'Çevriliyor', total: groups.length, onPartial },
    );
  }

  const translationModels = (from, to) => modelsFor(from, to).map((step) => ({ ...step, key: step.model }));

  function generate() {
    const source = app.getSource();
    const from = speechLang();
    const to = targetLang();
    const format = app.getFormat();
    if (source instanceof Blob && source.size > MAX_FILE) {
      app.announce('Video 1 GB\'tan büyük. Daha küçük bir dosya seç.');
      return;
    }
    if (!app.confirmReplace()) return;
    const before = JSON.stringify(app.getCues());

    start('generate', async (isCurrent) => {
      const device = await detectDevice();
      const speech = speechModel(device);
      const key = `${speech.model}:${speech.device}`;
      if (!isCurrent()) return;
      if (!(await askDownload([{ ...speech, key }, ...translationModels(from, to)]))) return 'İndirme başlatılmadı.';
      if (!isCurrent()) return;

      showStep('Videonun sesi hazırlanıyor');
      const audio = await readAudio(source);
      if (!isCurrent()) return;
      // Her parça kendi belleğiyle gönderilsin.
      const parts = splitAtSilence(audio, SAMPLE_RATE).map((part) => ({ ...part, samples: part.samples.slice() }));
      if (parts.every((part) => part.silent)) throw new UserError(NO_SPEECH);
      const info = parts.map(({ offset, samples }) => ({ offset, duration: samples.length / SAMPLE_RATE }));

      let count = 0;
      const onPartial = ({ index, words }) => {
        const { offset, duration } = info[index];
        const items = wordsToCues(words, duration, format).map((cue) => ({
          start: Math.round((cue.start + offset) * 1000) / 1000,
          end: Math.round((cue.end + offset) * 1000) / 1000,
          text: cue.text,
          lang: from,
        }));
        if (items.length === 0) return;
        if (count > 0) {
          app.appendCues(items);
        } else if (JSON.stringify(app.getCues()) === before || app.confirmReplace()) {
          // Liste onaydan sonra değiştiyse yukarıda yeniden sorulur.
          app.loadCues(items);
        } else {
          cancel();
          return;
        }
        count += items.length;
      };

      await runWorker(
        { type: 'transcribe', parts, language: from, device, keys: [key] },
        parts.map((part) => part.samples.buffer),
        { mb: speech.mb, label: 'Konuşma yazıya dökülüyor', total: parts.length, onPartial },
      );
      if (!isCurrent()) return;
      if (count === 0) throw new UserError(NO_SPEECH);
      if (from !== to) await translateCues(from, to, format, isCurrent);
      return `Altyazılar hazır. ${CHECK_NOTE}`;
    });
  }

  function translate() {
    const from = speechLang();
    const to = targetLang();
    const format = app.getFormat();
    const translatedBefore = app.getCues().some((cue) => cue.original !== undefined || cue.translated !== undefined);
    if (translatedBefore && !confirm('Var olan çeviri yenisiyle değişecek. Devam edilsin mi?')) return;

    start('translate', async (isCurrent) => {
      if (!(await askDownload(translationModels(from, to)))) return 'İndirme başlatılmadı.';
      await translateCues(from, to, format, isCurrent);
      return `Çeviri hazır. ${CHECK_NOTE}`;
    });
  }

  $('#generate').addEventListener('click', generate);
  $('#translate').addEventListener('click', translate);
  $('#ai-stop').addEventListener('click', () => cancel());
  $('#speech-lang').addEventListener('change', update);
  $('#target-lang').addEventListener('change', update);
  $('#toggle-text').addEventListener('click', () => {
    const from = app.getCues().some((cue) => cue.original !== undefined) ? 'original' : 'translated';
    for (const cue of app.getCues()) swapText(cue, from);
    app.commit();
  });

  return { update, cancel, busy: () => job !== null };
}
