// Dados de demonstração. Pessoas e setores fictícios.
import { hashSenha } from './auth.js';
import { ORDENS_DEMO, SENHA_DEMO, USUARIOS_DEMO } from './dados-demo.js';
import { Status, transicionar } from './workflow.js';

export { ORDENS_DEMO, SENHA_DEMO, USUARIOS_DEMO };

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
