// A mesma API do src/app.js, só que rodando dentro do navegador.
// Recebe método, caminho, corpo e token e devolve { status, corpo }, com as
// mesmas regras de fluxo (src/workflow.js), visibilidade e validações.
// Não há servidor nem senha de verdade: é só para demonstração.

import { ORDENS_DEMO, SENHA_DEMO, USUARIOS_DEMO } from '../src/dados-demo.js';
import { mensagensDoEvento } from '../src/notificacoes.js';
import { ACOES, STATUS_FINAIS, Status, acoesDisponiveis, transicionar } from '../src/workflow.js';
import { RepositorioMemoria } from './repositorio-memoria.js';

export const CATEGORIAS = ['HARDWARE', 'SOFTWARE', 'ACESSO', 'REDE', 'OUTRO'];
export const PRIORIDADES = ['BAIXA', 'MEDIA', 'ALTA', 'CRITICA'];

class ErroHttp extends Error {
  constructor(mensagem, httpStatus) {
    super(mensagem);
    this.httpStatus = httpStatus;
  }
}

function texto(valor, campo, minimo, maximo) {
  const t = typeof valor === 'string' ? valor.trim() : '';
  if (t.length < minimo || t.length > maximo) {
    throw new ErroHttp(`${campo} precisa ter entre ${minimo} e ${maximo} caracteres`, 400);
  }
  return t;
}

function opcao(valor, campo, opcoes) {
  if (!opcoes.includes(valor)) throw new ErroHttp(`${campo} precisa ser um destes: ${opcoes.join(', ')}`, 400);
  return valor;
}

const usuarioPublico = (u) => ({ id: u.id, nome: u.nome, email: u.email, papel: u.papel, setor: u.setor });

// Cria um repositório com os mesmos dados de demonstração do servidor.
export function repositorioDemo() {
  const repo = new RepositorioMemoria();
  const usuarios = Object.fromEntries(USUARIOS_DEMO.map((u) => [u.email, repo.criarUsuario({ ...u, senha: SENHA_DEMO })]));
  for (const { autor, dados, passos } of ORDENS_DEMO) {
    const solicitante = usuarios[autor];
    let ordem = repo.criarOrdem({ ...dados, status: Status.ABERTA, setor: solicitante.setor, solicitanteId: solicitante.id });
    for (const [email, acao, comentario] of passos) {
      const usuario = usuarios[email];
      const para = transicionar(ordem, acao, usuario, comentario, { gestoresDoSetor: repo.gestoresDoSetor(ordem.setor) });
      ordem = repo.registrarTransicao({ ordemId: ordem.id, acao, statusDe: ordem.status, statusPara: para, usuarioId: usuario.id, comentario });
    }
  }
  return repo;
}

// aoNotificar recebe cada e-mail que o sistema mandaria ({ para, assunto, texto }).
export function criarApiDemo(repo, { aoNotificar = () => {} } = {}) {
  const contexto = (ordem) => ({ gestoresDoSetor: repo.gestoresDoSetor(ordem.setor) });
  const comAcoes = (ordem, usuario) => ({ ...ordem, acoes: acoesDisponiveis(ordem, usuario, contexto(ordem)) });
  const notificar = (evento, ordem) =>
    mensagensDoEvento(evento, ordem, repo)
      .filter((m) => m.para.length > 0)
      .forEach((m) => aoNotificar(m));

  function ordemVisivel(usuario, id) {
    const ordem = repo.buscarOrdem(Number(id));
    const visivel =
      ordem &&
      (usuario.papel === 'TI' ||
        usuario.papel === 'ADMIN_MASTER' ||
        ordem.solicitante_id === usuario.id ||
        (usuario.papel === 'GESTOR' && ordem.setor === usuario.setor));
    if (!visivel) throw new ErroHttp('OS não encontrada', 404);
    return ordem;
  }

  // Na demo o token é só "demo-<id do usuário>".
  function autenticar(token) {
    const id = Number(/^demo-(\d+)$/.exec(token ?? '')?.[1]);
    const usuario = id && repo.buscarUsuario(id);
    if (!usuario || !usuario.ativo) throw new ErroHttp('não autenticado', 401);
    return usuario;
  }

  const rotas = [
    ['GET', /^\/saude$/, () => ({ status: 'ok' }), false],
    [
      'POST',
      /^\/auth\/login$/,
      ({ corpo }) => {
        const { email, senha } = corpo ?? {};
        const usuario = email && repo.buscarUsuarioPorEmail(email);
        if (!usuario || !usuario.ativo || senha !== usuario.senha) throw new ErroHttp('e-mail ou senha incorretos', 401);
        return { token: `demo-${usuario.id}`, usuario: usuarioPublico(usuario) };
      },
      false,
    ],
    ['GET', /^\/me$/, ({ usuario }) => usuarioPublico(usuario)],
    [
      'GET',
      /^\/ordens$/,
      ({ usuario, query }) => {
        const status = query.get('status') || undefined;
        const escopo = query.get('escopo');
        if (status && !Object.values(Status).includes(status)) throw new ErroHttp('status inválido', 400);
        let ordens = repo.listarOrdensVisiveis(usuario, { status }).map((o) => comAcoes(o, usuario));
        if (escopo === 'pendencias') ordens = ordens.filter((o) => o.acoes.some((a) => a.acao !== 'cancelar'));
        else if (escopo === 'abertas') ordens = ordens.filter((o) => !STATUS_FINAIS.has(o.status));
        return ordens;
      },
    ],
    [
      'GET',
      /^\/resumo$/,
      ({ usuario }) => {
        const ordens = repo.listarOrdensVisiveis(usuario);
        const porStatus = Object.fromEntries(Object.values(Status).map((s) => [s, 0]));
        for (const o of ordens) porStatus[o.status] += 1;
        const pendencias = ordens.filter((o) =>
          acoesDisponiveis(o, usuario, contexto(o)).some((a) => a.acao !== 'cancelar'),
        ).length;
        return { total: ordens.length, pendencias, porStatus };
      },
    ],
    [
      'POST',
      /^\/ordens$/,
      ({ usuario, corpo = {} }) => {
        const ordem = repo.criarOrdem({
          titulo: texto(corpo.titulo, 'título', 5, 120),
          descricao: texto(corpo.descricao, 'descrição', 10, 2000),
          categoria: opcao(corpo.categoria, 'categoria', CATEGORIAS),
          prioridade: opcao(corpo.prioridade ?? 'MEDIA', 'prioridade', PRIORIDADES),
          status: Status.ABERTA,
          setor: usuario.setor,
          solicitanteId: usuario.id,
        });
        notificar('abrir', ordem);
        return [201, comAcoes(ordem, usuario)];
      },
    ],
    [
      'GET',
      /^\/ordens\/(\d+)$/,
      ({ usuario, params }) => {
        const ordem = ordemVisivel(usuario, params[0]);
        return { ...comAcoes(ordem, usuario), historico: repo.historico(ordem.id) };
      },
    ],
    [
      'POST',
      /^\/ordens\/(\d+)\/acoes$/,
      ({ usuario, params, corpo = {} }) => {
        const ordem = ordemVisivel(usuario, params[0]);
        const { acao, comentario } = corpo;
        if (typeof comentario === 'string' && comentario.length > 2000) throw new ErroHttp('comentário muito longo', 400);
        const novoStatus = transicionar(ordem, acao, usuario, comentario, contexto(ordem));
        const atualizada = repo.registrarTransicao({
          ordemId: ordem.id,
          acao,
          statusDe: ordem.status,
          statusPara: novoStatus,
          usuarioId: usuario.id,
          comentario: typeof comentario === 'string' ? comentario.trim() : null,
        });
        notificar(acao, atualizada);
        return { ...comAcoes(atualizada, usuario), historico: repo.historico(atualizada.id) };
      },
    ],
    ['GET', /^\/acoes$/, () => ACOES],
  ];

  // caminho é o que vem depois de /api, com query string, ex.: "/ordens?escopo=abertas".
  return function tratar({ metodo = 'GET', caminho, corpo, token }) {
    const url = new URL(caminho, 'http://demo');
    try {
      for (const [m, padrao, acao, exigeLogin = true] of rotas) {
        const achou = padrao.exec(url.pathname);
        if (!achou || m !== metodo.toUpperCase()) continue;
        const usuario = exigeLogin ? autenticar(token) : null;
        const resultado = acao({ usuario, corpo, query: url.searchParams, params: achou.slice(1) });
        const [status, dados] = Array.isArray(resultado) && typeof resultado[0] === 'number' ? resultado : [200, resultado];
        return { status, corpo: dados };
      }
      return { status: 404, corpo: { erro: 'rota não encontrada' } };
    } catch (erro) {
      const status = erro.httpStatus ?? 500;
      return { status, corpo: { erro: status === 500 ? 'erro interno' : erro.message } };
    }
  };
}
