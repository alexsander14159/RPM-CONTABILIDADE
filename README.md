# RPA — Automação de Triagem Contábil (Campina Grande/PB)

Sistema de automação de triagem contábil para escritórios de contabilidade: leitura de e-mails (IMAP) ou pasta local, deduplicação por hash, classificação, extração de dados (PDF texto, OCR local com Tesseract.js, XML), validação, revisão humana em dashboard SaaS e exportação consolidada para Excel (`.xlsx`).

## Requisitos
- Node.js 20+ (testado em v24.19.0)
- npm 10+

## Instalação
```bash
npm install
cp .env.example .env
```

## Execução em Desenvolvimento
```bash
# Popular banco local (PGlite) com clientes e dados sintéticos
npm run db:seed

# Iniciar API (porta 3001) + Dashboard React (porta 5173)
npm run dev
```

## Jobs e CLI
- `npm run job:daily` — Executa pipeline de ingestão e processamento diário.
- `npm run job:poc` — Modo dry-run sobre pasta de fixtures/amostras para relatório de horas economizadas.
- `npm run job:heartbeat` — Verifica saúde do pipeline e envia alerta se necessário.

## Testes e Qualidade
```bash
npm run lint
npm run typecheck
npm run test
npm run test:integration
npm run test:e2e
npm run build
```

## Documentação
- [Arquitetura](docs/ARCHITECTURE.md)
- [Decisões Arquiteturais](docs/DECISIONS.md)
- [Toolchain e Agentes](docs/TOOLCHAIN.md)
- [Segurança e Privacidade](docs/SECURITY.md)
- [Plano de Tarefas](docs/TASKS.md)
