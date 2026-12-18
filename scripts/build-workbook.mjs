// Produce just the practice paper: no API client, GPS, fonts, SW, or fetches.
import { build } from 'esbuild';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
const { outputFiles } = await build({
  stdin: {
    contents: `
import {openWorkbook,workbookButton} from './src/client/workbook.ts';
import {lang,t} from './src/client/i18n.ts';
document.documentElement.lang=lang();document.title=t('practice');
const main=document.querySelector('main');main.append(workbookButton());openWorkbook();
`,
    resolveDir: process.cwd(),
  },
  bundle: true,
  minify: true,
  write: false,
  format: 'iife',
  target: 'es2022',
  legalComments: 'inline',
});
const css = await readFile('src/client/styles.css', 'utf8');
const notices = [
  await readFile('node_modules/polygon-clipping/LICENSE.md','utf8'),
  await readFile('node_modules/robust-predicates/LICENSE','utf8'),
  (await readFile('node_modules/splaytree/Readme.md','utf8')).split('## License').at(-1),
].join('\n\n').replaceAll('-->', '-- >');
await mkdir('dist/workbook', { recursive: true });
await writeFile(
  'dist/workbook/hashirigaki-practice.html',
  `<!doctype html><!-- Bundled component licenses:
${notices}
--><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>ハシリガキ｜クレヨン練習帳</title><style>${css}body{display:grid;place-items:center}main{max-width:34rem;padding:16px}</style><main></main><script>${outputFiles[0].text.replaceAll('</script', '<' + String.fromCharCode(92) + '/script')}</script></html>`,
);
