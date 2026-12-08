// Baut die App zu EINER eigenständigen HTML-Datei (dist/index.html) – läuft offline,
// auch per Doppelklick (file://), auf Tablet, PC oder Maschinen-Panel.
//   node build.mjs           -> dist/index.html
//   node build.mjs --serve   -> Entwicklungsserver mit automatischem Neubau (http://localhost:8080)
import * as esbuild from 'esbuild';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { watch } from 'node:fs';

const serve = process.argv.includes('--serve');

async function build() {
  const t0 = Date.now();
  const js = await esbuild.build({
    entryPoints: ['src/js/main.js'],
    bundle: true,
    minify: !serve,
    format: 'iife',
    target: ['es2022', 'safari15'],
    write: false,
    legalComments: 'none',
  });
  const css = await esbuild.build({ entryPoints: ['src/css/app.css'], bundle: true, minify: !serve, write: false, target: ['safari15'] });
  const html = (await readFile('src/index.html', 'utf8'))
    .replace('<!--STYLE-->', () => `<style>${css.outputFiles[0].text}</style>`)
    .replace('<!--SCRIPT-->', () => `<script>${js.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')}</script>`);
  await mkdir('dist', { recursive: true });
  await writeFile('dist/index.html', html);
  console.log(`dist/index.html  ${(html.length / 1024).toFixed(0)} KB  (${Date.now() - t0} ms)`);
}

await build();

if (serve) {
  let timer;
  watch('src', { recursive: true }, () => {
    clearTimeout(timer);
    timer = setTimeout(() => build().catch((e) => console.error(e.message)), 100);
  });
  createServer(async (req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(await readFile('dist/index.html'));
  }).listen(8080, () => console.log('http://localhost:8080'));
}
