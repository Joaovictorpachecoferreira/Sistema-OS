// Senhas com scrypt e tokens assinados com HMAC, só com node:crypto.
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const TAMANHO_CHAVE = 64;

export function hashSenha(senha) {
  const sal = randomBytes(16).toString('hex');
  const hash = scryptSync(senha, sal, TAMANHO_CHAVE).toString('hex');
  return `${sal}:${hash}`;
}

export function verificarSenha(senha, armazenado) {
  const [sal, hash] = String(armazenado).split(':');
  if (!sal || !hash) return false;
  const esperado = Buffer.from(hash, 'hex');
  const calculado = scryptSync(String(senha), sal, TAMANHO_CHAVE);
  return esperado.length === calculado.length && timingSafeEqual(esperado, calculado);
}

const b64 = (dados) => Buffer.from(dados).toString('base64url');

function assinar(conteudo, segredo) {
  return createHmac('sha256', segredo).update(conteudo).digest('base64url');
}

export function criarToken(usuarioId, segredo, validadeSegundos = 8 * 60 * 60) {
  const conteudo = b64(JSON.stringify({ sub: usuarioId, exp: Math.floor(Date.now() / 1000) + validadeSegundos }));
  return `${conteudo}.${assinar(conteudo, segredo)}`;
}

export function lerToken(token, segredo) {
  const [conteudo, assinatura] = String(token).split('.');
  if (!conteudo || !assinatura) return null;
  const esperada = Buffer.from(assinar(conteudo, segredo));
  const recebida = Buffer.from(assinatura);
  if (esperada.length !== recebida.length || !timingSafeEqual(esperada, recebida)) return null;
  try {
    const dados = JSON.parse(Buffer.from(conteudo, 'base64url').toString());
    if (typeof dados.exp !== 'number' || dados.exp < Date.now() / 1000) return null;
    return dados;
  } catch {
    return null;
  }
}

export function middlewareAutenticacao(repo, segredo) {
  return (req, res, next) => {
    const [tipo, token] = (req.get('Authorization') ?? '').split(' ');
    const dados = tipo === 'Bearer' ? lerToken(token, segredo) : null;
    const usuario = dados && repo.buscarUsuario(dados.sub);
    if (!usuario || !usuario.ativo) {
      return res.status(401).json({ erro: 'faça login para continuar' });
    }
    req.usuario = usuario;
    next();
  };
}

export function usuarioPublico(u) {
  return { id: u.id, nome: u.nome, email: u.email, papel: u.papel, setor: u.setor };
}
