// Recria o banco do zero com os dados de demonstração.
import { rmSync } from 'node:fs';

import { abrirBanco } from '../src/db.js';
import { SENHA_DEMO, popularDemo } from '../src/seed.js';

const caminho = process.env.DB_PATH ?? 'data/os.db';
rmSync(caminho, { force: true });
const repo = abrirBanco(caminho);
popularDemo(repo);
repo.fechar();
console.log(`Banco ${caminho} recriado. Senha dos usuários de demonstração: ${SENHA_DEMO}`);
