// Dados de demonstração. Pessoas e setores fictícios.
import { hashSenha } from './auth.js';
import { Status, transicionar } from './workflow.js';

export const SENHA_DEMO = 'demo123';

export const USUARIOS_DEMO = [
  { nome: 'Ana Souza', email: 'ana@exemplo.com', papel: 'SOLICITANTE', setor: 'Fiscal' },
  { nome: 'Rafael Lima', email: 'rafael@exemplo.com', papel: 'SOLICITANTE', setor: 'Contábil' },
  { nome: 'Bruno Costa', email: 'bruno@exemplo.com', papel: 'TI', setor: 'TI' },
  { nome: 'Carla Mendes', email: 'carla@exemplo.com', papel: 'GESTOR', setor: 'Fiscal' },
  { nome: 'Diego Rocha', email: 'diego@exemplo.com', papel: 'ADMIN_MASTER', setor: 'Diretoria' },
];

// Cada OS de exemplo é aberta e levada até um ponto do fluxo, passando
// pelas mesmas regras que a API usa.
const ORDENS_DEMO = [
  {
    autor: 'ana@exemplo.com',
    dados: { titulo: 'Notebook não liga após atualização', descricao: 'Depois da atualização de ontem o notebook fica na tela preta ao ligar.', categoria: 'HARDWARE', prioridade: 'ALTA' },
    passos: [],
  },
  {
    autor: 'ana@exemplo.com',
    dados: { titulo: 'Acesso à pasta de obrigações acessórias', descricao: 'Preciso de leitura e escrita na pasta compartilhada de obrigações acessórias.', categoria: 'ACESSO', prioridade: 'MEDIA' },
    passos: [['bruno@exemplo.com', 'iniciar_analise'], ['bruno@exemplo.com', 'aprovar_ti', 'Acesso compatível com a função.']],
  },
  {
    autor: 'rafael@exemplo.com',
    dados: { titulo: 'Licença do software de planilhas', descricao: 'Minha licença expirou e preciso das planilhas para o fechamento do mês.', categoria: 'SOFTWARE', prioridade: 'CRITICA' },
    passos: [['bruno@exemplo.com', 'iniciar_analise'], ['bruno@exemplo.com', 'aprovar_ti', 'Há licença sobrando no contrato.']],
  },
  {
    autor: 'ana@exemplo.com',
    dados: { titulo: 'Segundo monitor para conferência de notas', descricao: 'Um segundo monitor ajudaria a conferir notas e lançamentos lado a lado.', categoria: 'HARDWARE', prioridade: 'BAIXA' },
    passos: [
      ['bruno@exemplo.com', 'iniciar_analise'],
      ['bruno@exemplo.com', 'aprovar_ti', 'Temos monitores em estoque.'],
      ['carla@exemplo.com', 'aprovar_gestor', 'Aprovado, ganho de produtividade claro.'],
    ],
  },
  {
    autor: 'rafael@exemplo.com',
    dados: { titulo: 'Wi-Fi caindo na sala de reuniões', descricao: 'A conexão cai várias vezes durante as reuniões com clientes.', categoria: 'REDE', prioridade: 'ALTA' },
    passos: [
      ['bruno@exemplo.com', 'iniciar_analise'],
      ['bruno@exemplo.com', 'aprovar_ti', 'Roteador com defeito, precisa trocar.'],
      ['diego@exemplo.com', 'aprovar_gestor', 'Assumindo a etapa do gestor: setor sem gestor.'],
      ['diego@exemplo.com', 'aprovar_final', 'Pode comprar.'],
      ['bruno@exemplo.com', 'iniciar_execucao'],
      ['bruno@exemplo.com', 'concluir', 'Roteador trocado e sinal testado na sala.'],
    ],
  },
  {
    autor: 'ana@exemplo.com',
    dados: { titulo: 'Instalar jogo no computador do escritório', descricao: 'Queria instalar um jogo para o horário de almoço.', categoria: 'SOFTWARE', prioridade: 'BAIXA' },
    passos: [['bruno@exemplo.com', 'recusar', 'Fora da política de uso dos equipamentos.']],
  },
];

export function popularDemo(repo) {
  const usuarios = Object.fromEntries(
    USUARIOS_DEMO.map((u) => [u.email, repo.criarUsuario({ ...u, senhaHash: hashSenha(SENHA_DEMO) })]),
  );

  for (const { autor, dados, passos } of ORDENS_DEMO) {
    const solicitante = usuarios[autor];
    let ordem = repo.criarOrdem({ ...dados, status: Status.ABERTA, setor: solicitante.setor, solicitanteId: solicitante.id });
    for (const [email, acao, comentario] of passos) {
      const usuario = usuarios[email];
      const para = transicionar(ordem, acao, usuario, comentario, { gestoresDoSetor: repo.gestoresDoSetor(ordem.setor) });
      ordem = repo.registrarTransicao({ ordemId: ordem.id, acao, statusDe: ordem.status, statusPara: para, usuarioId: usuario.id, comentario });
    }
  }
  return usuarios;
}
