# TASKS.md — Plano de Tarefas e Delegação

| ID | Descrição | Responsável | Prioridade | Dep. | Status | Critérios de Aceitação |
|----|-----------|-------------|------------|------|--------|------------------------|
| T-00 | Auditoria, MCPs, skills, Git, docs e contratos (`src/types.ts`, `schema.sql`) | Maestro Chefe | P0 | - | Concluído | Contratos e schema prontos; worktrees criados |
| T-01 | Fundação do projeto (`package.json`, `tsconfig.json`, `config.ts`, `.env.example`, Vitest) | Maestro Chefe | P0 | T-00 | Em andamento | `npm run typecheck` e `vitest` configurados |
| T-02 | Banco de dados (`src/db/client.ts`, `seed.ts`) com PGlite local + compatibilidade Supabase | OpenCode 01 | P0 | T-01 | Pendente | Schema aplicado, seed sintético e isolamento por `cliente_id` testados |
| T-03 | Classificador + Validadores (CPF, CNPJ, boleto, moeda, data, ISS, confiança) | OpenCode 01 | P0 | T-01 | Pendente | Testes unitários cobrindo todas as regras de ouro (<90%, OCR, Pix, desconhecido) |
| T-04 | Extratores (`pdf.ts`, `ocr.ts`, `nfse-cg.ts`, `energisa.ts`, `cagepa.ts`, `boleto.ts`, `nfe-xml.ts`, `pix.ts`) | OpenCode 01 | P0 | T-03 | Pendente | Fixtures sintéticas extraídas com precisão; PDFs corrompidos/escaneados tratados |
| T-05 | Ingestão (`imap.ts`, `local.ts`), Deduplicação, Saída Excel (`excel.ts`), Jobs (`daily.ts`, `heartbeat.ts`, `proof-of-concept.ts`) e Notificações (`email.ts`) | OpenCode 01 | P0 | T-02, T-04 | Pendente | Pipeline completo de 7 etapas funcional e idempotente |
| T-06 | API REST (`src/api/server.ts`) para documentos, revisão, clientes, métricas, logs, upload e Excel | OpenCode 01 | P0 | T-05 | Pendente | Rotas protegidas, validação de entrada, testes de integração |
| T-07 | Frontend SaaS (`src/review/`): Design System, Sidebar, Dashboard, Métricas (Recharts), Clientes, Logs, Config | OpenCode 02 | P0 | T-01 | Pendente | UI responsiva, acessível, estados de loading/erro/vazio, conectada à API |
| T-08 | Tela de Revisão Humana (documento lado a lado com campos, confiança, edição, aprovar/rejeitar, histórico) + Exportação Excel | OpenCode 02 | P0 | T-06, T-07 | Pendente | Fluxo completo de correção, persistência e download `.xlsx` |
| T-09 | Testes E2E Playwright, validação visual em múltiplas resoluções e screenshots | OpenCode 02 | P0 | T-08 | Pendente | `npm run test:e2e` passando sem erros de console ou layout |
| T-10 | Integração final, revisão de segurança, verificação completa e entrega | Maestro Chefe | P0 | T-09 | Pendente | Todos os testes, lint, typecheck, build e DoD validados |
