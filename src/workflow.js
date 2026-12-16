// Regras do fluxo de aprovação. Funções puras, sem banco e sem HTTP,
// para que as regras possam ser testadas isoladamente.

export const Status = Object.freeze({
  ABERTA: 'ABERTA',
  EM_ANALISE_TI: 'EM_ANALISE_TI',
  AGUARDANDO_GESTOR: 'AGUARDANDO_GESTOR',
  AGUARDANDO_APROVACAO_FINAL: 'AGUARDANDO_APROVACAO_FINAL',
  APROVADA: 'APROVADA',
  EM_EXECUCAO: 'EM_EXECUCAO',
  CONCLUIDA: 'CONCLUIDA',
  RECUSADA: 'RECUSADA',
  CANCELADA: 'CANCELADA',
});

export const Papel = Object.freeze({
  SOLICITANTE: 'SOLICITANTE',
  TI: 'TI',
  GESTOR: 'GESTOR',
  ADMIN_MASTER: 'ADMIN_MASTER',
});

export const STATUS_FINAIS = new Set([Status.CONCLUIDA, Status.RECUSADA, Status.CANCELADA]);

// Cada ação diz de quais status sai, para qual vai e se exige comentário.
// Quem pode executar fica em `podeExecutar`, porque depende do contexto.
export const ACOES = Object.freeze({
  iniciar_analise: {
    rotulo: 'Iniciar análise',
    de: [Status.ABERTA],
    para: Status.EM_ANALISE_TI,
  },
  aprovar_ti: {
    rotulo: 'Aprovar análise técnica',
    de: [Status.EM_ANALISE_TI],
    para: Status.AGUARDANDO_GESTOR,
  },
  aprovar_gestor: {
    rotulo: 'Aprovar como gestor',
    de: [Status.AGUARDANDO_GESTOR],
    para: Status.AGUARDANDO_APROVACAO_FINAL,
  },
  aprovar_final: {
    rotulo: 'Dar aprovação final',
    de: [Status.AGUARDANDO_APROVACAO_FINAL],
    para: Status.APROVADA,
  },
  iniciar_execucao: {
    rotulo: 'Iniciar execução',
    de: [Status.APROVADA],
    para: Status.EM_EXECUCAO,
  },
  concluir: {
    rotulo: 'Concluir',
    de: [Status.EM_EXECUCAO],
    para: Status.CONCLUIDA,
    exigeComentario: true,
  },
  recusar: {
    rotulo: 'Recusar',
    de: [Status.ABERTA, Status.EM_ANALISE_TI, Status.AGUARDANDO_GESTOR, Status.AGUARDANDO_APROVACAO_FINAL],
    para: Status.RECUSADA,
    exigeComentario: true,
  },
  cancelar: {
    rotulo: 'Cancelar',
    de: [Status.ABERTA, Status.EM_ANALISE_TI],
    para: Status.CANCELADA,
  },
});

export class ErroFluxo extends Error {
  constructor(mensagem, httpStatus) {
    super(mensagem);
    this.httpStatus = httpStatus;
  }
}

// contexto.gestoresDoSetor: ids dos gestores ativos do setor da OS.
// Se o setor não tem gestor (ou o único gestor é quem abriu a OS),
// o ADMIN_MASTER pode assumir a etapa do gestor.
function adminCobreGestor(ordem, contexto) {
  const outros = (contexto.gestoresDoSetor ?? []).filter((id) => id !== ordem.solicitante_id);
  return outros.length === 0;
}

function gestorDoSetor(ordem, usuario) {
  return usuario.papel === Papel.GESTOR && usuario.setor === ordem.setor;
}

function naoEhOSolicitante(ordem, usuario) {
  return usuario.id !== ordem.solicitante_id;
}

export function podeExecutar(nomeAcao, ordem, usuario, contexto = {}) {
  const acao = ACOES[nomeAcao];
  if (!acao || !acao.de.includes(ordem.status)) return false;
  const { papel } = usuario;

  switch (nomeAcao) {
    case 'iniciar_analise':
    case 'aprovar_ti':
    case 'iniciar_execucao':
    case 'concluir':
      return papel === Papel.TI;

    case 'aprovar_gestor':
      // Ninguém aprova a própria OS.
      if (!naoEhOSolicitante(ordem, usuario)) return false;
      if (gestorDoSetor(ordem, usuario)) return true;
      return papel === Papel.ADMIN_MASTER && adminCobreGestor(ordem, contexto);

    case 'aprovar_final':
      return papel === Papel.ADMIN_MASTER && naoEhOSolicitante(ordem, usuario);

    case 'recusar':
      // Cada etapa só pode ser recusada por quem decide nela.
      if (ordem.status === Status.ABERTA || ordem.status === Status.EM_ANALISE_TI) {
        return papel === Papel.TI;
      }
      if (ordem.status === Status.AGUARDANDO_GESTOR) {
        return podeExecutar('aprovar_gestor', ordem, usuario, contexto);
      }
      return podeExecutar('aprovar_final', ordem, usuario, contexto);

    case 'cancelar':
      return usuario.id === ordem.solicitante_id;

    default:
      return false;
  }
}

export function acoesDisponiveis(ordem, usuario, contexto = {}) {
  return Object.entries(ACOES)
    .filter(([nome]) => podeExecutar(nome, ordem, usuario, contexto))
    .map(([nome, acao]) => ({ acao: nome, rotulo: acao.rotulo, exigeComentario: Boolean(acao.exigeComentario) }));
}

// Valida a transição e devolve o novo status. Não altera nada.
export function transicionar(ordem, nomeAcao, usuario, comentario, contexto = {}) {
  const acao = ACOES[nomeAcao];
  if (!acao) throw new ErroFluxo(`ação desconhecida: ${nomeAcao}`, 400);
  if (!acao.de.includes(ordem.status)) {
    throw new ErroFluxo(`não é possível "${acao.rotulo}" uma OS com status ${ordem.status}`, 409);
  }
  if (!podeExecutar(nomeAcao, ordem, usuario, contexto)) {
    throw new ErroFluxo('você não tem permissão para esta ação nesta OS', 403);
  }
  if (acao.exigeComentario && !comentario?.trim()) {
    throw new ErroFluxo(`"${acao.rotulo}" exige um comentário`, 422);
  }
  return acao.para;
}
