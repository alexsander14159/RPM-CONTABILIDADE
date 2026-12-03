# ARCHITECTURE.md — Arquitetura do Sistema

## 1. Visão Geral
O sistema segue uma arquitetura modular em camadas, executando 100% localmente no computador/VM do escritório contábil, com persistência em PostgreSQL local (`PGlite`) compatível com migração direta para Supabase.

```text
[IMAP / Upload Local]
        │
        ▼
[1. Ingestão] ──► [2. Deduplicação (SHA-256)] ──► (duplicado: ignora)
                          │
                          ▼
[3. Classificação (regras determinísticas)]
        │
        ▼
[4. Extração (pdf-parse / tesseract.js OCR / XML)]
        │
        ▼
[5. Validação (CPF/CNPJ, boleto, valor, data, ISS, duplicidade) + Confiança]
        │
        ├──► Confiança >= 90% & sem restrições ──► [aprovado_auto] ──► [Lançamento]
        │
        └──► Confiança < 90% / OCR / Pix / Desconhecido / Erro ──► [aguardando_revisao / erro]
                                                                          │
                                                                          ▼
[6. Dashboard React (Revisão Humana: aprovar / corrigir / rejeitar)] ◄────┘
        │
        ▼
[7. Saída: Excel Mensal Consolidado (.xlsx) + Logs + Heartbeat]
```

## 2. Módulos
- `src/types.ts`: Contratos TypeScript compartilhados entre Backend, Pipeline e Frontend.
- `src/config.ts`: Carregamento validado de variáveis de ambiente (`.env`).
- `src/db/`: `schema.sql` (PostgreSQL/Supabase), `client.ts` (adaptador PGlite local / Supabase), `seed.ts` (dados sintéticos).
- `src/ingest/`: `imap.ts` (ImapFlow com filtro por remetente/pasta e limites de tamanho/tipo), `local.ts` (ingestão de arquivos locais/upload).
- `src/classify/`: `rules.ts` e `classifier.ts` (classificação por texto-chave e extensão XML).
- `src/extract/`: `pdf.ts`, `ocr.ts`, `nfse-cg.ts`, `energisa.ts`, `cagepa.ts`, `boleto.ts`, `nfe-xml.ts`, `pix.ts`.
- `src/validate/`: `rules.ts` (dígitos verificadores CPF/CNPJ, módulo 10/11 boleto, valores em centavos, datas plausíveis, ISS, cálculo de confiança).
- `src/output/`: `excel.ts` (ExcelJS com abas, formatação monetária BRL e totais).
- `src/notify/`: `email.ts` (Nodemailer para alertas e heartbeat).
- `src/jobs/`: `daily.ts`, `proof-of-concept.ts` (dry-run), `heartbeat.ts`, `scheduler.ts` (node-cron).
- `src/api/`: `server.ts` (API REST Express com validação de entrada, isolamento por `cliente_id`, CORS restrito e auth por token/sessão de escritório).
- `src/review/`: Aplicação React + Vite + TypeScript + Recharts.

## 3. Multi-tenancy e Segurança
- Isolamento lógico por `cliente_id` em `documentos`, `lancamentos` e `audit_logs`.
- Header `X-Cliente-Id` ou filtro explícito na API; credenciais de banco/IMAP nunca vão para o frontend (`VITE_*`).
- Arquivos armazenados em diretório local protegido (`STORAGE_DIR`), com validação de MIME/extensão e limite de tamanho (`MAX_FILE_SIZE_MB`).
