import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';
import request from 'supertest';

import { criarApp } from '../src/app.js';
import { hashSenha } from '../src/auth.js';
import { abrirBanco } from '../src/db.js';
import { NotificadorMemoria } from '../src/notificacoes.js';

const SENHA = 'senha-teste';
let app;
let repo;
let notificador;
const tokens = {};

function criarUsuario(nome, papel, setor) {
  return repo.criarUsuario({ nome, email: `${nome.toLowerCase()}@teste.com`, senhaHash: hashSenha(SENHA), papel, setor });
}

async function login(nome) {
  const r = await request(app).post('/api/auth/login').send({ email: `${nome.toLowerCase()}@teste.com`, senha: SENHA });
  assert.equal(r.status, 200);
  return r.body.token;
}

const como = (nome) => ({
  get: (url) => request(app).get(url).set('Authorization', `Bearer ${tokens[nome]}`),
  post: (url, corpo) => request(app).post(url).set('Authorization', `Bearer ${tokens[nome]}`).send(corpo),
});

const NOVA_OS = { titulo: 'Impressora travando', descricao: 'A impressora do fiscal trava a cada 10 páginas.', categoria: 'HARDWARE', prioridade: 'ALTA' };

async function abrirOs(nome = 'ana', dados = NOVA_OS) {
  const r = await como(nome).post('/api/ordens', dados);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
}

async function agir(nome, id, acao, comentario) {
  return como(nome).post(`/api/ordens/${id}/acoes`, { acao, comentario });
}

beforeEach(async () => {
  repo = abrirBanco(':memory:');
  notificador = new NotificadorMemoria();
  app = criarApp({ repo, segredo: 'segredo-de-teste', notificador });
  criarUsuario('Ana', 'SOLICITANTE', 'Fiscal');
  criarUsuario('Rafa', 'SOLICITANTE', 'Contábil');
  criarUsuario('Bruno', 'TI', 'TI');
  criarUsuario('Carla', 'GESTOR', 'Fiscal');
  criarUsuario('Diego', 'ADMIN_MASTER', 'Diretoria');
  for (const nome of ['ana', 'rafa', 'bruno', 'carla', 'diego']) tokens[nome] = await login(nome);
});

describe('autenticação', () => {
  test('senha errada', async () => {
    const r = await request(app).post('/api/auth/login').send({ email: 'ana@teste.com', senha: 'errada' });
    assert.equal(r.status, 401);
  });

  test('rota protegida sem token', async () => {
    assert.equal((await request(app).get('/api/ordens')).status, 401);
  });

  test('token adulterado', async () => {
    const r = await request(app).get('/api/me').set('Authorization', `Bearer ${tokens.ana}x`);
    assert.equal(r.status, 401);
  });

  test('/me devolve o usuário sem o hash da senha', async () => {
    const r = await como('ana').get('/api/me');
    assert.equal(r.body.papel, 'SOLICITANTE');
    assert.equal(r.body.senha_hash, undefined);
  });
});

describe('abertura de OS', () => {
  test('cria a OS com o setor do solicitante e avisa a TI', async () => {
    const os = await abrirOs();
    assert.equal(os.status, 'ABERTA');
    assert.equal(os.setor, 'Fiscal');
    assert.deepEqual(os.acoes.map((a) => a.acao), ['cancelar']);
    assert.deepEqual(notificador.enviados.at(-1).para, ['bruno@teste.com']);
  });

  test('valida os campos', async () => {
    const r = await como('ana').post('/api/ordens', { ...NOVA_OS, categoria: 'MAGIA' });
    assert.equal(r.status, 400);
    assert.match(r.body.erro, /categoria/);
  });
});

describe('fluxo completo', () => {
  test('da abertura à conclusão, com histórico e notificações', async () => {
    const { id } = await abrirOs();
    for (const [quem, acao, comentario] of [
      ['bruno', 'iniciar_analise'],
      ['bruno', 'aprovar_ti', 'Peça de reposição disponível'],
      ['carla', 'aprovar_gestor'],
      ['diego', 'aprovar_final'],
      ['bruno', 'iniciar_execucao'],
      ['bruno', 'concluir', 'Rolete trocado'],
    ]) {
      const r = await agir(quem, id, acao, comentario);
      assert.equal(r.status, 200, `${acao}: ${JSON.stringify(r.body)}`);
    }
    const r = await como('ana').get(`/api/ordens/${id}`);
    assert.equal(r.body.status, 'CONCLUIDA');
    assert.equal(r.body.historico.length, 7);
    assert.equal(r.body.historico.at(-1).comentario, 'Rolete trocado');
    assert.ok(notificador.enviados.some((m) => m.assunto.includes('foi concluída') && m.para[0] === 'ana@teste.com'));
  });

  test('gestor recebe o aviso quando a TI aprova', async () => {
    const { id } = await abrirOs();
    await agir('bruno', id, 'iniciar_analise');
    await agir('bruno', id, 'aprovar_ti');
    assert.deepEqual(notificador.enviados.at(-1).para, ['carla@teste.com']);
  });

  test('setor sem gestor: o admin é avisado e assume a etapa', async () => {
    const { id } = await abrirOs('rafa');
    await agir('bruno', id, 'iniciar_analise');
    await agir('bruno', id, 'aprovar_ti');
    const aviso = notificador.enviados.at(-1);
    assert.deepEqual(aviso.para, ['diego@teste.com']);
    assert.match(aviso.texto, /não tem gestor/);
    const r = await agir('diego', id, 'aprovar_gestor');
    assert.equal(r.body.status, 'AGUARDANDO_APROVACAO_FINAL');
  });

  test('pular etapa devolve 409', async () => {
    const { id } = await abrirOs();
    const r = await agir('diego', id, 'aprovar_final');
    assert.equal(r.status, 409);
  });

  test('recusar sem motivo devolve 422', async () => {
    const { id } = await abrirOs();
    const r = await agir('bruno', id, 'recusar', '');
    assert.equal(r.status, 422);
  });
});

describe('visibilidade', () => {
  test('solicitante não vê a OS de outro setor', async () => {
    const { id } = await abrirOs('rafa', { ...NOVA_OS, titulo: 'Mouse quebrado' });
    assert.equal((await como('ana').get(`/api/ordens/${id}`)).status, 404);
    assert.equal((await como('carla').get(`/api/ordens/${id}`)).status, 404);
    assert.equal((await como('bruno').get(`/api/ordens/${id}`)).status, 200);
  });

  test('gestor vê as OS do próprio setor', async () => {
    await abrirOs('ana');
    await abrirOs('rafa');
    const r = await como('carla').get('/api/ordens');
    assert.equal(r.body.length, 1);
    assert.equal(r.body[0].setor, 'Fiscal');
  });

  test('pendências mostram só o que espera decisão do usuário', async () => {
    const { id } = await abrirOs();
    assert.equal((await como('carla').get('/api/ordens?escopo=pendencias')).body.length, 0);
    await agir('bruno', id, 'iniciar_analise');
    await agir('bruno', id, 'aprovar_ti');
    const r = await como('carla').get('/api/ordens?escopo=pendencias');
    assert.deepEqual(r.body.map((o) => o.id), [id]);
    const resumo = await como('carla').get('/api/resumo');
    assert.equal(resumo.body.pendencias, 1);
  });
});
