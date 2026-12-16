// Liga a interface (public/app.js) à API que roda no navegador.
// Carregado antes do app.js só na versão publicada no GitHub Pages.
// Toda chamada a /api/... é respondida aqui, sem servidor. Os dados ficam no
// localStorage deste navegador, e o botão "Recomeçar" volta ao estado inicial.

import { criarApiDemo, repositorioDemo } from './api-demo.js';
import { RepositorioMemoria } from './repositorio-memoria.js';

const CHAVE = 'sistema-os-demo-v1';

function carregar() {
  try {
    const salvo = localStorage.getItem(CHAVE);
    if (salvo) return RepositorioMemoria.deJSON(salvo);
  } catch {
    // dados corrompidos: recomeça do zero
  }
  return repositorioDemo();
}

const repo = carregar();
const salvar = () => {
  try {
    localStorage.setItem(CHAVE, repo.paraJSON());
  } catch {
    // navegação privada sem localStorage: segue só em memória
  }
};
salvar();

// --- avisos de e-mail simulado ---

const caixa = document.createElement('div');
caixa.className = 'demo-avisos';
caixa.setAttribute('aria-live', 'polite');

function mostrarEmail({ para, assunto }) {
  const aviso = document.createElement('div');
  aviso.className = 'demo-aviso';
  aviso.textContent = `E-mail simulado para ${para.join(', ')}: ${assunto}`;
  caixa.append(aviso);
  setTimeout(() => aviso.remove(), 6000);
}

const tratar = criarApiDemo(repo, { aoNotificar: mostrarEmail });

// --- intercepta o fetch do app.js ---

const fetchOriginal = window.fetch.bind(window);
window.fetch = async (entrada, opcoes = {}) => {
  const url = typeof entrada === 'string' ? entrada : entrada.url;
  if (!url.startsWith('/api')) return fetchOriginal(entrada, opcoes);
  const cabecalhos = new Headers(opcoes.headers);
  const token = cabecalhos.get('Authorization')?.replace(/^Bearer\s+/, '');
  let corpo;
  if (opcoes.body) {
    try {
      corpo = JSON.parse(opcoes.body);
    } catch {
      return new Response(JSON.stringify({ erro: 'JSON inválido' }), { status: 400 });
    }
  }
  const metodo = (opcoes.method ?? 'GET').toUpperCase();
  const resposta = tratar({ metodo, caminho: url.slice('/api'.length) || '/', corpo, token });
  if (metodo !== 'GET') salvar();
  return new Response(JSON.stringify(resposta.corpo), {
    status: resposta.status,
    headers: { 'Content-Type': 'application/json' },
  });
};

// --- faixa avisando que é uma demonstração ---

function montarFaixa() {
  const faixa = document.createElement('div');
  faixa.className = 'demo-faixa';
  const textoFaixa = document.createElement('span');
  textoFaixa.textContent =
    'Demonstração: roda inteira no seu navegador, com dados fictícios. Entre com um dos botões da tela de login (senha demo123).';
  const recomecar = document.createElement('button');
  recomecar.type = 'button';
  recomecar.className = 'secundario';
  recomecar.textContent = 'Recomeçar';
  recomecar.addEventListener('click', () => {
    localStorage.removeItem(CHAVE);
    sessionStorage.removeItem('token');
    location.reload();
  });
  faixa.append(textoFaixa, recomecar);
  document.body.prepend(faixa);
  document.body.append(caixa);
}

if (document.body) montarFaixa();
else document.addEventListener('DOMContentLoaded', montarFaixa);
