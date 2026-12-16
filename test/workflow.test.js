import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { ErroFluxo, Status, acoesDisponiveis, podeExecutar, transicionar } from '../src/workflow.js';

const ana = { id: 1, papel: 'SOLICITANTE', setor: 'Fiscal' };
const bruno = { id: 2, papel: 'TI', setor: 'TI' };
const carla = { id: 3, papel: 'GESTOR', setor: 'Fiscal' };
const outroGestor = { id: 4, papel: 'GESTOR', setor: 'Contábil' };
const diego = { id: 5, papel: 'ADMIN_MASTER', setor: 'Diretoria' };

const os = (status, extra = {}) => ({ id: 10, status, setor: 'Fiscal', solicitante_id: ana.id, ...extra });
const comGestor = { gestoresDoSetor: [carla.id] };
const semGestor = { gestoresDoSetor: [] };

describe('caminho feliz', () => {
  test('a OS passa por todas as etapas até concluir', () => {
    const passos = [
      [bruno, 'iniciar_analise', Status.EM_ANALISE_TI],
      [bruno, 'aprovar_ti', Status.AGUARDANDO_GESTOR],
      [carla, 'aprovar_gestor', Status.AGUARDANDO_APROVACAO_FINAL],
      [diego, 'aprovar_final', Status.APROVADA],
      [bruno, 'iniciar_execucao', Status.EM_EXECUCAO],
      [bruno, 'concluir', Status.CONCLUIDA],
    ];
    let ordem = os(Status.ABERTA);
    for (const [usuario, acao, esperado] of passos) {
      const novo = transicionar(ordem, acao, usuario, 'ok', comGestor);
      assert.equal(novo, esperado, `${acao} deveria levar a ${esperado}`);
      ordem = { ...ordem, status: novo };
    }
  });
});

describe('permissões', () => {
  test('solicitante não aprova nada', () => {
    for (const status of Object.values(Status)) {
      const acoes = acoesDisponiveis(os(status), ana, comGestor).map((a) => a.acao);
      assert.ok(acoes.every((a) => a === 'cancelar'), `${status}: ${acoes}`);
    }
  });

  test('gestor de outro setor não aprova', () => {
    assert.equal(podeExecutar('aprovar_gestor', os(Status.AGUARDANDO_GESTOR), outroGestor, comGestor), false);
  });

  test('admin não pula o gestor quando o setor tem gestor', () => {
    assert.equal(podeExecutar('aprovar_gestor', os(Status.AGUARDANDO_GESTOR), diego, comGestor), false);
  });

  test('admin assume a etapa do gestor quando o setor não tem gestor', () => {
    assert.equal(podeExecutar('aprovar_gestor', os(Status.AGUARDANDO_GESTOR), diego, semGestor), true);
  });

  test('gestor não aprova a OS que ele mesmo abriu; o admin assume', () => {
    const daCarla = os(Status.AGUARDANDO_GESTOR, { solicitante_id: carla.id });
    assert.equal(podeExecutar('aprovar_gestor', daCarla, carla, comGestor), false);
    assert.equal(podeExecutar('aprovar_gestor', daCarla, diego, comGestor), true);
  });

  test('só o admin master dá a aprovação final', () => {
    const ordem = os(Status.AGUARDANDO_APROVACAO_FINAL);
    assert.equal(podeExecutar('aprovar_final', ordem, diego), true);
    assert.equal(podeExecutar('aprovar_final', ordem, carla), false);
    assert.equal(podeExecutar('aprovar_final', ordem, bruno), false);
  });

  test('cada etapa só é recusada por quem decide nela', () => {
    assert.equal(podeExecutar('recusar', os(Status.EM_ANALISE_TI), bruno), true);
    assert.equal(podeExecutar('recusar', os(Status.EM_ANALISE_TI), carla), false);
    assert.equal(podeExecutar('recusar', os(Status.AGUARDANDO_GESTOR), carla, comGestor), true);
    assert.equal(podeExecutar('recusar', os(Status.AGUARDANDO_GESTOR), bruno, comGestor), false);
    assert.equal(podeExecutar('recusar', os(Status.AGUARDANDO_APROVACAO_FINAL), diego), true);
  });

  test('só o solicitante cancela, e só antes da aprovação técnica', () => {
    assert.equal(podeExecutar('cancelar', os(Status.ABERTA), ana), true);
    assert.equal(podeExecutar('cancelar', os(Status.ABERTA), bruno), false);
    assert.equal(podeExecutar('cancelar', os(Status.AGUARDANDO_GESTOR), ana), false);
  });
});

describe('erros', () => {
  const erroCom = (status) => (e) => e instanceof ErroFluxo && e.httpStatus === status;

  test('ação desconhecida = 400', () => {
    assert.throws(() => transicionar(os(Status.ABERTA), 'teleportar', bruno), erroCom(400));
  });

  test('ação fora de hora = 409', () => {
    assert.throws(() => transicionar(os(Status.ABERTA), 'aprovar_final', diego), erroCom(409));
  });

  test('sem permissão = 403', () => {
    assert.throws(() => transicionar(os(Status.ABERTA), 'iniciar_analise', ana), erroCom(403));
  });

  test('recusar sem motivo = 422', () => {
    assert.throws(() => transicionar(os(Status.EM_ANALISE_TI), 'recusar', bruno, '   '), erroCom(422));
  });

  test('OS concluída não aceita mais ações', () => {
    for (const usuario of [ana, bruno, carla, diego]) {
      assert.deepEqual(acoesDisponiveis(os(Status.CONCLUIDA), usuario, comGestor), []);
    }
  });
});
