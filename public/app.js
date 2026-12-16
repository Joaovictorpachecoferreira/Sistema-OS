// Interface do Sistema de OS. JavaScript puro, sem framework nem build.

const NOMES_STATUS = {
  ABERTA: 'Aberta',
  EM_ANALISE_TI: 'Em análise pela TI',
  AGUARDANDO_GESTOR: 'Aguardando gestor',
  AGUARDANDO_APROVACAO_FINAL: 'Aguardando aprovação final',
  APROVADA: 'Aprovada',
  EM_EXECUCAO: 'Em execução',
  CONCLUIDA: 'Concluída',
  RECUSADA: 'Recusada',
  CANCELADA: 'Cancelada',
};
const NOMES_PAPEL = { SOLICITANTE: 'Solicitante', TI: 'TI', GESTOR: 'Gestor', ADMIN_MASTER: 'Aprovador final' };
const NOMES_ACAO = {
  abrir: 'abriu a OS',
  iniciar_analise: 'iniciou a análise',
  aprovar_ti: 'aprovou a análise técnica',
  aprovar_gestor: 'aprovou como gestor',
  aprovar_final: 'deu a aprovação final',
  iniciar_execucao: 'iniciou a execução',
  concluir: 'concluiu',
  recusar: 'recusou',
  cancelar: 'cancelou',
};
const DEMO = [
  ['ana@exemplo.com', 'Ana · solicitante'],
  ['bruno@exemplo.com', 'Bruno · TI'],
  ['carla@exemplo.com', 'Carla · gestora do Fiscal'],
  ['diego@exemplo.com', 'Diego · aprovador final'],
];

const $ = (seletor) => document.querySelector(seletor);
const estado = { token: sessionStorage.getItem('token'), usuario: null, escopo: 'pendencias', selecionada: null };

// Monta elementos sem innerHTML, para que nada digitado vire HTML.
function el(tag, atributos = {}, ...filhos) {
  const elemento = document.createElement(tag);
  for (const [chave, valor] of Object.entries(atributos)) {
    if (chave === 'class') elemento.className = valor;
    else if (chave.startsWith('on')) elemento.addEventListener(chave.slice(2), valor);
    else if (valor !== undefined && valor !== null) elemento.setAttribute(chave, valor);
  }
  for (const filho of filhos.flat()) {
    if (filho !== null && filho !== undefined && filho !== false) {
      elemento.append(filho instanceof Node ? filho : document.createTextNode(String(filho)));
    }
  }
  return elemento;
}

const etiquetaStatus = (status) => el('span', { class: `status ${status}` }, NOMES_STATUS[status] ?? status);
const dataHora = (iso) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

async function api(caminho, opcoes = {}) {
  const resposta = await fetch(`/api${caminho}`, {
    ...opcoes,
    headers: { 'Content-Type': 'application/json', ...(estado.token && { Authorization: `Bearer ${estado.token}` }) },
    body: opcoes.body && JSON.stringify(opcoes.body),
  });
  const dados = await resposta.json().catch(() => ({}));
  if (resposta.status === 401 && estado.token) {
    sair();
    throw new Error('sua sessão expirou, entre de novo');
  }
  if (!resposta.ok) throw new Error(dados.erro ?? `erro ${resposta.status}`);
  return dados;
}

// ---------- login ----------

async function entrar(email, senha) {
  const { token, usuario } = await api('/auth/login', { method: 'POST', body: { email, senha } });
  estado.token = token;
  estado.usuario = usuario;
  sessionStorage.setItem('token', token);
  mostrarApp();
}

function sair() {
  estado.token = null;
  estado.usuario = null;
  estado.selecionada = null;
  sessionStorage.removeItem('token');
  $('#tela-app').hidden = true;
  $('#tela-login').hidden = false;
}

$('#form-login').addEventListener('submit', async (evento) => {
  evento.preventDefault();
  const dados = new FormData(evento.target);
  try {
    await entrar(dados.get('email'), dados.get('senha'));
  } catch (erro) {
    $('#erro-login').textContent = erro.message;
  }
});

$('#botoes-demo').append(
  ...DEMO.map(([email, rotulo]) =>
    el('button', { type: 'button', onclick: () => entrar(email, 'demo123').catch((e) => ($('#erro-login').textContent = e.message)) },
      el('span', {}, rotulo), el('span', { class: 'suave' }, '→')),
  ),
);

$('#sair').addEventListener('click', sair);

// ---------- app ----------

async function mostrarApp() {
  $('#tela-login').hidden = true;
  $('#tela-app').hidden = false;
  $('#nome-usuario').textContent = estado.usuario.nome;
  $('#papel-usuario').textContent = `${NOMES_PAPEL[estado.usuario.papel]} · ${estado.usuario.setor}`;
  await atualizar();
}

async function atualizar() {
  const [resumo, ordens] = await Promise.all([
    api('/resumo'),
    api(`/ordens${estado.escopo ? `?escopo=${estado.escopo}` : ''}`),
  ]);
  desenharResumo(resumo);
  desenharLista(ordens);
  if (estado.selecionada) await abrirDetalhe(estado.selecionada);
}

function desenharResumo({ total, pendencias, porStatus }) {
  const emAprovacao = porStatus.AGUARDANDO_GESTOR + porStatus.AGUARDANDO_APROVACAO_FINAL;
  const emAndamento = porStatus.ABERTA + porStatus.EM_ANALISE_TI + porStatus.APROVADA + porStatus.EM_EXECUCAO;
  const numero = (valor, rotulo, alerta = false) =>
    el('div', { class: `numero${alerta && valor ? ' alerta' : ''}` }, el('strong', {}, valor), el('span', { class: 'suave' }, rotulo));
  $('#resumo').replaceChildren(
    numero(pendencias, 'esperando você', true),
    numero(emAprovacao, 'em aprovação'),
    numero(emAndamento, 'com a TI'),
    numero(porStatus.CONCLUIDA, 'concluídas'),
    numero(total, 'no total'),
  );
}

function desenharLista(ordens) {
  const lista = $('#lista');
  if (!ordens.length) {
    const mensagem = estado.escopo === 'pendencias' ? 'Nada esperando por você. 🤘' : 'Nenhuma OS por aqui.';
    lista.replaceChildren(el('li', { class: 'vazio' }, mensagem));
    return;
  }
  lista.replaceChildren(
    ...ordens.map((o) =>
      el('li', { class: o.id === estado.selecionada ? 'selecionada' : '', onclick: () => abrirDetalhe(o.id) },
        el('div', { class: 'meta' }, `#${o.id}`, etiquetaStatus(o.status)),
        el('div', { class: 'titulo' }, o.titulo),
        el('div', { class: 'meta' },
          el('span', { class: `prioridade-${o.prioridade}` }, o.prioridade),
          '·', o.categoria, '·', o.solicitante_nome, '·', o.setor),
      ),
    ),
  );
}

async function abrirDetalhe(id) {
  estado.selecionada = id;
  for (const li of document.querySelectorAll('#lista li')) li.classList.remove('selecionada');
  let ordem;
  try {
    ordem = await api(`/ordens/${id}`);
  } catch (erro) {
    $('#painel').replaceChildren(el('p', { class: 'erro' }, erro.message));
    return;
  }

  const comentario = el('textarea', { rows: 2, placeholder: 'Comentário (obrigatório para recusar e concluir)' });
  const erro = el('p', { class: 'erro', role: 'alert' });

  const acoes = ordem.acoes.length
    ? el('div', { class: 'acoes' },
        el('strong', {}, 'Sua decisão'),
        comentario,
        el('div', { class: 'botoes' },
          ordem.acoes.map((a) =>
            el('button', { 'data-acao': a.acao, onclick: () => executar(ordem.id, a.acao, comentario.value, erro) }, a.rotulo),
          ),
        ),
        erro)
    : null;

  $('#painel').replaceChildren(
    el('div', { class: 'meta suave' }, `OS #${ordem.id} · `, etiquetaStatus(ordem.status)),
    el('h2', {}, ordem.titulo),
    el('p', { class: 'suave' },
      `${ordem.categoria} · prioridade `, el('span', { class: `prioridade-${ordem.prioridade}` }, ordem.prioridade),
      ` · aberta por ${ordem.solicitante_nome} (${ordem.setor})`),
    el('p', { class: 'descricao' }, ordem.descricao),
    acoes,
    el('h3', {}, 'Histórico'),
    el('ol', { class: 'linha-do-tempo' },
      ordem.historico.map((h) =>
        el('li', {},
          el('div', {}, el('strong', {}, h.usuario_nome), ` ${NOMES_ACAO[h.acao] ?? h.acao}`),
          el('div', { class: 'quando' }, `${dataHora(h.criado_em)} · ${NOMES_PAPEL[h.usuario_papel]}`),
          h.comentario && el('div', { class: 'comentario' }, h.comentario),
        ),
      ),
    ),
  );
}

async function executar(id, acao, comentario, campoErro) {
  try {
    await api(`/ordens/${id}/acoes`, { method: 'POST', body: { acao, comentario } });
    await atualizar();
  } catch (erro) {
    campoErro.textContent = erro.message;
  }
}

for (const aba of document.querySelectorAll('.aba')) {
  aba.addEventListener('click', async () => {
    document.querySelectorAll('.aba').forEach((a) => a.classList.remove('ativa'));
    aba.classList.add('ativa');
    estado.escopo = aba.dataset.escopo;
    await atualizar();
  });
}

// ---------- nova OS ----------

const dialogo = $('#dialogo-nova');
$('#abrir-nova').addEventListener('click', () => {
  $('#erro-nova').textContent = '';
  dialogo.showModal();
});
$('#cancelar-nova').addEventListener('click', () => dialogo.close());
$('#form-nova').addEventListener('submit', async (evento) => {
  evento.preventDefault();
  const dados = Object.fromEntries(new FormData(evento.target));
  try {
    const nova = await api('/ordens', { method: 'POST', body: dados });
    evento.target.reset();
    dialogo.close();
    estado.selecionada = nova.id;
    await atualizar();
  } catch (erro) {
    $('#erro-nova').textContent = erro.message;
  }
});

// ---------- início ----------

if (estado.token) {
  api('/me')
    .then((usuario) => {
      estado.usuario = usuario;
      return mostrarApp();
    })
    .catch(sair);
} else {
  sair();
}
