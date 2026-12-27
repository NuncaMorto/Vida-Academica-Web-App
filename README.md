<p align="center">
  <img src="public/assets/icons/brand-icon.svg" alt="Ícone Vida Acadêmica · Web App" width="84" height="84" />
</p>

<h1 align="center">Vida Acadêmica · Web App (UFOP)</h1>

Web App progressivo (**PWA 100% offline**) do ecossistema [**Vida Acadêmica**](https://github.com/NuncaMorto/Vida-Academica) com as duas ferramentas acadêmicas principais para estudantes da UFOP: **Grade Dinâmica Interativa** e **Planejamento de Semestre**, trazendo as **9 paletas tonais**, **Modo Claro / Escuro / Sistema**, fonte **Onest** local e exportação **`.ufopgrade`** compatível com o aplicativo Android/iOS.

> [!NOTE]
> **Projeto Independente:** Projeto estudantil de código aberto (**GNU GPLv3**), **sem qualquer vínculo oficial, endosso ou afiliação com a Universidade Federal de Ouro Preto (UFOP)**. Todos os dados do estudante (progresso, RA opcional e cenários de grade) ficam salvos **100% localmente** no navegador (`localStorage`), sem telemetria nem servidor de banco de dados.

---

## Principais Recursos

- **Grade Dinâmica Interativa (100% Offline):** 54 matrizes curriculares vigentes (2026/2) + 33 currículos históricos da UFOP com validação de pré-requisitos, carga horária mínima, remoção em cascata, conclusão em lote por período, destaque de dependências e sugestão automática de vigência a partir do RA/matrícula.
- **Planejamento de Semestre (100% Offline):** Catálogo completo de ofertas (48 departamentos, 1.988 disciplinas, 3.460 turmas), múltiplos cenários, grade semanal Seg–Sex, bloqueio de horários indisponíveis, detecção de conflitos em tempo real, cruzamento com a Grade Dinâmica, gerador automático de combinações sem conflito, backup JSON e exportação **`.ufopgrade`** (`ufopgrade-v1`).
- **9 Paletas Tonais + Modo Claro / Escuro / Sistema:** Mesmas paletas oficiais do app *Vida Acadêmica* (**Vinho**, **Mata**, **Terracota**, **Ametista**, **Ouro Velho**, **Mineral**, **Cacau**, **Rubi** e **Cobalto**) + fonte **Onest** local.
- **PWA Instalável & Offline-First:** Pode ser instalado no celular ou desktop e funciona sem internet graças ao Service Worker (`public/sw.js`).
- **Servidor Zero-Dependência Pronto para Google Cloud Run (`.cloud.run`):** `server.mjs` em Node.js puro escutando na porta `8080`, com compressão `gzip`, headers CSP estritos, `/healthz` e `Dockerfile` mínimo (`node:22-alpine`).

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
