# RPA — Automação de Triagem Contábil (Campina Grande/PB)

Sistema de automação de triagem contábil para escritórios de contabilidade: leitura de e-mails (IMAP) ou pasta local, deduplicação por hash, classificação, extração de dados (PDF texto, OCR local com Tesseract.js, XML), validação, revisão humana em dashboard SaaS e exportação consolidada para Excel (`.xlsx`).

## Requisitos
- Node.js 22.12+ na série 22, ou Node.js 24+ (testado em v24.19.0)
- npm 10+

## Instalação
```bash
npm install
cp .env.example .env
```

## Execução em desenvolvimento

```powershell
$env:API_AUTH_TOKEN = node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))"
npm run db:seed
npm run dev
```

Abra o dashboard em http://localhost:5173 e informe o token de operador. Para copiar o token da sessão, use `Set-Clipboard $env:API_AUTH_TOKEN`. A API escuta em `127.0.0.1:3001`. `npm run build:api` seguido de `npm run start` inicia a API compilada.

O token de operador acessa toda a operação local. Para restringir um acesso a um cliente, configure `API_TENANT_TOKENS` no `.env` como um objeto JSON que associa cada token independente de pelo menos 24 caracteres ao UUID do cliente. As credenciais de acesso ficam na sessão do navegador.

Para triagem por pasta, configure `LOCAL_INBOX_DIR` com um diretório local controlado pelo escritório. Coloque os PDFs ou XMLs na subpasta com o UUID do cliente e use **Executar triagem** com o token de operador. Os arquivos da pasta de entrada são preservados e arquivos repetidos são ignorados.

A revisão transacional usa PGlite. Para habilitar OCR de PDFs no ambiente local, configure os caminhos absolutos de `OCR_PDF_RENDERER` para o binário `pdftoppm` e `OCR_LANG_PATH` para a pasta com `por.traineddata` sem compressão. O pipeline tenta até três páginas, usa os modelos locais e encaminha o PDF escaneado para revisão mesmo se o OCR estiver indisponível.

## Identidades individuais e IMAP

Configure `API_IDENTITIES_FILE` com o caminho de um JSON local protegido pelas permissões do sistema. Cada chave é o SHA-256 do token aleatório de um usuário. O valor tem `id` e `role`; inclua `clienteId` para os papéis `reviewer` e `viewer`. `operator` executa a triagem e gerencia clientes, `reviewer` opera no cliente vinculado e `viewer` tem leitura. A API usa o ID autenticado no histórico e relê o arquivo a cada requisição, permitindo revogação sem reinício. Com o arquivo configurado, os tokens compartilhados ficam desabilitados. Para o CLI, informe o token de um operador via `API_AUTH_TOKEN`.

Para IMAP, configure `IMAP_HOST`, `IMAP_PORT`, `IMAP_SECURE=true`, `IMAP_USER`, `IMAP_PASS`, `IMAP_MAILBOX`, `IMAP_CLIENT_ID` e `IMAP_ALLOWED_SENDERS`. Use uma caixa dedicada a um cliente. O job lê até as 100 mensagens mais recentes dos últimos 30 dias em modo somente leitura. Se a entrada por pasta também estiver configurada, use `npm run job:daily -- imap` para selecionar a caixa. `npm run job:heartbeat` verifica a API e o banco.

## Backup e restauração local

Com a API e os jobs parados, copie as pastas `DATA_DIR` e `STORAGE_DIR` para um destino protegido e versionado por data. Guarde separadamente a configuração e as identidades autorizadas. Em uma restauração, preserve as pastas atuais como cópia de segurança, volte os dados aos caminhos originais e verifique o health, o download de um original e sua trilha de auditoria. A suíte de integração testa esse procedimento com dados sintéticos.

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
