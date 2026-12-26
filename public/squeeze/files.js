import { MIN_TEXT_CHARS, loadScript } from '/squeeze/core.js';

// ---------- Any file: the browser pulls out the text where it can, and only the rest is uploaded ----------
const extOf = (name) => String(name).toLowerCase().split('.').pop();
const TEXT_EXT = new Set(
  'txt md markdown csv tsv json xml yaml yml log tex rst srt vtt ini py js ts java c cpp cs m r sql ipynb'.split(
    ' ',
  ),
);
const UPLOAD_MIME = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heif',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  flac: 'audio/flac',
  m4a: 'audio/mp4',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  mpeg: 'video/mpeg',
  mpg: 'video/mpeg',
  avi: 'video/x-msvideo',
  pdf: 'application/pdf',
};
const fail = (code) => Object.assign(new Error(code), { code });
const xmlText = (xml, paragraphTag) =>
  xml
    .replace(new RegExp(`</(${paragraphTag})>`, 'g'), '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
const byNumber = (a, b) =>
  (Number(a.match(/(\d+)\.[a-z]+$/i)?.[1]) || 0) - (Number(b.match(/(\d+)\.[a-z]+$/i)?.[1]) || 0);
async function readZipText(file, ext) {
  await loadScript('/vendor/jszip.min.js', () => window.JSZip);
  let zip;
  try {
    zip = await window.JSZip.loadAsync(file);
  } catch {
    throw fail('badpdf');
  }
  const names = Object.keys(zip.files);
  const read = (n) => zip.file(n).async('string');
  const many = async (list, tag) =>
    (await Promise.all(list.map(read))).map((x) => xmlText(x, tag)).join('\n\n');
  if (ext === 'docx')
    return many(
      names.filter((n) => /^word\/(document|footnotes)\.xml$/.test(n)),
      'w:p',
    );
  if (ext === 'pptx')
    return many(names.filter((n) => /^ppt\/(slides|notesSlides)\/[^/]+\.xml$/.test(n)).sort(byNumber), 'a:p');
  if (ext === 'xlsx') {
    const shared = names.includes('xl/sharedStrings.xml') ? await many(['xl/sharedStrings.xml'], 'si') : '';
    return (
      shared +
      '\n' +
      (await many(names.filter((n) => /^xl\/worksheets\/[^/]+\.xml$/.test(n)).sort(byNumber), 'row'))
    );
  }
  if (['odt', 'odp', 'ods'].includes(ext)) return many(['content.xml'], 'text:p|text:h');
  if (ext === 'epub') return many(names.filter((n) => /\.x?html?$/i.test(n)).sort(), 'p|h1|h2|h3|li|div');
  throw fail('unknown');
}
const htmlText = (html) => {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script,style,noscript,template').forEach((e) => e.remove());
  doc.querySelectorAll('p,div,li,tr,br,h1,h2,h3,h4,h5,h6').forEach((e) => e.append('\n'));
  return doc.body?.textContent || '';
};
const rtfText = (rtf) =>
  rtf
    .replace(/\\'([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\u(-?\d+)\??/g, (_, n) => String.fromCharCode(Number(n) < 0 ? Number(n) + 65536 : Number(n)))
    .replace(/\\[a-z]+-?\d* ?/gi, '')
    .replace(/[{}]/g, '');
const tidy = (text) =>
  String(text)
    .normalize('NFKC')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
// A page of a real lecture has far more text than this; less means most of the PDF is pictures of pages.
const MIN_CHARS_PER_PAGE = 150;
let lastPdfPages = 1;
// Returns { text } when the browser could read it, or { upload: mime } when only a model that sees files can.
// A mostly-image PDF returns both, and `sparse`: reading it as images is better when that is possible.
export async function readAnyFile(file, onPage) {
  const ext = extOf(file.name);
  if (ext === 'pdf' || (file.type === 'application/pdf' && !ext)) {
    const text = await readPdfText(file, onPage);
    if (text.length < MIN_TEXT_CHARS) return { upload: 'application/pdf' };
    return text.length / lastPdfPages < MIN_CHARS_PER_PAGE
      ? { text, upload: 'application/pdf', sparse: true }
      : { text };
  }
  if (UPLOAD_MIME[ext]) return { upload: UPLOAD_MIME[ext] };
  if (/^(image|audio|video)\//.test(file.type)) return { upload: file.type };
  if (['docx', 'pptx', 'xlsx', 'odt', 'odp', 'ods', 'epub'].includes(ext))
    return { text: tidy(await readZipText(file, ext)) };
  if (['doc', 'ppt', 'xls'].includes(ext)) throw fail('oldoffice');
  if (['html', 'htm', 'xhtml'].includes(ext)) return { text: tidy(htmlText(await file.text())) };
  if (ext === 'rtf') return { text: tidy(rtfText(await file.text())) };
  if (TEXT_EXT.has(ext) || file.type.startsWith('text/')) return { text: tidy(await file.text()) };
  // An unknown extension may still be plain text: a null byte near the start says it is not.
  const head = new Uint8Array(await file.slice(0, 4096).arrayBuffer());
  if (head.includes(0)) throw fail('unknown');
  return { text: tidy(await file.text()) };
}
// Reads the text in the student's browser, so a big lecture never has to be uploaded.
export async function readPdfText(file, onPage) {
  await loadScript('/vendor/pdf.min.js', () => window.pdfjsLib);
  window.pdfjsLib.GlobalWorkerOptions.workerSrc = '/vendor/pdf.worker.min.js';
  let doc, url;
  try {
    url = URL.createObjectURL(file);
    doc = await window.pdfjsLib.getDocument({ url, disableAutoFetch: true, disableStream: true }).promise;
  } catch {
    if (url) URL.revokeObjectURL(url);
    throw Object.assign(new Error('badpdf'), { code: 'badpdf' });
  }
  const pages = [];
  lastPdfPages = doc.numPages;
  for (let n = 1; n <= doc.numPages; n += 1) {
    const page = await doc.getPage(n);
    const content = await page.getTextContent();
    pages.push(content.items.map((i) => i.str + (i.hasEOL ? '\n' : ' ')).join(''));
    page.cleanup();
    onPage?.(n, doc.numPages);
  }
  doc.destroy();
  URL.revokeObjectURL(url);
  // NFKC turns the presentation-form Arabic letters many PDFs store back into normal letters.
  return pages
    .join('\n\n')
    .normalize('NFKC')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

export { extOf, fail };
