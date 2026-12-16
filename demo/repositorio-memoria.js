// Repositório em memória com a mesma interface do src/db.js.
// Usado pela demo que roda no navegador (GitHub Pages), onde não há servidor
// nem SQLite. O estado inteiro cabe num objeto JSON, guardado no localStorage.

const PESO_PRIORIDADE = { CRITICA: 0, ALTA: 1, MEDIA: 2, BAIXA: 3 };

let ultimoMomento = 0;
// Garante horários crescentes mesmo com várias operações no mesmo milissegundo.
function agora() {
  ultimoMomento = Math.max(Date.now(), ultimoMomento + 1);
  return new Date(ultimoMomento).toISOString();
}

const copia = (obj) => (obj ? { ...obj } : undefined);

export class RepositorioMemoria {
  constructor(estado) {
    this.estado = estado ?? { usuarios: [], ordens: [], historico: [], proximoId: { usuarios: 1, ordens: 1, historico: 1 } };
  }

  static deJSON(texto) {
    return new RepositorioMemoria(JSON.parse(texto));
  }

  paraJSON() {
    return JSON.stringify(this.estado);
  }

  #novoId(tabela) {
    return this.estado.proximoId[tabela]++;
  }

  // --- usuários ---

  criarUsuario({ nome, email, senha, papel, setor }) {
    const usuario = { id: this.#novoId('usuarios'), nome, email: email.toLowerCase(), senha, papel, setor, ativo: 1 };
    this.estado.usuarios.push(usuario);
    return copia(usuario);
  }

  buscarUsuario(id) {
    return copia(this.estado.usuarios.find((u) => u.id === id));
  }

  buscarUsuarioPorEmail(email) {
    const alvo = String(email).toLowerCase();
    return copia(this.estado.usuarios.find((u) => u.email === alvo));
  }

  contarUsuarios() {
    return this.estado.usuarios.length;
  }

  usuariosPorPapel(papel) {
    return this.estado.usuarios.filter((u) => u.papel === papel && u.ativo).map(copia);
  }

  gestoresDoSetor(setor) {
    return this.estado.usuarios.filter((u) => u.papel === 'GESTOR' && u.setor === setor && u.ativo).map((u) => u.id);
  }

  // --- ordens ---

  #comSolicitante(ordem) {
    const u = this.estado.usuarios.find((x) => x.id === ordem.solicitante_id);
    return { ...ordem, solicitante_nome: u.nome, solicitante_email: u.email };
  }

  criarOrdem({ titulo, descricao, categoria, prioridade, status, setor, solicitanteId }) {
    const momento = agora();
    const ordem = {
      id: this.#novoId('ordens'),
      titulo,
      descricao,
      categoria,
      prioridade,
      status,
      setor,
      solicitante_id: solicitanteId,
      criada_em: momento,
      atualizada_em: momento,
    };
    this.estado.ordens.push(ordem);
    this.#registrarHistorico(ordem.id, 'abrir', null, status, solicitanteId, null, momento);
    return this.buscarOrdem(ordem.id);
  }

  buscarOrdem(id) {
    const ordem = this.estado.ordens.find((o) => o.id === id);
    return ordem ? this.#comSolicitante(ordem) : undefined;
  }

  listarOrdensVisiveis(usuario, { status } = {}) {
    return this.estado.ordens
      .filter((o) => {
        if (usuario.papel === 'SOLICITANTE' && o.solicitante_id !== usuario.id) return false;
        if (usuario.papel === 'GESTOR' && o.setor !== usuario.setor && o.solicitante_id !== usuario.id) return false;
        return !status || o.status === status;
      })
      .sort(
        (a, b) =>
          PESO_PRIORIDADE[a.prioridade] - PESO_PRIORIDADE[b.prioridade] || b.atualizada_em.localeCompare(a.atualizada_em),
      )
      .map((o) => {
        const { solicitante_email, ...resto } = this.#comSolicitante(o); // eslint-disable-line no-unused-vars
        return resto;
      });
  }

  registrarTransicao({ ordemId, acao, statusDe, statusPara, usuarioId, comentario }) {
    const ordem = this.estado.ordens.find((o) => o.id === ordemId);
    if (!ordem || ordem.status !== statusDe) {
      const conflito = new Error('a OS foi alterada por outra pessoa; recarregue e tente de novo');
      conflito.httpStatus = 409;
      throw conflito;
    }
    const momento = agora();
    ordem.status = statusPara;
    ordem.atualizada_em = momento;
    this.#registrarHistorico(ordemId, acao, statusDe, statusPara, usuarioId, comentario || null, momento);
    return this.buscarOrdem(ordemId);
  }

  #registrarHistorico(ordemId, acao, statusDe, statusPara, usuarioId, comentario, momento) {
    this.estado.historico.push({
      id: this.#novoId('historico'),
      ordem_id: ordemId,
      acao,
      status_de: statusDe,
      status_para: statusPara,
      usuario_id: usuarioId,
      comentario,
      criado_em: momento,
    });
  }

  historico(ordemId) {
    return this.estado.historico
      .filter((h) => h.ordem_id === ordemId)
      .map((h) => {
        const u = this.estado.usuarios.find((x) => x.id === h.usuario_id);
        return {
          acao: h.acao,
          status_de: h.status_de,
          status_para: h.status_para,
          comentario: h.comentario,
          criado_em: h.criado_em,
          usuario_nome: u.nome,
          usuario_papel: u.papel,
        };
      });
  }
}
