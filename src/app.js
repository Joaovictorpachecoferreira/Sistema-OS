import express from 'express';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { criarToken, middlewareAutenticacao, usuarioPublico, verificarSenha } from './auth.js';
import { NotificadorConsole, notificar } from './notificacoes.js';
import { ACOES, STATUS_FINAIS, Status, acoesDisponiveis, transicionar } from './workflow.js';

export const CATEGORIAS = ['HARDWARE', 'SOFTWARE', 'ACESSO', 'REDE', 'OUTRO'];
export const PRIORIDADES = ['BAIXA', 'MEDIA', 'ALTA', 'CRITICA'];

const pastaPublica = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');

class ErroValidacao extends Error {
  httpStatus = 400;
}

function texto(valor, campo, minimo, maximo) {
  const t = typeof valor === 'string' ? valor.trim() : '';
  if (t.length < minimo || t.length > maximo) {
    throw new ErroValidacao(`${campo} precisa ter entre ${minimo} e ${maximo} caracteres`);
  }
  return t;
}

function opcao(valor, campo, opcoes) {
  if (!opcoes.includes(valor)) throw new ErroValidacao(`${campo} precisa ser um destes: ${opcoes.join(', ')}`);
  return valor;
}

export function criarApp({ repo, segredo, notificador = new NotificadorConsole() }) {
  if (!segredo) throw new Error('defina o segredo dos tokens');
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '50kb' }));
  app.use(express.static(pastaPublica));

  const contexto = (ordem) => ({ gestoresDoSetor: repo.gestoresDoSetor(ordem.setor) });

  // Devolve a OS só se o usuário pode vê-la. 404 em vez de 403 para não
  // revelar que a OS existe.
  function ordemVisivel(usuario, id) {
    const ordem = repo.buscarOrdem(Number(id));
    const visivel =
      ordem &&
      (usuario.papel === 'TI' ||
        usuario.papel === 'ADMIN_MASTER' ||
        ordem.solicitante_id === usuario.id ||
        (usuario.papel === 'GESTOR' && ordem.setor === usuario.setor));
    if (!visivel) {
      const erro = new Error('OS não encontrada');
      erro.httpStatus = 404;
      throw erro;
    }
    return ordem;
  }

  const comAcoes = (ordem, usuario) => ({ ...ordem, acoes: acoesDisponiveis(ordem, usuario, contexto(ordem)) });

  app.get('/api/saude', (req, res) => res.json({ status: 'ok' }));

  app.post('/api/auth/login', (req, res) => {
    const { email, senha } = req.body ?? {};
    const usuario = email && repo.buscarUsuarioPorEmail(email);
    if (!usuario || !usuario.ativo || !verificarSenha(senha ?? '', usuario.senha_hash)) {
      return res.status(401).json({ erro: 'e-mail ou senha incorretos' });
    }
    res.json({ token: criarToken(usuario.id, segredo), usuario: usuarioPublico(usuario) });
  });

  const api = express.Router();
  api.use(middlewareAutenticacao(repo, segredo));

  api.get('/me', (req, res) => res.json(usuarioPublico(req.usuario)));

  api.get('/ordens', (req, res) => {
    const { status, escopo } = req.query;
    if (status && !Object.values(Status).includes(status)) {
      throw new ErroValidacao('status inválido');
    }
    let ordens = repo.listarOrdensVisiveis(req.usuario, { status }).map((o) => comAcoes(o, req.usuario));
    if (escopo === 'pendencias') {
      // O que depende de uma decisão minha agora (cancelar não conta).
      ordens = ordens.filter((o) => o.acoes.some((a) => a.acao !== 'cancelar'));
    } else if (escopo === 'abertas') {
      ordens = ordens.filter((o) => !STATUS_FINAIS.has(o.status));
    }
    res.json(ordens);
  });

  api.get('/resumo', (req, res) => {
    const ordens = repo.listarOrdensVisiveis(req.usuario);
    const porStatus = Object.fromEntries(Object.values(Status).map((s) => [s, 0]));
    for (const o of ordens) porStatus[o.status] += 1;
    const pendencias = ordens.filter((o) =>
      acoesDisponiveis(o, req.usuario, contexto(o)).some((a) => a.acao !== 'cancelar'),
    ).length;
    res.json({ total: ordens.length, pendencias, porStatus });
  });

  api.post('/ordens', async (req, res) => {
    const corpo = req.body ?? {};
    const ordem = repo.criarOrdem({
      titulo: texto(corpo.titulo, 'título', 5, 120),
      descricao: texto(corpo.descricao, 'descrição', 10, 2000),
      categoria: opcao(corpo.categoria, 'categoria', CATEGORIAS),
      prioridade: opcao(corpo.prioridade ?? 'MEDIA', 'prioridade', PRIORIDADES),
      status: Status.ABERTA,
      setor: req.usuario.setor,
      solicitanteId: req.usuario.id,
    });
    await notificar(notificador, 'abrir', ordem, repo);
    res.status(201).json(comAcoes(ordem, req.usuario));
  });

  api.get('/ordens/:id', (req, res) => {
    const ordem = ordemVisivel(req.usuario, req.params.id);
    res.json({ ...comAcoes(ordem, req.usuario), historico: repo.historico(ordem.id) });
  });

  api.post('/ordens/:id/acoes', async (req, res) => {
    const ordem = ordemVisivel(req.usuario, req.params.id);
    const { acao, comentario } = req.body ?? {};
    if (typeof comentario === 'string' && comentario.length > 2000) {
      throw new ErroValidacao('comentário muito longo');
    }
    const novoStatus = transicionar(ordem, acao, req.usuario, comentario, contexto(ordem));
    const atualizada = repo.registrarTransicao({
      ordemId: ordem.id,
      acao,
      statusDe: ordem.status,
      statusPara: novoStatus,
      usuarioId: req.usuario.id,
      comentario: typeof comentario === 'string' ? comentario.trim() : null,
    });
    await notificar(notificador, acao, atualizada, repo);
    res.json({ ...comAcoes(atualizada, req.usuario), historico: repo.historico(atualizada.id) });
  });

  api.get('/acoes', (req, res) => res.json(ACOES));

  app.use('/api', api);

  app.use('/api', (req, res) => res.status(404).json({ erro: 'rota não encontrada' }));

  // eslint-disable-next-line no-unused-vars
  app.use((erro, req, res, next) => {
    if (erro.type === 'entity.parse.failed') {
      return res.status(400).json({ erro: 'JSON inválido' });
    }
    const status = erro.httpStatus ?? 500;
    if (status === 500) console.error(erro);
    res.status(status).json({ erro: status === 500 ? 'erro interno' : erro.message });
  });

  return app;
}
