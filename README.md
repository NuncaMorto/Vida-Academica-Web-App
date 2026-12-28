<p align="center">
  <img src="public/assets/icons/brand-icon.svg" alt="Ícone Vida Acadêmica · Web App" width="84" height="84" />
</p>

<h1 align="center">Vida Acadêmica · Web App (UFOP)</h1>

Web App progressivo (**PWA 100% offline**) do ecossistema [**Vida Acadêmica**](https://github.com/NuncaMorto/Vida-Academica) com as duas ferramentas acadêmicas principais para estudantes da UFOP: **Grade Dinâmica Interativa** e **Planejamento de Semestre**, trazendo as **9 paletas tonais**, **Modo Claro / Escuro / Sistema**, fonte **Onest** local e exportação **`.ufopgrade`** compatível com o aplicativo Android/iOS.

> [!NOTE]
> **Projeto Independente:** Projeto estudantil de código aberto (**GNU GPLv3**), **sem qualquer vínculo oficial, endosso ou afiliação com a Universidade Federal de Ouro Preto (UFOP)**. Todos os dados do estudante (progresso, RA opcional e cenários de grade) ficam salvos **100% localmente** no navegador (`localStorage`), sem telemetria nem servidor de banco de dados.

---

## Principais Recursos

- **Layout Tela Cheia & Scrollbars Refinadas:** Interface expandida para preencher 100% de monitores widescreen/ultrawide e dispositivos móveis, com barras de rolagem discretas harmonizadas às 9 paletas e navegação horizontal assistida na Grade Dinâmica.
- **Grade Dinâmica Interativa + Filtro "Faltam Cursar":** 54 matrizes curriculares vigentes (2026/2) + 33 currículos históricos da UFOP com validação de pré-requisitos, carga horária mínima, remoção em cascata, conclusão em lote por período, destaque de dependências e cruzamento automático das disciplinas que faltam cursar com o Planejamento.
- **Planejamento de Semestre + Ofertas Ao Vivo da UFOP:** Catálogo embutido (48 departamentos, 1.988 disciplinas, 3.460 turmas) **+ botão "Atualizar da UFOP"** para puxar turmas, horários e vagas diretamente de `zeppelin10.ufop.br/HorarioAulas/` com progresso em tempo real (SSE) e cache local persistente (`localStorage` + `IndexedDB`).
- **Servidor MCP para Planejamento por IA:** Endpoint remoto **Streamable HTTP** em `POST /mcp` (`https://vida-academica-ufop.cloud.run/mcp`) e modo local `stdio` (`npm run mcp`) com 8 ferramentas para conectar Claude, Cursor, Antigravity, VS Code Copilot ou ChatGPT, montar grades sem conflito e gerar links 1-clique (`#import=...`) de volta para o Web App.
- **9 Paletas Tonais + Modo Claro / Escuro / Sistema:** Mesmas paletas oficiais do app *Vida Acadêmica* (**Vinho**, **Mata**, **Terracota**, **Ametista**, **Ouro Velho**, **Mineral**, **Cacau**, **Rubi** e **Cobalto**) + fonte **Onest** local.
- **PWA Instalável & Cache Duplo:** Funciona offline graças ao Service Worker (`public/sw.js`) e espelha automaticamente todo progresso da Grade Dinâmica, filtros, cenários e ofertas sincronizadas em `localStorage` + `IndexedDB`.
- **Servidor Zero-Dependência Pronto para Google Cloud Run (`.cloud.run`):** `server.mjs` em Node.js puro escutando na porta `8080`, com compressão `gzip`, headers CSP estritos, `/healthz`, `/api/offerings/*`, `/mcp` e `Dockerfile` mínimo (`node:22-alpine`).

---

## Conectar IAs via MCP (Planejamento Assistido)

- **Endpoint Remoto (Streamable HTTP):** `https://vida-academica-ufop.cloud.run/mcp`
- **Execução Local (`stdio`):**
  ```bash
  npm run mcp
  ```

Ferramentas expostas: `list_courses_and_matrices`, `get_curriculum_status`, `get_remaining_offerings`, `search_offerings`, `plan_semester`, `validate_schedule`, `refresh_ufop_offerings` e `generate_webapp_import_link`.

---

## Executar Localmente

Requer **Node.js 20+** (zero `npm install` necessário):

```bash
npm start
# Acesse http://localhost:8080
```

## Testes Automatizados

```bash
npm test
```

---

## Deploy no Google Cloud Run / Antigravity Apps (`.cloud.run`)

Este repositório já está estruturado para deploy direto no **Google Cloud Run** (incluindo o **Starter Tier do Google Antigravity Apps** com domínio `.cloud.run`):

1. Abra uma sessão de **Remote Agent** no Google Antigravity (`antigravity.google`, Antigravity App ou `agy --remote-agent`) vinculada ao repositório `NuncaMorto/Vida-Academica-Web-App`.
2. Solicite o deploy do web app no Cloud Run (o `Dockerfile` e o `server.mjs` já escutam em `0.0.0.0:$PORT` com padrão `8080` e expõem `/healthz`).

---

## Ecossistema Vida Acadêmica

- **App Mobile (Android/iOS):** [NuncaMorto/Vida-Academica](https://github.com/NuncaMorto/Vida-Academica)
- **Extensão Web (Redesign do MinhaUFOP e sistemas legados):** [NuncaMorto/va-ufop-ext](https://github.com/NuncaMorto/va-ufop-ext)

---

## Licença

Distribuído sob a licença **GNU General Public License v3.0 (GPLv3)** — veja [LICENSE](./LICENSE).
