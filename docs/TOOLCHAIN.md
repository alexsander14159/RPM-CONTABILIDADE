# TOOLCHAIN.md — Auditoria e Ferramentas dos Agentes

## 1. Ambiente Base
- **Sistema Operacional:** Windows 10 (`Microsoft Windows NT 10.0.19045.0`), 12 threads
- **Node.js / npm:** `v24.19.0` / `npm 11.17.0`
- **Git:** `2.45.1.windows.1`
- **Python / uv:** `Python 3.14.6`, `uv` / `uvx` instalados
- **OpenCode CLI:** `v2.0.28` (serviço em `http://127.0.0.1:49374`)

## 2. Antigravity (Maestro Chefe)
- **MCPs configurados (`~/.gemini/config/mcp_config.json`):**
  - `context7` (`@upstash/context7-mcp`) — documentação atualizada de libs
  - `chrome-devtools` (`chrome-devtools-mcp@latest`) — inspeção e automação de navegador
  - `playwright` (`@playwright/mcp@latest`) — testes E2E e validação visual
  - `mobile-mcp` / `droidmind` — já presentes no ambiente global
- **Skills (`~/.agents/skills/` + `~/.gemini/config/skills/`):**
  - Orquestração/Qualidade: `using-superpowers`, `writing-plans`, `subagent-driven-development`, `dispatching-parallel-agents`, `using-git-worktrees`, `systematic-debugging`, `test-driven-development`, `requesting-code-review`, `receiving-code-review`, `verification-before-completion`, `finishing-a-development-branch`
  - Domínio: `typescript-advanced-types`, `node`, `supabase-postgres-best-practices`, `frontend-patterns`, `security-and-hardening`, `playwright-core`, `playwright-qa`, `impeccable`

## 3. OpenCode 01 (Backend, RPA e Banco) & OpenCode 02 (Frontend e QA)
- **Configuração (`~/.config/opencode/opencode.jsonc`):**
  - **Modelo padrão:** `opencode/deepseek-v4.1-flash-free` (validado com resposta real; fallback: `opencode/nemotron-3.5-super-vl-free`)
  - **Plugin ativo:** `superpowers@git+https://github.com/obra/superpowers.git` (`2ce8aa1`)
  - **MCPs validados (`opencode mcp list`):**
    - `context7` (`connected`)
    - `chrome-devtools` (`connected`)
    - `playwright` (`connected`)
  - **Skills compartilhadas (`~/.agents/skills/`):** Todas as skills instaladas acima ficam acessíveis sob demanda para ambos os OpenCodes.
- **Execução paralela e coordenação:**
  - Invocação não-interativa via `$null | opencode run --auto --format json --title "..."` em worktrees Git isoladas (`.worktrees/backend` na branch `feature/backend` e `.worktrees/frontend` na branch `feature/frontend`).
  - Comunicação via `docs/TASKS.md` e `docs/HANDOFF.md`.

## 4. Incompatibilidades e Alternativas Adotadas
- **Supabase MCP / Docker / Supabase CLI:** `SUPABASE_ACCESS_TOKEN`, `docker` e `supabase` CLI não estão disponíveis localmente. Alternativa: `@electric-sql/pglite` (PostgreSQL WASM local) executando `src/db/schema.sql` 100% compatível com Supabase PostgreSQL (ADR-001).
- **GitHub MCP:** `GITHUB_PERSONAL_ACCESS_TOKEN` e `gh` CLI ausentes; controle de versão executado via Git local (`main`, `develop`, `feature/backend`, `feature/frontend`).
  - `mcp_config.json` (`context7`, `chrome-devtools`, `playwright`, `serena`)
- **Serena MCP:** Validado com `uvx --python 3.12 --from git+https://github.com/oraios/serena serena start-mcp-server --context ide-assistant` (Python 3.14 do sistema falhou no build de `pyyaml==6.0.2`, resolvido via `--python 3.12`).
- **Modelos pagos (`deepseek/deepseek-chat`, `opencode/gpt-5.3-codex`, `google/gemini-3-flash-preview`):** Retornaram 402/400 na auditoria; substituídos por `opencode/deepseek-v4.1-flash-free`.
