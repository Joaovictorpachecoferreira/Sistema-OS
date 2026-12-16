// A demo do GitHub Pages roda a API no navegador. Estes testes garantem que
// ela segue as mesmas regras da API do servidor.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { criarApiDemo, repositorioDemo } from '../demo/api-demo.js';
import { RepositorioMemoria } from '../demo/repositorio-memoria.js';
import { MODULOS_NAVEGADOR, montarSite } from '../scripts/build-pages.js';

function novaDemo() {
  const repo = repositorioDemo();
  const emails = [];
  const tratar = criarApiDemo(repo, { aoNotificar: (m) => emails.push(m) });
  const tokens = {};
  const entrar = (email) => {
    const r = tratar({ metodo: 'POST', caminho: '/auth/login', corpo: { email, senha: 'demo123' } });
    assert.equal(r.status, 200);
    tokens[email] = r.corpo.token;
    return r.corpo.token;
  };
  const como = (email) => (metodo, caminho, corpo) =>
    tratar({ metodo, caminho, corpo, token: tokens[email] ?? entrar(email) });
  return { repo, tratar, emails, como };
}

describe('demo no navegador', () => {
  test('carrega os mesmos dados de demonstração do servidor', () => {
    const { como } = novaDemo();
    const bruno = como('bruno@exemplo.com');
    const r = bruno('GET', '/resumo');
    assert.equal(r.corpo.total, 6);
    assert.equal(r.corpo.porStatus.CONCLUIDA, 1);
    assert.equal(r.corpo.porStatus.RECUSADA, 1);
  });

  test('senha errada e rota sem token', () => {
    const { tratar } = novaDemo();
    const r = tratar({ metodo: 'POST', caminho: '/auth/login', corpo: { email: 'ana@exemplo.com', senha: 'x' } });
    assert.equal(r.status, 401);
    assert.equal(tratar({ metodo: 'GET', caminho: '/me' }).status, 401);
    assert.equal(tratar({ metodo: 'GET', caminho: '/me', token: 'demo-999' }).status, 401);
  });

  test('da abertura à conclusão, com histórico e e-mails simulados', () => {
    const { como, emails } = novaDemo();
    const ana = como('ana@exemplo.com');
    const criada = ana('POST', '/ordens', {
      titulo: 'Teclado com teclas falhando',
      descricao: 'Algumas teclas não respondem desde ontem.',
      categoria: 'HARDWARE',
    });
    assert.equal(criada.status, 201);
    assert.equal(criada.corpo.status, 'ABERTA');
    assert.equal(criada.corpo.setor, 'Fiscal');
    const id = criada.corpo.id;

    const passos = [
      ['bruno@exemplo.com', 'iniciar_analise', 'EM_ANALISE_TI'],
      ['bruno@exemplo.com', 'aprovar_ti', 'AGUARDANDO_GESTOR'],
      ['carla@exemplo.com', 'aprovar_gestor', 'AGUARDANDO_APROVACAO_FINAL'],
      ['diego@exemplo.com', 'aprovar_final', 'APROVADA'],
      ['bruno@exemplo.com', 'iniciar_execucao', 'EM_EXECUCAO'],
      ['bruno@exemplo.com', 'concluir', 'CONCLUIDA'],
    ];
    for (const [email, acao, esperado] of passos) {
      const r = como(email)('POST', `/ordens/${id}/acoes`, { acao, comentario: 'ok' });
      assert.equal(r.status, 200, `${acao}: ${JSON.stringify(r.corpo)}`);
      assert.equal(r.corpo.status, esperado);
    }
    const detalhe = ana('GET', `/ordens/${id}`);
    assert.equal(detalhe.corpo.historico.length, 7);
    assert.ok(emails.some((m) => m.assunto.includes('foi concluída') && m.para.includes('ana@exemplo.com')));
  });

  test('pular etapa devolve 409 e recusar sem motivo devolve 422', () => {
    const { como } = novaDemo();
    const bruno = como('bruno@exemplo.com');
    const ordens = bruno('GET', '/ordens?status=ABERTA').corpo;
    const id = ordens[0].id;
    assert.equal(bruno('POST', `/ordens/${id}/acoes`, { acao: 'concluir' }).status, 409);
    bruno('POST', `/ordens/${id}/acoes`, { acao: 'iniciar_analise' });
    assert.equal(bruno('POST', `/ordens/${id}/acoes`, { acao: 'recusar' }).status, 422);
  });

  test('valida os campos da nova OS', () => {
    const { como } = novaDemo();
    const r = como('ana@exemplo.com')('POST', '/ordens', { titulo: 'oi', descricao: 'curta', categoria: 'X' });
    assert.equal(r.status, 400);
    assert.match(r.corpo.erro, /título/);
  });

  test('visibilidade: solicitante não vê a OS de outro setor, gestor vê o próprio setor', () => {
    const { como, repo } = novaDemo();
    const daContabil = repo.estado.ordens.find((o) => o.setor === 'Contábil');
    assert.equal(como('ana@exemplo.com')('GET', `/ordens/${daContabil.id}`).status, 404);
    assert.equal(como('carla@exemplo.com')('GET', `/ordens/${daContabil.id}`).status, 404);
    const fiscal = como('carla@exemplo.com')('GET', '/ordens').corpo;
    assert.ok(fiscal.length > 0 && fiscal.every((o) => o.setor === 'Fiscal'));
  });

  test('pendências: o gestor vê só o que espera a decisão dele', () => {
    const { como } = novaDemo();
    const pend = como('carla@exemplo.com')('GET', '/ordens?escopo=pendencias').corpo;
    assert.deepEqual(
      pend.map((o) => o.status),
      ['AGUARDANDO_GESTOR'],
    );
  });

  test('o estado sobrevive a salvar e carregar (localStorage)', () => {
    const { repo, como } = novaDemo();
    como('bruno@exemplo.com')('POST', '/ordens/1/acoes', { acao: 'iniciar_analise' });
    const recarregado = RepositorioMemoria.deJSON(repo.paraJSON());
    assert.equal(recarregado.buscarOrdem(1).status, 'EM_ANALISE_TI');
    const nova = recarregado.criarOrdem({
      titulo: 'Outra',
      descricao: 'Outra descrição',
      categoria: 'REDE',
      prioridade: 'BAIXA',
      status: 'ABERTA',
      setor: 'Fiscal',
      solicitanteId: 1,
    });
    assert.equal(nova.id, 7);
  });
});

describe('site estático', () => {
  test('monta a página com a demo e só módulos que rodam no navegador', () => {
    const destino = montarSite(join(mkdtempSync(join(tmpdir(), 'site-')), '_site'));
    const html = readFileSync(join(destino, 'index.html'), 'utf8');
    assert.ok(html.indexOf('demo/demo.js') < html.indexOf('src="app.js"'));
    assert.deepEqual(readdirSync(join(destino, 'src')).sort(), [...MODULOS_NAVEGADOR].sort());
    for (const arquivo of [...MODULOS_NAVEGADOR.map((m) => join('src', m)), ...readdirSync(join(destino, 'demo')).filter((f) => f.endsWith('.js')).map((f) => join('demo', f))]) {
      const codigo = readFileSync(join(destino, arquivo), 'utf8');
      assert.doesNotMatch(codigo, /from ['"](node:|express)/, `${arquivo} importa algo que não existe no navegador`);
    }
  });
});
