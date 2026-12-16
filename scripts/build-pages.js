// Monta a versão estática para o GitHub Pages em _site/ (ou na pasta indicada).
// A interface é a mesma de public/; a API roda no navegador (demo/), com as
// mesmas regras de fluxo de src/workflow.js.
//
//   node scripts/build-pages.js [pasta]

import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');

// Módulos de src/ que rodam no navegador (sem node:sqlite, node:crypto nem express).
export const MODULOS_NAVEGADOR = ['workflow.js', 'notificacoes.js', 'dados-demo.js'];
const MARCADOR = '<script type="module" src="app.js"></script>';

export function montarSite(destino) {
  rmSync(destino, { recursive: true, force: true });
  mkdirSync(join(destino, 'src'), { recursive: true });
  cpSync(join(raiz, 'public'), destino, { recursive: true });
  for (const modulo of MODULOS_NAVEGADOR) cpSync(join(raiz, 'src', modulo), join(destino, 'src', modulo));
  cpSync(join(raiz, 'demo'), join(destino, 'demo'), { recursive: true });

  const caminhoIndex = join(destino, 'index.html');
  const html = readFileSync(caminhoIndex, 'utf8');
  if (!html.includes(MARCADOR)) throw new Error('não achei o <script> do app.js em public/index.html');
  const comDemo = html
    .replace('</head>', '  <link rel="stylesheet" href="demo/demo.css">\n</head>')
    .replace(MARCADOR, `<script type="module" src="demo/demo.js"></script>\n  ${MARCADOR}`);
  writeFileSync(caminhoIndex, comDemo);
  writeFileSync(join(destino, '.nojekyll'), '');
  return destino;
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const destino = resolve(process.argv[2] ?? join(raiz, '_site'));
  montarSite(destino);
  console.log(`Site estático montado em ${destino}`);
}
