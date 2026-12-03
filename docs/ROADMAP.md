# ROADMAP.md — Etapas e Prioridades

- **Fase 0 — Preparação:** Auditoria, MCPs, skills, plugins, Git worktrees, arquitetura, contratos. (Concluída)
- **Fase 1 — Fundação:** `package.json`, `tsconfig.json`, `.env.example`, `schema.sql`, `db/client.ts`, API base, estrutura frontend, Vitest. (Em andamento)
- **Fase 2 — Motor RPA:** Ingestão IMAP/local, deduplicação SHA-256, classificação, extratores (`nfse_cg`, `energisa`, `cagepa`, `boleto`, `nfe_xml`, `pix_despesa`), OCR local (`tesseract.js`), validação e cálculo de confiança.
- **Fase 3 — Dashboard:** Layout SaaS profissional, sidebar, visão geral, fila de revisão lado a lado, correção/aprovação/rejeição, histórico, clientes, configurações, logs.
- **Fase 4 — Integração:** ExcelJS mensal consolidado, agendamento (`node-cron` + Task Scheduler), notificações, heartbeat, fluxo completo.
- **Fase 5 — Qualidade:** Testes unitários, integração, E2E Playwright, validação visual em múltiplas resoluções, revisão de segurança.
- **Fase 6 — Entrega:** Documentação final, dados sintéticos, scripts de instalação, manual operacional, relatório técnico e de testes.
