// Modeller burada çalışır; ana iş parçacığı kilitlenmesin diye ayrı bir Worker.

import { speechModel } from './speech.js';

const LIBRARY = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2';
const translators = new Map(); // model adı -> kurulu çevirici
const files = new Map(); // indirilen dosya -> { loaded, total }
let library = null;

function onDownload(info) {
  if (info.status !== 'progress') return;
  files.set(`${info.name}/${info.file}`, info);
  let loaded = 0;
  let total = 0;
  for (const file of files.values()) {
    loaded += file.loaded;
    total += file.total;
  }
  postMessage({ type: 'progress', stage: 'download', loaded, total });
}

async function createPipeline(task, model, options) {
  library ??= await import(LIBRARY);
  return library.pipeline(task, model, { ...options, progress_callback: onDownload });
}

function errorKind(error) {
  const text = String(error?.message ?? error);
  if (/failed to fetch|networkerror|load failed|dynamically imported/i.test(text)) return 'network';
  if (/memory|allocation|\boom\b/i.test(text)) return 'memory';
  return 'other';
}

async function transcribe({ parts, language, device }) {
  let current = device;
  let transcriber = null;
  for (let index = 0; index < parts.length; index++) {
    try {
      if (!transcriber) {
        const { model, dtype } = speechModel(current);
        transcriber = await createPipeline('automatic-speech-recognition', model, { device: current, dtype });
        postMessage({ type: 'progress', stage: 'ready', key: `${model}:${current}` });
        postMessage({ type: 'progress', stage: 'work', done: index });
      }
      const { samples, silent } = parts[index];
      // Sessiz parçada Whisper olmayan sözler uydurur.
      const result = silent ? { chunks: [] }
        : await transcriber(samples, { language, task: 'transcribe', return_timestamps: 'word' });
      postMessage({ type: 'partial', index, words: result.chunks });
    } catch (error) {
      if (current !== 'webgpu' || errorKind(error) === 'network') throw error;
      // Ekran kartıyla olmadıysa aynı parçadan bir kez de WASM ile denenir.
      await transcriber?.dispose().catch(() => {});
      transcriber = null;
      current = 'wasm';
      files.clear();
      postMessage({ type: 'progress', stage: 'fallback' });
      index--;
    }
  }
  await transcriber?.dispose();
}

async function translate({ texts, models }) {
  // Başka dilin modeli bellekte kalmasın; yeniden gerekirse diskten okunur.
  for (const [name, run] of translators) {
    if (models.some(({ model }) => model === name)) continue;
    translators.delete(name);
    await run.dispose();
  }

  const steps = [];
  for (const { model, options } of models) {
    if (!translators.has(model)) {
      translators.set(model, await createPipeline('translation', model, { device: 'wasm', dtype: 'q8' }));
    }
    postMessage({ type: 'progress', stage: 'ready', key: model });
    steps.push({ run: translators.get(model), options });
  }
  postMessage({ type: 'progress', stage: 'work', done: 0 });

  for (let index = 0; index < texts.length; index++) {
    let text = texts[index];
    for (const { run, options } of steps) text = (await run(text, options))[0].translation_text;
    postMessage({ type: 'partial', index, text });
  }
}

const jobs = { transcribe, translate };

self.onmessage = async ({ data }) => {
  files.clear();
  try {
    await jobs[data.type](data);
    postMessage({ type: 'done' });
  } catch (error) {
    console.error(error);
    postMessage({ type: 'error', kind: errorKind(error) });
  }
};
