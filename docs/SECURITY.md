# SECURITY.md — Segurança e Privacidade

## Controles Implementados
1. **Processamento 100% Local:** `pdf-parse`, `tesseract.js` (WASM local) e `PGlite` (PostgreSQL local) garantem que nenhum documento contábil seja enviado a APIs externas ou modelos de IA.
2. **Segredos e Variáveis de Ambiente:** Credenciais IMAP, SMTP e Supabase ficam exclusivamente em `.env` (ignorado pelo `.gitignore`). Apenas `.env.example` é versionado.
3. **Validação de Uploads e Anexos:** Extensões permitidas restritas (`.pdf`, `.xml`, `.png`, `.jpg`, `.jpeg`), limite de tamanho configurável (`MAX_FILE_SIZE_MB=15`), sanitização de nomes de arquivos contra path traversal.
4. **Isolamento Multi-Tenant:** Todas as tabelas de negócio (`documentos`, `lancamentos`, `audit_logs`) possuem vínculo direto ou indireto com `cliente_id`, e a API exige/filtra por escopo de cliente quando informado.
5. **Logs Seguros:** Logs não registram senhas, tokens, nem conteúdo integral de documentos ou CPFs completos.
6. **Tratamento de Conteúdo Não Confiável:** Textos de e-mails, PDFs e XMLs são processados apenas por parsers determinísticos e nunca executados ou interpretados como instruções.
7. **Política de Retenção:** Documentos processados e logs possuem política configurável de retenção local (padrão 180 dias em produção, documentada no manual operacional).

## Aviso sobre LGPD
Este MVP aplica boas práticas de minimização e processamento local, mas **não constitui certificação ou conformidade integral automática com a LGPD** sem avaliação jurídica e organizacional no escritório piloto.
