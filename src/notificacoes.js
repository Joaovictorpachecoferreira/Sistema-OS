// Notificações por e-mail a cada mudança de status.
//
// O sistema depende só da interface { enviar({ para, assunto, texto }) }.
// Aqui ficam um notificador que escreve no console (desenvolvimento) e um
// em memória (testes). Em produção, basta um adaptador SMTP ou Exchange
// com o mesmo método.

export class NotificadorConsole {
  async enviar({ para, assunto, texto }) {
    console.log(`\n📧 Para: ${para.join(', ')}\n   Assunto: ${assunto}\n   ${texto}`);
  }
}

export class NotificadorMemoria {
  constructor() {
    this.enviados = [];
  }

  async enviar(mensagem) {
    this.enviados.push(mensagem);
  }
}

const emails = (usuarios) => usuarios.map((u) => u.email);

// Decide quem precisa saber de cada evento.
export function mensagensDoEvento(evento, ordem, repo) {
  const ref = `OS #${ordem.id} "${ordem.titulo}"`;
  const solicitante = [ordem.solicitante_email];
  const ti = emails(repo.usuariosPorPapel('TI'));
  const admins = emails(repo.usuariosPorPapel('ADMIN_MASTER'));

  switch (evento) {
    case 'abrir':
      return [{ para: ti, assunto: `Nova ${ref}`, texto: `Aberta por ${ordem.solicitante_nome} (${ordem.setor}), prioridade ${ordem.prioridade}.` }];

    case 'aprovar_ti': {
      const gestores = repo
        .gestoresDoSetor(ordem.setor)
        .filter((id) => id !== ordem.solicitante_id)
        .map((id) => repo.buscarUsuario(id).email);
      if (gestores.length) {
        return [{ para: gestores, assunto: `${ref} aguarda sua aprovação`, texto: 'A TI aprovou a análise técnica.' }];
      }
      // Setor sem gestor: avisa o aprovador final para assumir e cadastrar um gestor.
      return [{
        para: admins,
        assunto: `${ref} sem gestor para aprovar`,
        texto: `O setor ${ordem.setor} não tem gestor cadastrado. A etapa do gestor ficou com você; vale cadastrar um gestor para esse setor.`,
      }];
    }

    case 'aprovar_gestor':
      return [{ para: admins, assunto: `${ref} aguarda aprovação final`, texto: 'O gestor aprovou.' }];

    case 'aprovar_final':
      return [
        { para: solicitante, assunto: `${ref} foi aprovada`, texto: 'Sua OS foi aprovada e vai para execução.' },
        { para: ti, assunto: `${ref} liberada para execução`, texto: 'Aprovação final concedida.' },
      ];

    case 'iniciar_analise':
      return [{ para: solicitante, assunto: `${ref} em análise`, texto: 'A TI começou a analisar sua OS.' }];

    case 'iniciar_execucao':
      return [{ para: solicitante, assunto: `${ref} em execução`, texto: 'A TI começou a executar sua OS.' }];

    case 'concluir':
      return [{ para: solicitante, assunto: `${ref} foi concluída`, texto: 'Confira o comentário da TI no histórico.' }];

    case 'recusar':
      return [{ para: solicitante, assunto: `${ref} foi recusada`, texto: 'Veja o motivo no histórico da OS.' }];

    case 'cancelar':
      return [{ para: ti, assunto: `${ref} foi cancelada`, texto: 'O solicitante cancelou a OS.' }];

    default:
      return [];
  }
}

// Falha no e-mail não pode desfazer a aprovação, então só registra o erro.
export async function notificar(notificador, evento, ordem, repo) {
  const mensagens = mensagensDoEvento(evento, ordem, repo).filter((m) => m.para.length > 0);
  for (const mensagem of mensagens) {
    try {
      await notificador.enviar(mensagem);
    } catch (erro) {
      console.error(`falha ao notificar ${mensagem.para.join(', ')}: ${erro.message}`);
    }
  }
}
