import { randomBytes } from 'node:crypto';

import { criarApp } from './app.js';
import { abrirBanco } from './db.js';
import { SENHA_DEMO, USUARIOS_DEMO, popularDemo } from './seed.js';

const porta = Number(process.env.PORT ?? 3000);
const caminhoBanco = process.env.DB_PATH ?? 'data/os.db';
const producao = process.env.NODE_ENV === 'production';

let segredo = process.env.SEGREDO_TOKEN;
if (!segredo) {
  if (producao) {
    console.error('Defina SEGREDO_TOKEN antes de subir em produção.');
    process.exit(1);
  }
  // Em desenvolvimento, um segredo novo a cada execução (os logins expiram ao reiniciar).
  segredo = randomBytes(32).toString('hex');
}

const repo = abrirBanco(caminhoBanco);

if (!producao && repo.contarUsuarios() === 0) {
  popularDemo(repo);
  console.log('Banco vazio: dados de demonstração criados.');
  console.log(`Usuários (senha "${SENHA_DEMO}"):`);
  for (const u of USUARIOS_DEMO) console.log(`  ${u.email.padEnd(22)} ${u.papel.padEnd(13)} ${u.setor}`);
}

criarApp({ repo, segredo }).listen(porta, () => {
  console.log(`\nSistema de OS em http://localhost:${porta}`);
});
