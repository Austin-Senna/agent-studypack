// Build one topic page, or the script and styles a study pack's pages share.
import { readFileSync, writeFileSync, mkdirSync, cpSync, existsSync } from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { resolve, dirname, extname } from 'node:path';
import { parseArgs } from 'node:util';
import { upgrade } from './lib/schema.js';
import { outline } from './lib/pack.js';
import { escapeHtml } from './lib/prose.js';

const here = (p) => new URL(p, import.meta.url);
const read = (p) => readFileSync(here(p), 'utf8');

// Dependency order: a module's top-level constants must exist before a later one reads them.
const MODULES = [
  'lib/tree.js', 'lib/storage.js', 'lib/schema.js', 'lib/refs.js', 'lib/quiz.js', 'lib/sources.js', 'lib/typing.js',
  'lib/layout.js', 'lib/prose.js', 'lib/math.js', 'lib/ask.js', 'lib/tutor.js', 'lib/prompts.js', 'lib/pack.js', 'lib/step.js', 'lib/state.js',
  'lib/savestate.js', 'lib/levels.js', 'lib/render.js', 'lib/panel.js',
  'app.js', 'explainer.js', 'hub.js', 'chat.js', 'main.js',
];

export function bundle() {
  const body = MODULES
    .map(read)
    .map(src => src.replace(/^\s*import\s[^\n]*\n/gm, '').replace(/^\s*export\s+/gm, ''))
    .join('\n');
  return `(function () {\n${body}\n})();`;
}

// A </script> anywhere in the payload would end the block early.
function embedJson(value) {
  return JSON.stringify(value).replace(/<\//g, '<\\/');
}

const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
               '.gif': 'image/gif', '.svg': 'image/svg+xml' };

// Every figure src that points at a local file becomes a data URI, so the published page is one file
// with nothing to upload beside it. A missing file fails the build rather than shipping a broken image.
export function inlineFigures(doc, baseDir) {
  const out = structuredClone(doc);
  for (const n of out.nodes ?? []) {
    for (const f of n.figures ?? []) {
      if (/^(data:|https?:)/.test(f.src ?? '')) continue;
      const file = resolve(baseDir, f.src);
      const mime = MIME[extname(file).toLowerCase()];
      if (!mime) throw new Error(`${n.id}: figure ${f.src} has an unsupported type`);
      if (!existsSync(file)) throw new Error(`${n.id}: figure ${f.src} does not exist`);
      f.src = `data:${mime};base64,${readFileSync(file).toString('base64')}`;
    }
  }
  return out;
}

// What the tutor and Ask read of a topic: everything but the drawings, whose alt text stays.
function readable(doc) {
  const out = structuredClone(doc);
  for (const n of out.nodes) {
    for (const d of [n.diagram, ...(n.diagram?.steps ?? [])]) if (d) delete d.svg;
    for (const f of n.figures ?? []) delete f.src;
  }
  return out;
}

const fill = (parts) => Object.entries(parts).reduce((html, [slot, text]) => html.replace(slot, () => text), read('template.html'));

// A page built alone is one self-contained file: script, styles and the full text of every source
// ([{label, url, text}]). A page built for a pack leaves those to the bundle, which loads one
// study.js and study.css everywhere and keeps the sources in pack.json.
export function buildHtml(doc, sources = null, { tutor = 'on', pack = false } = {}) {
  return fill({
    '/*<!--INLINE:theme.css-->*/': read('theme.css'),
    '/*<!--INLINE:study.css-->*/': pack ? '' : read('study.css'),
    '/*<!--INLINE:explainer.css-->*/': read('explainer.css'),
    '/*<!--NODES-->*/ null': embedJson(doc),
    '<!--STANDALONE-->': pack ? '' : `<script>window.SOURCES = ${embedJson(sources)}; window.TUTOR = ${embedJson(tutor)};</script>\n<script>${bundle()}</script>`,
    '<title>Explainer</title>': `<title>${escapeHtml(doc.meta?.title ?? 'Explainer')}</title>`,
    '<!--SEARCH-->': `<meta name="claude:search" content="${escapeHtml(`An interactive explainer on ${doc.meta?.title ?? 'one topic'}: ${doc.meta?.claimSummary ?? ''}`.slice(0, 400))}">`,
  });
}

const USAGE = `usage: node assets/build.mjs <nodes.json> <outDir> [--tutor on|off] [--pack <page id>]
       node assets/build.mjs --shared <outDir>     study.js and study.css, for a pack's bundle`;

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    tutor: { type: 'string', default: 'on' }, pack: { type: 'string' }, shared: { type: 'string' } } });
  if (values.shared) {
    writeFileSync(`${values.shared}/study.js`, bundle());
    writeFileSync(`${values.shared}/study.css`, read('study.css'));
    process.exit();
  }
  const [docPath, outDir] = positionals;
  if (!docPath || !outDir || !['on', 'off'].includes(values.tutor)) {
    console.error(USAGE);
    process.exit(2);
  }
  const raw = upgrade(JSON.parse(readFileSync(docPath, 'utf8')));
  const doc = inlineFigures(raw, dirname(resolve(docPath)));
  const sourcesPath = new URL('sources.json', pathToFileURL(docPath));
  const sources = existsSync(sourcesPath) ? JSON.parse(readFileSync(sourcesPath, 'utf8')) : null;
  if (!sources) console.warn('no sources.json beside the nodes: the chat will only see section text');
  mkdirSync(outDir, { recursive: true });
  const out = `${outDir}/index.html`;
  writeFileSync(out, buildHtml(doc, sources, { tutor: values.tutor, pack: Boolean(values.pack) }));

  // For a pack: this topic's part of pack.json, and the outline every page shows levels from.
  if (values.pack) {
    writeFileSync(`${outDir}/topic.json`, JSON.stringify({ outline: outline(values.pack, raw), topic: { id: values.pack, ...readable(raw) } }));
  }

  // Raster figures extracted in Phase 1 sit beside the page and are referenced relatively.
  // When the build writes back into the source directory they are already in place, and
  // cpSync refuses a copy onto itself.
  const figures = new URL('figures/', pathToFileURL(docPath));
  const dest = resolve(outDir, 'figures');
  if (existsSync(figures)) {
    if (resolve(fileURLToPath(figures)) === dest) {
      console.log('figures/ already in place');
    } else {
      cpSync(figures, dest, { recursive: true });
      console.log('copied figures/');
    }
  }
  console.log(`wrote ${out} ${values.pack ? `(page ${values.pack} of a pack)` : `(tutor: ${values.tutor})`}`);
}
