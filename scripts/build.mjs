// Builds single-file versions of the page from index.html + src/, and of the stand-alone pieces in petri/, life/ and evo/.
//   dist/two-phases-3d.html  standalone document, opens from disk (three.js still loads from jsDelivr)
//   dist/artifact.html       the same page without <!doctype>/<html>/<head>/<body>, for publishing as a claude.ai Artifact
// Usage: node scripts/build.mjs
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const rd = p => readFileSync(join(root, p), 'utf8');

let html = rd('index.html');
const css = rd('src/style.css');
const sim = rd('src/sim.js').replace('export function createSim(', 'function createSim(');
const main = rd('src/main.js').replace(/^import \{createSim\} from '\.\/sim\.js';\n/m, '');
if (main.includes("from './sim.js'")) throw new Error('main.js: sim import not stripped');

const swap = (from, to) => {
  if (!html.includes(from)) throw new Error('build: marker not found: ' + from);
  html = html.replace(from, () => to);
};
swap('<link rel="stylesheet" href="src/style.css">', `<style>\n${css}</style>`);
swap('<script type="module" src="src/main.js"></script>', `<script type="module">\n${sim}\n${main}</script>`);

mkdirSync(join(root, 'dist'), {recursive: true});
writeFileSync(join(root, 'dist/two-phases-3d.html'), html);

// Artifact fragment: the publisher adds its own document skeleton, charset and viewport meta.
const frag = html
  .replace(/^<!doctype html>\s*/i, '')
  .replace(/<html[^>]*>\s*/i, '').replace(/<\/html>\s*$/i, '')
  .replace(/<head>\s*/i, '').replace(/<\/head>\s*/i, '')
  .replace(/<body>\s*/i, '').replace(/<\/body>\s*/i, '')
  .replace(/<meta charset="utf-8">\s*/i, '')
  .replace(/<meta name="viewport"[^>]*>\s*/i, '');
writeFileSync(join(root, 'dist/artifact.html'), frag);
console.log('built dist/two-phases-3d.html (%d bytes), dist/artifact.html (%d bytes)', html.length, frag.length);

// The stand-alone pieces, each with the same two outputs: dist/<name>.html and dist/<name>-artifact.html. They have no imports to strip.
// The published Evo starts in the ring world (evo/PLAN.md), the one that plays along with music; its frame has no address to say so.
const RING = {n: 256, address: '#sp=R5,B25..42,S24..46,W-1;R3,B8..14,S6..14,W-1&mu32=279429&r=1..6&w=-1..-1&kin=3&L=160&D=0&P=225&bw=47&sw=0&K=32&shape=1&prof=2&start=patches,0.5&seed=2304955781'};
for (const name of ['petri', 'life', 'evo']) {
  html = rd(`${name}/index.html`);
  swap(`<link rel="stylesheet" href="${name}.css">`, `<style>\n${rd(`${name}/${name}.css`)}</style>`);
  // every module of the piece's own folder goes in as an inline module, in the same order
  for (const [tag, file] of html.matchAll(/<script type="module" src="([\w-]+\.js)"><\/script>/g)) swap(tag, `<script type="module">\n${rd(`${name}/${file}`)}</script>`);
  if (/<script[^>]* src="[\w-]+\.js"/.test(html)) throw new Error(`${name}: a script was not inlined`);
  writeFileSync(join(root, `dist/${name}.html`), html);
  if (name === 'evo') {                                   // the same page with that first world, also as a file to open from disk
    html = html.replace('<script type="module">', () => `<script>window.EVO_START = ${JSON.stringify(RING)};</script>\n<script type="module">`);
    writeFileSync(join(root, 'dist/evo-music.html'), html);
  }
  const part = html
    .replace(/^<!doctype html>\s*/i, '')
    .replace(/<html[^>]*>\s*/i, '').replace(/<\/html>\s*$/i, '')
    .replace(/<head>\s*/i, '').replace(/<\/head>\s*/i, '')
    .replace(/<body>\s*/i, '').replace(/<\/body>\s*/i, '')
    .replace(/<meta charset="utf-8">\s*/i, '')
    .replace(/<meta name="viewport"[^>]*>\s*/i, '');
  writeFileSync(join(root, `dist/${name}-artifact.html`), part);
  console.log('built dist/%s.html (%d bytes), dist/%s-artifact.html (%d bytes)', name, html.length, name, part.length);
}
