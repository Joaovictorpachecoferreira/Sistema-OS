# 🛠️ Sistema de OS

Sistema web de ordens de serviço (OS) de TI com aprovação em etapas: o colaborador abre o pedido, a TI analisa, o gestor do setor aprova e um aprovador final dá a palavra final. Tudo com histórico, notificações e regras de permissão testadas.

> Versão de portfólio inspirada num sistema que construí para um escritório de contabilidade. O código foi escrito do zero e todas as pessoas, setores e pedidos são fictícios.

**[▶️ Abrir a demonstração online](https://joaovictorpachecoferreira.github.io/Sistema-OS/)**: roda inteira no navegador, com os mesmos dados fictícios. Entre com um dos botões da tela de login.

[English summary below](#english-summary)

## O problema

Pedidos para a TI chegavam por e-mail, conversa no corredor e mensagem. Não dava para saber o que estava pendente, quem tinha aprovado uma compra nem por que um pedido tinha sido recusado. Compras e acessos precisavam passar pelo gestor e pela diretoria, mas essa aprovação não ficava registrada em lugar nenhum.

## O fluxo

```mermaid
stateDiagram-v2
    [*] --> ABERTA: colaborador abre
    ABERTA --> EM_ANALISE_TI: TI inicia análise
    EM_ANALISE_TI --> AGUARDANDO_GESTOR: TI aprova
    AGUARDANDO_GESTOR --> AGUARDANDO_APROVACAO_FINAL: gestor do setor aprova
    AGUARDANDO_APROVACAO_FINAL --> APROVADA: aprovador final aprova
    APROVADA --> EM_EXECUCAO: TI inicia
    EM_EXECUCAO --> CONCLUIDA: TI conclui
    ABERTA --> RECUSADA
    EM_ANALISE_TI --> RECUSADA
    AGUARDANDO_GESTOR --> RECUSADA
    AGUARDANDO_APROVACAO_FINAL --> RECUSADA
    ABERTA --> CANCELADA: solicitante desiste
    EM_ANALISE_TI --> CANCELADA
    CONCLUIDA --> [*]
    RECUSADA --> [*]
    CANCELADA --> [*]
```

### Regras de negócio

- **Cada etapa tem um dono.** Só a TI analisa e executa, só o gestor do mesmo setor aprova a etapa do gestor, e só o aprovador final (ADMIN_MASTER) dá a aprovação final.
- **Ninguém aprova o próprio pedido.** Se o gestor abriu a OS, a etapa dele passa para o aprovador final.
- **Setor sem gestor não trava o fluxo.** O aprovador final recebe um aviso, assume a etapa e é lembrado de cadastrar um gestor para o setor.
- **Recusar e concluir exigem comentário**, para o solicitante saber o motivo e o que foi feito.
- **Visibilidade por papel.** O solicitante vê as próprias OS, o gestor vê as do setor, TI e aprovador final veem todas. Uma OS que você não pode ver responde 404, sem revelar que existe.
- **Sem aprovação duplicada.** A troca de status é atômica: se duas pessoas clicarem ao mesmo tempo, a segunda recebe um aviso para recarregar.

## Funcionalidades

- Login com senha (hash scrypt) e token assinado (HMAC), sem bibliotecas externas.
- Tela "Para mim" com o que espera uma decisão sua, além de abas "Em andamento" e "Todas".
- Painel com números: o que espera você, em aprovação, com a TI e concluídas.
- Histórico completo de cada OS: quem fez o quê, quando e com qual comentário.
- Notificação por e-mail a cada mudança de status, para a pessoa certa em cada etapa.
- Interface web em JavaScript puro, sem framework e sem etapa de build.

## Como rodar

Precisa do Node.js 22.13 ou mais novo (usa o SQLite que já vem no Node).

```bash
git clone https://github.com/Joaovictorpachecoferreira/Sistema-OS.git
cd Sistema-OS
npm install
npm start
```

Abra http://localhost:3000. Na primeira execução o sistema cria dados de demonstração. Os botões da tela de login entram como cada papel (senha `demo123`):

| Usuário | Papel | Setor |
|---|---|---|
| ana@exemplo.com | Solicitante | Fiscal |
| rafael@exemplo.com | Solicitante | Contábil (sem gestor) |
| bruno@exemplo.com | TI | TI |
| carla@exemplo.com | Gestora | Fiscal |
| diego@exemplo.com | Aprovador final | Diretoria |

Um roteiro rápido para ver o fluxo: entre como Bruno, inicie a análise da OS do notebook e aprove; depois entre como Carla e aprove como gestora, e por fim entre como Diego para dar a aprovação final. As notificações aparecem no terminal.

`npm run seed` recria o banco do zero.

### Demonstração online (GitHub Pages)

O GitHub Pages só hospeda arquivos estáticos, então a versão online troca o servidor por uma cópia da API que roda no próprio navegador (`demo/`). A interface é a mesma de `public/`, as regras do fluxo são o mesmo `src/workflow.js` e os dados ficam no `localStorage` do navegador (o botão **Recomeçar** volta ao estado inicial). Os e-mails aparecem como avisos na tela.

```bash
node scripts/build-pages.js   # monta o site em _site/
```

O workflow `.github/workflows/pages.yml` monta e publica o site a cada push na `main`. Senha e token da demo não são de verdade; a segurança real (scrypt, HMAC, SQLite) está na versão com servidor.

### Variáveis de ambiente

| Variável | Padrão | Para quê |
|---|---|---|
| `PORT` | `3000` | porta HTTP |
| `DB_PATH` | `data/os.db` | arquivo do banco SQLite |
| `SEGREDO_TOKEN` | gerado a cada execução | segredo que assina os tokens; obrigatório com `NODE_ENV=production` |

## Testes

```bash
npm test
```

São 37 testes com o test runner nativo do Node e supertest: as regras do fluxo são testadas isoladamente (permissões, etapas puladas, comentário obrigatório) e a API é testada de ponta a ponta, com banco em memória e um notificador falso que guarda os e-mails enviados. A API da demonstração online também é testada com as mesmas regras.

## API

| Método | Rota | O que faz |
|---|---|---|
| POST | `/api/auth/login` | entra e recebe o token |
| GET | `/api/me` | dados do usuário logado |
| GET | `/api/ordens?escopo=pendencias\|abertas&status=` | lista as OS visíveis para você |
| POST | `/api/ordens` | abre uma OS |
| GET | `/api/ordens/:id` | detalhe, histórico e ações que você pode fazer |
| POST | `/api/ordens/:id/acoes` | executa uma ação (`{ "acao": "aprovar_gestor", "comentario": "..." }`) |
| GET | `/api/resumo` | números do painel |

Erros seguem o significado HTTP: 403 para quem não tem permissão, 409 para ação fora da etapa e 422 para comentário obrigatório ausente.

## Estrutura

```
src/
├── workflow.js      # regras do fluxo (funções puras, sem banco nem HTTP)
├── app.js           # rotas Express
├── db.js            # SQLite (node:sqlite) e consultas
├── auth.js          # senha com scrypt e token com HMAC
├── notificacoes.js  # quem recebe e-mail em cada etapa
├── dados-demo.js    # pessoas e OS fictícias
├── seed.js          # grava os dados de demonstração no banco
└── server.js
public/              # interface web (HTML, CSS e JS puro)
demo/                # API no navegador para a demonstração online
scripts/             # recriar o banco e montar o site do GitHub Pages
test/                # testes do fluxo e da API
```

## Decisões que tomei

- **Regras do fluxo separadas do resto.** `workflow.js` não sabe o que é banco nem HTTP, então cada regra de aprovação tem teste próprio e é fácil de mudar.
- **Notificação não derruba aprovação.** Se o servidor de e-mail falhar, a aprovação continua valendo e o erro vai para o log. O notificador é uma interface simples, então trocar o console por SMTP ou Exchange é escrever um adaptador.
- **Poucas dependências.** Só Express em produção. Senha, token e banco usam o que já vem no Node.
- **Nada de HTML montado com texto do usuário** na interface, para não abrir brecha de XSS.

## Próximos passos

- Adaptador de e-mail SMTP/Exchange.
- Anexos nas OS (prints de erro, orçamentos).
- Prazo por prioridade (SLA) e alerta de OS parada.
- Classificar a categoria e a prioridade de uma OS nova com um LLM, a partir da descrição.

---

## English summary

**Service Order System** is a Node.js + Express web app for IT service requests with a multi-step approval workflow: an employee opens a request, IT reviews it, the department manager approves, and a final approver signs off. It enforces role-based permissions (nobody approves their own request, managers only approve their own department, a department without a manager falls back to the final approver), keeps a full audit trail, sends e-mail notifications at each step and prevents double approvals with atomic status updates.

It is a portfolio rewrite of a system I built for an accounting firm: new code from scratch, fictitious data only, Express as the single runtime dependency (SQLite, password hashing and tokens use Node's built-ins) and 37 tests. Run `npm install && npm start` and open http://localhost:3000, or try the [live demo](https://joaovictorpachecoferreira.github.io/Sistema-OS/), which runs the same UI and workflow rules entirely in the browser.

---

Feito por **João Pacheco** · [GitHub](https://github.com/Joaovictorpachecoferreira)
