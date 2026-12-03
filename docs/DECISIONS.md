# DECISIONS.md — Decisões Arquiteturais (ADRs)

## ADR-001: Banco de Dados Local PGlite + Compatibilidade Supabase
- **Contexto:** O plano técnico prevê Supabase (PostgreSQL), mas exige processamento 100% local por LGPD e o ambiente de desenvolvimento atual não possui Docker nem Supabase CLI instalados.
- **Decisão:** Utilizar `@electric-sql/pglite` (PostgreSQL real em WebAssembly persistido em `./data/pglite`) como banco padrão local, executando o mesmo `src/db/schema.sql` compatível com Supabase PostgreSQL. O `src/db/client.ts` suporta alternância via env para Supabase/Postgres remoto quando configurado.
- **Impacto:** Zero dependência de Docker ou nuvem para desenvolvimento e testes; 100% compatível com SQL PostgreSQL (JSONB, UUID, índices, constraints).

## ADR-002: Modelo de Execução dos OpenCodes
- **Contexto:** Na auditoria de modelos do OpenCode (`opencode v2.0.28`), `deepseek/deepseek-chat` e `opencode/gpt-5.3-codex` retornaram erro 402 (saldo insuficiente), e `google/gemini-3-flash-preview` retornou chave inválida. `opencode/deepseek-v4.1-flash-free` e `opencode/nemotron-3.5-super-vl-free` responderam com sucesso.
- **Decisão:** Configurar `opencode/deepseek-v4.1-flash-free` como modelo padrão no `opencode.jsonc` (com `opencode/nemotron-3.5-super-vl-free` como fallback), invocando com `$null | opencode run --auto --format json` para evitar bloqueio de stdin no Windows PowerShell.
- **Impacto:** Execução autônoma gratuita e estável para os dois OpenCodes.

## ADR-003: Valores Monetários em Centavos (Inteiros)
- **Contexto:** Aritmética de ponto flutuante em JS (`0.1 + 0.2`) gera imprecisão contábil.
- **Decisão:** Armazenar e validar valores monetários internamente em centavos (`number` inteiro) nos cálculos críticos e formatar para BRL (`R$ 1.234,56`) na camada de apresentação e Excel.

## ADR-004: Servidor API Unificado com Express + Vite Proxy
- **Contexto:** O dashboard React precisa consumir dados reais do banco e acionar o pipeline/exportação Excel.
- **Decisão:** Expor API REST em Express (`src/api/server.ts`, porta padrão `3001`) com proxy no Vite (`src/review/vite.config.ts`, porta `5173`) e opção de servir o build estático em produção.

## ADR-005: Vitest + Playwright para Qualidade
- **Contexto:** Necessidade de testes rápidos unitários/integração em TypeScript e testes reais de navegador.
- **Decisão:** Vitest para unitários e integração (incluindo banco PGlite em memória/disco) e `@playwright/test` para testes E2E e validação visual.
