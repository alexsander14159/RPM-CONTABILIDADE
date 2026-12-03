# TESTING.md — Estratégia e Resultados de Testes

## Pirâmide de Testes
1. **Unitários (`tests/unit/`):** Classificação, extratores (NFS-e CG, Energisa, CAGEPA, Boleto, NF-e XML, Pix), validadores (CPF, CNPJ, boleto, valores em centavos, datas, ISS), cálculo de confiança e regras de ouro.
2. **Integração (`tests/integration/`):** Banco PGlite (schema, deduplicação, isolamento entre clientes), pipeline de 7 etapas end-to-end com fixtures sintéticas, geração de Excel (`ExcelJS`) e API REST (`supertest` / `fetch`).
3. **End-to-End (`tests/e2e/`):** Playwright no navegador real testando navegação, filtros, revisão humana (edição/aprovação/rejeição), clientes, exportação de Excel, erros de console e responsividade (desktop e mobile).

## Comandos
- `npm run lint`
- `npm run typecheck`
- `npm run test`
- `npm run test:integration`
- `npm run test:e2e`
- `npm run build`
