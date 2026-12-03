# CONTEXT.md — Memória Compartilhada Compacta

## Produto
RPA de Triagem Contábil para escritórios de contabilidade de Campina Grande/PB (MVP Fase 1).
Fluxo: E-mail (IMAP) / Upload → Deduplicação (SHA-256) → Classificação → Extração (PDF texto / OCR local / XML) → Validação & Confiança → Revisão Humana (Dashboard) → Exportação Excel (.xlsx).

## Stack Confirmada
- **Runtime:** Node.js v24.19.0 + TypeScript
- **Backend/RPA:** `imapflow`, `pdf-parse`, `tesseract.js`, `exceljs`, `fast-xml-parser`, `express`, `node-cron`, `nodemailer`
- **Banco de Dados:** PostgreSQL local via `@electric-sql/pglite` (compatível com Supabase PostgreSQL via `src/db/schema.sql`)
- **Frontend:** React 18 + Vite + TypeScript + Recharts + Lucide React
- **Testes:** Vitest (unitário/integração) + Playwright (E2E e visual)

## Tipos de Documentos Suportados
1. `nfse_cg` — NFS-e Prefeitura de Campina Grande (nº RPS, prestador, tomador, CNPJ/CPF, valor, ISS, competência)
2. `energisa` — Conta de energia Energisa (matrícula, consumo kWh, valor, vencimento)
3. `cagepa` — Conta de água CAGEPA (matrícula, consumo m³, valor, vencimento)
4. `boleto` — Boleto bancário (linha digitável, valor, vencimento, cedente)
5. `nfe_xml` — NF-e XML (chave, emitente, destinatário, valor, data, itens resumo)
6. `pix_despesa` — Comprovante Pix/despesa (OCR + heurística, sempre revisão humana)
7. `desconhecido` — Sem match nas regras (sempre revisão humana)

## Estado Atual
- Fase 0 (Preparação) concluída; Fase 1 (Fundação) em andamento.
- Contratos compartilhados em `src/types.ts` e schema em `src/db/schema.sql`.
