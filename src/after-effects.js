// After Effects SRT açamadığı için altyazıları metin katmanı olarak ekleyen ExtendScript (ES3) üretir.

import { FORMATS, STYLE_TAGS } from './formats.js';

const { wide, tall } = FORMATS;

// Dosya kodlaması sorun olmasın diye ASCII dışı her karakter \uXXXX yazılır.
const toAscii = (code) => code.replace(/[^\x00-\x7f]/g,
  (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);

export function toAfterEffects(cues, formatKey) {
  const items = cues
    .map((cue) => ({ start: cue.start, end: cue.end,
      // After Effects satır sonu olarak \r ister.
      text: cue.text.replace(STYLE_TAGS, '').split('\n').filter((line) => line.trim() !== '').join('\r') }))
    .filter((cue) => cue.text !== '' && cue.end > cue.start)
    .map((cue) => `    { start: ${cue.start}, end: ${cue.end}, text: ${JSON.stringify(cue.text)} }`);

  return toAscii(`// Altyazı Stüdyosu: kompozisyonunu aç, File > Scripts > Run Script File ile çalıştır.
(function () {
  var cues = [
${items.join(',\n')}
  ];
  var comp = app.project.activeItem;
  if (!(comp && comp instanceof CompItem)) {
    alert("Önce altyazıların ekleneceği kompozisyonu aç, sonra betiği yeniden çalıştır.");
    return;
  }

  var tall = comp.height > comp.width;
  var fontSize = tall ? comp.width * ${tall.fontShare} : comp.height * ${wide.fontShare};
  var bottom = comp.height * (tall ? ${tall.bottomShare} : ${wide.bottomShare});
  var skipped = 0;

  app.beginUndoGroup("Altyazıları ekle");
  for (var i = 0; i < cues.length; i++) {
    var cue = cues[i];
    if (cue.start >= comp.duration) {
      skipped++;
      continue;
    }
    var layer = comp.layers.addText(cue.text);
    layer.name = "Altyazı " + (i + 1);
    layer.inPoint = cue.start;
    layer.outPoint = cue.end;

    var source = layer.property("ADBE Text Properties").property("ADBE Text Document");
    var doc = source.value;
    doc.text = cue.text;
    doc.fontSize = fontSize;
    doc.applyFill = true;
    doc.fillColor = [1, 1, 1];
    doc.applyStroke = true;
    doc.strokeColor = [0, 0, 0];
    doc.strokeWidth = fontSize * 0.08;
    doc.strokeOverFill = false;
    doc.justification = ParagraphJustification.CENTER_JUSTIFY;
    source.setValue(doc);

    // Tutma noktası metnin alt ortasına alınır; satır sayısı değişse de alt boşluk aynı kalır.
    var rect = layer.sourceRectAtTime(cue.start, false);
    var transform = layer.property("ADBE Transform Group");
    transform.property("ADBE Anchor Point").setValue([rect.left + rect.width / 2, rect.top + rect.height]);
    transform.property("ADBE Position").setValue([comp.width / 2, comp.height - bottom]);
  }
  app.endUndoGroup();

  var notes = [];
  if (skipped > 0) {
    notes.push(skipped + " altyazı kompozisyon süresinden sonra başladığı için eklenmedi.");
  }
  if (tall !== ${formatKey === 'tall'}) {
    notes.push("Satırlar ${FORMATS[formatKey].label} için bölünmüş, kompozisyonun oranı farklı. Taşan satır olabilir.");
  }
  if (notes.length > 0) alert(notes.join("\\n"));
}());
`);
}
