// Acesso a dados com o SQLite embutido no Node (node:sqlite).
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const MIGRACAO = `
CREATE TABLE IF NOT EXISTS usuarios (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  nome        TEXT NOT NULL,
  email       TEXT NOT NULL UNIQUE,
  senha_hash  TEXT NOT NULL,
  papel       TEXT NOT NULL CHECK (papel IN ('SOLICITANTE','TI','GESTOR','ADMIN_MASTER')),
  setor       TEXT NOT NULL,
  ativo       INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS ordens (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  titulo          TEXT NOT NULL,
  descricao       TEXT NOT NULL,
  categoria       TEXT NOT NULL,
  prioridade      TEXT NOT NULL,
  status          TEXT NOT NULL,
  setor           TEXT NOT NULL,
  solicitante_id  INTEGER NOT NULL REFERENCES usuarios(id),
  criada_em       TEXT NOT NULL,
  atualizada_em   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS historico (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  ordem_id     INTEGER NOT NULL REFERENCES ordens(id),
  acao         TEXT NOT NULL,
  status_de    TEXT,
  status_para  TEXT NOT NULL,
  usuario_id   INTEGER NOT NULL REFERENCES usuarios(id),
  comentario   TEXT,
  criado_em    TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ordens_status ON ordens(status);
CREATE INDEX IF NOT EXISTS idx_historico_ordem ON historico(ordem_id);
`;

const agora = () => new Date().toISOString();

export function abrirBanco(caminho = ':memory:') {
  if (caminho !== ':memory:') mkdirSync(dirname(caminho), { recursive: true });
  const db = new DatabaseSync(caminho);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(MIGRACAO);
  return new Repositorio(db);
}

export class Repositorio {
  constructor(db) {
    this.db = db;
  }

  fechar() {
    this.db.close();
  }

  // --- usuários ---

  criarUsuario({ nome, email, senhaHash, papel, setor }) {
    const r = this.db
      .prepare('INSERT INTO usuarios (nome, email, senha_hash, papel, setor) VALUES (?, ?, ?, ?, ?)')
      .run(nome, email.toLowerCase(), senhaHash, papel, setor);
    return this.buscarUsuario(Number(r.lastInsertRowid));
  }

  buscarUsuario(id) {
    return this.db.prepare('SELECT * FROM usuarios WHERE id = ?').get(id);
  }

  buscarUsuarioPorEmail(email) {
    return this.db.prepare('SELECT * FROM usuarios WHERE email = ?').get(String(email).toLowerCase());
  }

  contarUsuarios() {
    return this.db.prepare('SELECT COUNT(*) AS total FROM usuarios').get().total;
  }

  usuariosPorPapel(papel) {
    return this.db.prepare('SELECT * FROM usuarios WHERE papel = ? AND ativo = 1').all(papel);
  }

  gestoresDoSetor(setor) {
    return this.db
      .prepare("SELECT id FROM usuarios WHERE papel = 'GESTOR' AND setor = ? AND ativo = 1")
      .all(setor)
      .map((u) => u.id);
  }

  // --- ordens ---

  criarOrdem({ titulo, descricao, categoria, prioridade, status, setor, solicitanteId }) {
    const momento = agora();
    this.db.exec('BEGIN');
    try {
      const r = this.db
        .prepare(
          `INSERT INTO ordens (titulo, descricao, categoria, prioridade, status, setor, solicitante_id, criada_em, atualizada_em)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(titulo, descricao, categoria, prioridade, status, setor, solicitanteId, momento, momento);
      const id = Number(r.lastInsertRowid);
      this.db
        .prepare(
          `INSERT INTO historico (ordem_id, acao, status_de, status_para, usuario_id, comentario, criado_em)
           VALUES (?, 'abrir', NULL, ?, ?, NULL, ?)`,
        )
        .run(id, status, solicitanteId, momento);
      this.db.exec('COMMIT');
      return this.buscarOrdem(id);
    } catch (erro) {
      this.db.exec('ROLLBACK');
      throw erro;
    }
  }

  buscarOrdem(id) {
    return this.db
      .prepare(
        `SELECT o.*, u.nome AS solicitante_nome, u.email AS solicitante_email
         FROM ordens o JOIN usuarios u ON u.id = o.solicitante_id
         WHERE o.id = ?`,
      )
      .get(id);
  }

  // Aplica a visibilidade por papel: solicitante vê as suas, gestor vê o
  // setor dele e as suas, TI e ADMIN_MASTER veem todas.
  listarOrdensVisiveis(usuario, { status } = {}) {
    const condicoes = [];
    const parametros = [];
    if (usuario.papel === 'SOLICITANTE') {
      condicoes.push('o.solicitante_id = ?');
      parametros.push(usuario.id);
    } else if (usuario.papel === 'GESTOR') {
      condicoes.push('(o.setor = ? OR o.solicitante_id = ?)');
      parametros.push(usuario.setor, usuario.id);
    }
    if (status) {
      condicoes.push('o.status = ?');
      parametros.push(status);
    }
    const where = condicoes.length ? `WHERE ${condicoes.join(' AND ')}` : '';
    return this.db
      .prepare(
        `SELECT o.*, u.nome AS solicitante_nome
         FROM ordens o JOIN usuarios u ON u.id = o.solicitante_id
         ${where}
         ORDER BY CASE o.prioridade WHEN 'CRITICA' THEN 0 WHEN 'ALTA' THEN 1 WHEN 'MEDIA' THEN 2 ELSE 3 END,
                  o.atualizada_em DESC`,
      )
      .all(...parametros);
  }

  registrarTransicao({ ordemId, acao, statusDe, statusPara, usuarioId, comentario }) {
    const momento = agora();
    this.db.exec('BEGIN');
    try {
      // O "AND status = ?" impede que duas pessoas avancem a mesma OS ao mesmo tempo.
      const r = this.db
        .prepare('UPDATE ordens SET status = ?, atualizada_em = ? WHERE id = ? AND status = ?')
        .run(statusPara, momento, ordemId, statusDe);
      if (r.changes === 0) {
        const conflito = new Error('a OS foi alterada por outra pessoa; recarregue e tente de novo');
        conflito.httpStatus = 409;
        throw conflito;
      }
      this.db
        .prepare(
          `INSERT INTO historico (ordem_id, acao, status_de, status_para, usuario_id, comentario, criado_em)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(ordemId, acao, statusDe, statusPara, usuarioId, comentario || null, momento);
      this.db.exec('COMMIT');
    } catch (erro) {
      this.db.exec('ROLLBACK');
      throw erro;
    }
    return this.buscarOrdem(ordemId);
  }

  historico(ordemId) {
    return this.db
      .prepare(
        `SELECT h.acao, h.status_de, h.status_para, h.comentario, h.criado_em,
                u.nome AS usuario_nome, u.papel AS usuario_papel
         FROM historico h JOIN usuarios u ON u.id = h.usuario_id
         WHERE h.ordem_id = ? ORDER BY h.id`,
      )
      .all(ordemId);
  }
}
