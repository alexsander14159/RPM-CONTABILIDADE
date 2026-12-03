# Auditoria técnica do RPA Contábil

**Data** 02/12/2026 · **Veredito** necessita correções · **Nota** 22/100

## Escopo e ambiente

A branch `develop` estava em `3f0c8a1`, alinhada à referência local `origin/develop`, com edição preexistente em `docs/HANDOFF.md`. O commit `58227e8` de backend está fora de `develop`. A branch de frontend aponta para a mesma fundação, com a interface em arquivos locais sem rastreamento. A API e o teste de integração também estão em arquivos locais do worktree de backend. O teste complementar combinou cópias desses worktrees em pasta temporária, usando dependências já instaladas e dados sintéticos. Nenhum merge foi feito.

Node 24.19.0 e npm 11.17.0. `npm ls --depth=0` passou. PGlite é o modo padrão. `DATA_DIR` define o diretório, `API_PORT` define a porta, e Supabase depende de `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY`. IMAP e SMTP precisam dos respectivos parâmetros de conexão, ausentes no ambiente de QA. Apenas `.env.example` está versionado e `.env` é ignorado. A busca pontual por padrões de chaves privadas, tokens GitHub e chaves AWS em arquivos rastreados não encontrou correspondências.

## Execução e evidências

| Comando | develop | Cópia combinada |
|---|---|---|
| `npm run lint` | Falhou, diretório `tests` ausente | Falhou, 20 erros e 19 avisos |
| `npm run typecheck` | Passou sobre a estrutura parcial | Falhou, contratos de repositórios sem `list` e `update`. Checagem separada da UI também falhou em `Alert.actions` e `CreateClienteInput.ativo` |
| `npm run test` | Falhou, nenhuma suíte encontrada | **68/68** em quatro arquivos |
| `npm run test:integration` | Falhou, nenhuma suíte encontrada | Falhou na coleta, `src/pipeline` ausente. Zero cenários executados |
| `npm run build:api` | Compilou a fundação, sem gerar o executável da API | Falhou pelos mesmos erros de contrato do typecheck |
| `npm run build:web` | Falhou, `index.html` ausente | Falhou por import de `App`; passou após a correção |
| `npm run test:e2e` | Falhou com `No tests found` | Suíte ausente. Smoke avulso via Playwright e Edge executado |
| `npm run start` / `npm run db:seed` | Falharam, módulos de entrada ausentes | Seed funcional após criar `data`. API iniciada com chamada explícita de `startServer` |

- **Verificado em unitários**: classificação, extração PDF textual/XML, tratamento de PDF corrompido, validação de CPF/CNPJ, valor zero, datas e campos obrigatórios, cálculo de confiança abaixo de 90% em amostras incompletas e teto para OCR/Pix. PGlite validou inicialização do schema, deduplicação por hash no mesmo cliente, filtragem por tenant no repositório, persistência de edição manual, lançamentos, jobs, auditoria e seed idempotente.
- **Verificado em execução**: Vite e API comunicaram-se via proxy. Health retornou HTTP 200 com estado `ok`. A base populada pelo seed devolveu 2 clientes, 9 documentos e 2 jobs. A API listou 4 documentos em revisão. O Playwright abriu o dashboard e navegou para Documentos e histórico, Clientes, Logs e jobs e Configurações. A Fila de revisão foi acionada, mas a renderização da tela não ficou confirmada. A rejeição sintética retornou HTTP 200 e a leitura seguinte mostrou `rejeitado`.
- **Reprovado em execução**: upload multipart de NF-e XML retornou 400. Arquivo de documento do seed retornou 500. Exportação retornou HTTP 200 com JSON sob cabeçalho XLSX. Aprovação humana com valor zero e campos obrigatórios ausentes retornou 500, mas a leitura seguinte mostrou `aprovado_humano`. O resultado unitário dos validadores não comprova proteção na API ou no pipeline.
- **Não executado ou não confirmado**: processamento completo de upload e e-mail simulado, OCR real, deduplicação por chave lógica, entrada automática na fila, bloqueio de aprovação automática via pipeline, correção e aprovação válidas pela UI, histórico por documento, reabertura do banco após reinício, abertura de XLSX e validação de tipos/tamanho e conteúdo de uploads.

## Achados e correções

| Prioridade | Achado | Estado |
|---|---|---|
| P0 | API sem autenticação e autorização. Leitura anônima listou documentos de dois clientes e permitiu alterar estado. O detalhe consulta por ID sem escopo de tenant e o CORS permite qualquer origem. | Pendente. Exige identidade, autorização e escopo consistentes nas rotas |
| P0 | Aprovação grava o status antes de persistir o lançamento e de auditar. Um erro deixou documento inválido aprovado, com resposta HTTP 500. | Pendente. Exige validar os dados e aplicar a transição de forma atômica |
| P0 | Runtime incompleto em `develop`. API e UI desintegradas, pipeline ausente também nos worktrees inspecionados. A rota de job simula números de processamento em vez de executar o pipeline. | Pendente. Exige integração dos worktrees e implementação/recuperação do pipeline |
| P1 | Upload lê `req.file` sem middleware multipart. A rota de arquivo referencia `documentosMap` sem declaração. | Pendente. Restaurar upload seguro e acesso a arquivo com escopo de cliente depende do contrato de processamento e autorização |
| P1 | Exportação entrega JSON como arquivo Excel. | Pendente. Precisa definir linhas contábeis, período e escopo de cliente antes de gerar XLSX |
| P1 | Build, typecheck, lint e integração bloqueados na cópia combinada. O script da API precisa de uma entrada que chame `startServer`. | Pendente |
| P1 | `main.tsx` importava `App` como default, mas o módulo expõe export nomeado. | **Corrigido** em `.worktrees/frontend/src/review/src/main.tsx`. Build web passou após a alteração; Playwright confirmou a renderização. A branch de entrega ainda precisa integrar o frontend |
| P1 | `npm audit --json` apontou 9 pacotes com alertas, sendo 2 críticos (`vitest`, `tinypool`, dev), 2 altos (`nodemailer`, `zod`) e 5 moderados. Em produção, 0 críticos, 2 altos e 4 moderados. | Pendente. Atualizações exigem revisão de compatibilidade; explorabilidade não testada |
| P2 | Logger recebe exceções completas, com potencial de registrar conteúdo sensível. Métricas fixam aprovados humanos em zero. Seed em pasta limpa exige criar o diretório pai. | Pendentes. Nenhum vazamento em logs foi confirmado com o material sintético |

## Comandos locais

Após integrar os componentes e corrigir a entrada da API, os scripts de desenvolvimento previstos são `New-Item -ItemType Directory -Force data`, `npm run db:seed` e `npm run dev`. O smoke que funcionou na cópia combinada usou `DB_MODE=local`, `DATA_DIR=./data/pglite`, portas alternativas e `npm run dev:web` com proxy para a API. A API foi iniciada com `node --import tsx --input-type=module -e "import {startServer} from './src/api/server.ts'; import {loadConfig} from './src/config.ts'; await startServer(loadConfig())"` a partir da cópia combinada. A configuração padrão usa API 3001 e Vite 5173.

## Nota

22/100. Componentes unitários **12/15**, execução e integração **5/25**, fluxo contábil **3/35**, segurança **2/25**. Crédito parcial para componentes e comportamentos observados no ambiente combinado. A ausência do fluxo completo, a autorização ausente e a inconsistência de aprovação bloqueiam a entrega.

Consumo de tokens indisponível pela ferramenta nesta sessão.

### Correções pontuais após a auditoria

- Backend: `src/db/client.ts` cria o diretório do PGlite, implementa a atualização de clientes no adaptador Supabase e remove a assinatura global de auditoria sem implementação ou consumidores.
- Frontend: `src/review/src/App.tsx` usa a prop correta de `Alert`; `src/review/src/api.ts` aceita a alteração de `ativo` no contrato de atualização.
- Na cópia combinada, passaram `npm run typecheck`, `npm run build`, `npm run test` (68/68) e `npm run db:seed` em caminho inexistente. Lint segue com 20 erros e 19 avisos. Supabase remoto não foi exercitado.
- Alterações feitas nos worktrees de origem. Continuam pendentes a integração em `develop`, o pipeline, a autorização entre clientes e a aprovação atômica. Veredito mantido.


### Reavaliação após correções

**Nota estimada na cópia combinada: 30/100.** Unitários 12/15, execução e integração 13/25, fluxo contábil 3/35, segurança 2/25. A execução ganhou 8 pontos após comprovar typecheck, builds, seed em diretório novo, entrada da API e health do PGlite. A nota original de 22/100 registra a auditoria inicial.

- `src/api/server.ts` passou a iniciar pelo comando padrão e escuta em 127.0.0.1. `src/review/vite.config.ts` usa o mesmo endereço no proxy.
- O ESLint do frontend passou após ajustes em `hooks.ts` e `Dashboard.tsx`. O lint completo ainda acusa 17 erros e 19 avisos na API.
- Verificado na cópia combinada: build da API e do frontend, typecheck e `npm run start` com health HTTP 200 e PGlite saudável. Mudanças permanecem nos worktrees. Veredito mantido por falta de pipeline, autorização e aprovação atômica.


## Reavaliação integrada — 80/100

**Veredito atualizado: pronto para demonstração local com dados sintéticos.** Unitários **15/15**, execução e integração **22/25**, fluxo contábil **27/35**, segurança **16/25**. As notas 22 e 30 registram os estados anteriores. Os componentes agora estão reunidos na árvore de trabalho de `develop`.

| Verificação | Resultado final |
|---|---|
| `npm run lint` e `npm run typecheck` | Aprovados |
| `npm run test` | 68/68 unitários |
| `npm run test:integration` | 9/9. A execução concorrente inicial excedeu o limite de 10 s no preparo do PGlite. O limite do preparo passou para 30 s e a repetição isolada passou com as mesmas asserções |
| `npm run build` | Builds da API e do frontend aprovados. Vite registrou um aviso de tamanho de bundle |
| `npm run start` | API compilada escutou em 127.0.0.1 e devolveu health HTTP 200 |
| `npm run test:e2e` | 1/1 no Chromium. Login, upload PDF, confiança abaixo de 90%, correção na fila, aprovação, auditoria e download XLSX. Planilha reaberta com um lançamento de 15.000 centavos |

- **P0 resolvidos para uso local:** pipeline ligado ao upload, autenticação Bearer, isolamento por cliente e transação de revisão. A API recusou leitura anônima (401), consulta explícita a outro cliente (403), acesso por ID a documento de outro cliente (404) e aprovação com valor zero (400). A leitura após a aprovação inválida manteve o status de revisão. O histórico e o XLSX refletiram a aprovação válida.
- **P1 resolvidos:** upload multipart, leitura autenticada do original, XLSX válido e triagem por pasta. O E2E processou uma NF-e sintética pela pasta de outro cliente com token de operador e confirmou o isolamento na exportação. Os testes de integração cobrem SHA-256, regras críticas e arquivos que exigem revisão. A chave lógica foi implementada para emitente fiscal, número e valor, com serialização no processo local.
- **Pendências para piloto:** OCR real de PDF escaneado, conexão IMAP, autorização com identidade individual, atualização das dependências sinalizadas na auditoria inicial e validação do ambiente de implantação. O adaptador de revisão da API usa PGlite. Os scripts legados `job:daily`, `job:poc` e `job:heartbeat` ainda carecem de implementações.
- Execução local documentada em `README.md` e `.env.example`. Os testes usaram apenas fixtures e armazenamento temporário. Consumo de tokens indisponível nesta sessão.


## Reavaliação do painel e da revisão — 84/100

**Veredito: pronto para demonstração local com dados sintéticos.** Unitários **15/15**, execução e integração **24/25**, fluxo contábil **29/35** e segurança **16/25**. A diferença em relação a 80/100 cobre a navegação responsiva, o painel ligado ao histórico do banco, os registros de revisão e o tratamento de OCR no pipeline.

- Painel: barra lateral não sobrepõe conteúdo, fila e documentos recentes estão acessíveis na primeira tela, atividade diária vem do banco e a exportação mantém filtro por competência. Formulário de revisão responsivo com regras críticas compartilhadas e observações persistidas no histórico.
- Navegador: inspeção em 390 e 1440 px no painel e na revisão. Navegação automatizada também cobriu Clientes, Documentos, Jobs e Configurações. E2E reforçado com menu móvel, Escape, foco, isolamento e conteúdo do XLSX.
- Verificação: lint, typecheck e build passaram, com bundle JS de 248 kB do build Vite. Unitários 68/68, integração 10/10 e E2E 1/1. Os 12 testes de banco foram repetidos após o ajuste de auditoria.
- OCR: o adaptador opcional chama um renderizador local e Tesseract com modelo em disco. O teste injeta o resultado do OCR e confirma extração com revisão obrigatória. A leitura de imagem com binário e modelo reais ainda precisa ser validada no ambiente do piloto.
- Pendências para 100/100: comprovação de OCR real, integração IMAP, identidade e revogação por usuário, tratamento dos alertas de dependências e validação de implantação e recuperação. O OmO segue desabilitado somente no Codex.


## Aceite local — 100/100

**Veredito: pronto para demonstração e homologação local com PGlite.** As notas 22, 30, 80 e 84 ficam registradas como avaliações anteriores. A matriz de aceite local usa dados sintéticos e as mesmas quatro áreas. A implantação em ambiente de cliente precisa de homologação própria.

| Área | Pontuação local | Evidência |
|---|---:|---|
| Unitários | 15/15 | 68/68. Extratores repetidos após a correção de rótulos sem acento |
| Execução e integração | 25/25 | Lint, typecheck, build, 13/13 integrações e 1/1 E2E. Distribuição sem a pasta src iniciou com PGlite e serviu a interface. CLI de triagem, heartbeat e classificação passaram |
| Fluxo contábil | 35/35 | OCR de PDF somente com imagem via Poppler e Tesseract local extraiu 15.000 centavos e exigiu revisão. IMAP TLS local processou uma NF-e. E2E verificou upload, deduplicação, rejeição, correção, aprovação e Excel. Teste restaurou banco, original e histórico |
| Segurança local | 25/25 | Identidades individuais, revogação sem reinício, permissões e isolamento verificados. Arquivo inválido recusado. Auditoria npm retornou zero vulnerabilidades conhecidas |

- O servidor de validação usa dados e token sintéticos, com OCR habilitado em uma cópia temporária compilada. Nenhuma conta IMAP externa, infraestrutura de produção ou política organizacional foi testada. A janela IMAP atual é de até 100 mensagens dos últimos 30 dias; confirme a adequação ao volume durante a homologação.
- Configuração, teste, backup e restauração estão no README. O OmO permanece desativado apenas no Codex.
