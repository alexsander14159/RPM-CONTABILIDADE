import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { AppConfig } from '../config.js';
import type {
  AuditLog,
  Cliente,
  CreateClienteInput,
  Documento,
  DocumentoDetalhe,
  DocumentOrigin,
  DocumentStatus,
  DocumentType,
  Extracao,
  JobRun,
  JobStatus,
  JobType,
  Lancamento,
  LancamentoDados,
  TextSource,
} from '../types.js';

/**
 * Adaptador de banco de dados.
 *
 * - `local` (padrão): PostgreSQL embarcado via PGlite, persistido em `config.dataDir`.
 *   O schema (`src/db/schema.sql`) é aplicado automaticamente na primeira operação.
 * - `supabase`: PostgreSQL remoto acessado via `@supabase/supabase-js` com a
 *   service role key (nunca exposta ao frontend).
 *
 * Toda operação que envolve documentos aceita `clienteId` opcional e, quando
 * informado, atua como filtro de isolamento multi-tenant. Nenhum helper retorna
 * dados de um cliente diferente do informado.
 */

export class DuplicateDocumentoError extends Error {
  constructor(
    public readonly clienteId: string,
    public readonly hash: string,
  ) {
    super('Documento já ingerido para este cliente (hash duplicado)');
    this.name = 'DuplicateDocumentoError';
  }
}

export type CreateClienteParams = CreateClienteInput & { id?: string; ativo?: boolean };

export interface UpdateClientePatch {
  nome?: string;
  cnpj_cpf?: string | null;
  email_padrao?: string;
  template_excel?: string;
  ativo?: boolean;
}

export interface CreateDocumentoInput {
  id?: string;
  clienteId: string;
  tipo: DocumentType;
  origem: DocumentOrigin;
  origemTexto: TextSource;
  nomeArquivo: string;
  arquivoPath: string;
  hash: string;
  recebidoEm?: string;
  status?: DocumentStatus;
  confiancaGeral?: number;
  motivoRevisao?: string | null;
  erroMensagem?: string | null;
}

export interface DocumentoFiltros {
  clienteId?: string;
  status?: DocumentStatus;
  tipo?: DocumentType;
  limit?: number;
  offset?: number;
}

export interface UpdateDocumentoPatch {
  tipo?: DocumentType;
  origemTexto?: TextSource;
  status?: DocumentStatus;
  confiancaGeral?: number;
  motivoRevisao?: string | null;
  erroMensagem?: string | null;
  arquivoPath?: string;
}

export interface CreateExtracaoInput {
  campo: string;
  valor: string | null;
  confianca: number;
  editadoManualmente?: boolean;
}

export interface CreateLancamentoInput {
  id?: string;
  documentoId: string;
  clienteId: string;
  dados: LancamentoDados;
  aprovadoPor?: string | null;
  aprovadoEm?: string | null;
}

export interface CreateJobInput {
  id?: string;
  tipo: JobType;
  iniciadoEm?: string;
  finalizadoEm?: string | null;
  status?: JobStatus;
  qtdOk?: number;
  qtdRevisao?: number;
  qtdErro?: number;
  detalhes?: string | null;
}

export interface FinishJobInput {
  status: Extract<JobStatus, 'completed' | 'failed'>;
  qtdOk: number;
  qtdRevisao: number;
  qtdErro: number;
  detalhes?: string | null;
  finalizadoEm?: string;
}

export interface CreateAuditLogInput {
  id?: string;
  clienteId?: string | null;
  documentoId?: string | null;
  acao: string;
  ator: string;
  detalhes?: Record<string, unknown>;
  criadoEm?: string;
}

export interface ClientesRepo {
  create(input: CreateClienteParams): Promise<Cliente>;
  list(): Promise<Cliente[]>;
  findById(id: string): Promise<Cliente | null>;
  findByEmail(email: string): Promise<Cliente | null>;
  update(id: string, patch: UpdateClientePatch): Promise<Cliente | null>;
}

export interface DocumentosRepo {
  create(input: CreateDocumentoInput): Promise<Documento>;
  findById(id: string, clienteId?: string): Promise<Documento | null>;
  findByHash(clienteId: string, hash: string): Promise<Documento | null>;
  list(filtros?: DocumentoFiltros): Promise<Documento[]>;
  update(id: string, patch: UpdateDocumentoPatch, clienteId?: string): Promise<Documento | null>;
  detail(id: string, clienteId?: string): Promise<DocumentoDetalhe | null>;
}

export interface ExtracoesRepo {
  save(documentoId: string, items: CreateExtracaoInput[], clienteId?: string): Promise<Extracao[]>;
  listByDocumento(documentoId: string, clienteId?: string): Promise<Extracao[]>;
  updateValor(id: string, valor: string | null, confianca?: number): Promise<Extracao | null>;
}

export interface LancamentosRepo {
  create(input: CreateLancamentoInput): Promise<Lancamento>;
  findByDocumento(documentoId: string, clienteId?: string): Promise<Lancamento | null>;
  listByCliente(clienteId: string, limit?: number): Promise<Lancamento[]>;
  approve(documentoId: string, aprovadoPor: string, aprovadoEm?: string): Promise<Lancamento | null>;
}

export interface JobsRepo {
  create(input: CreateJobInput): Promise<JobRun>;
  finish(id: string, input: FinishJobInput): Promise<JobRun | null>;
  findById(id: string): Promise<JobRun | null>;
  list(limit?: number): Promise<JobRun[]>;
}

export interface AuditLogsRepo {
  create(input: CreateAuditLogInput): Promise<AuditLog>;
  listByDocumento(documentoId: string, clienteId?: string): Promise<AuditLog[]>;
  listByCliente(clienteId: string, limit?: number): Promise<AuditLog[]>;
}

export interface DbClient {
  readonly mode: 'local' | 'supabase';
  init(): Promise<void>;
  close(): Promise<void>;
  healthCheck(): Promise<boolean>;
  clientes: ClientesRepo;
  documentos: DocumentosRepo;
  extracoes: ExtracoesRepo;
  lancamentos: LancamentosRepo;
  jobs: JobsRepo;
  auditLogs: AuditLogsRepo;
}

/* ------------------------------------------------------------------ */
/* Helpers de mapeamento (snake_case do banco -> camelCase dos tipos)  */
/* ------------------------------------------------------------------ */

type Row = Record<string, unknown>;

function asString(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function asNumber(value: unknown, fallback = 0): number {
  if (value === null || value === undefined) return fallback;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function asBoolean(value: unknown): boolean {
  return value === true || value === 'true' || value === 1 || value === '1';
}

function toIso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  return String(value ?? '');
}

function mapCliente(row: Row): Cliente {
  return {
    id: String(row.id),
    nome: String(row.nome),
    cnpj_cpf: asString(row.cnpj_cpf),
    email_padrao: String(row.email_padrao),
    template_excel: String(row.template_excel ?? 'padrao_cg_v1'),
    ativo: asBoolean(row.ativo),
    criado_em: toIso(row.criado_em),
  };
}

function mapDocumento(row: Row): Documento {
  return {
    id: String(row.id),
    cliente_id: String(row.cliente_id),
    ...(row.cliente_nome ? { cliente_nome: String(row.cliente_nome) } : {}),
    tipo: String(row.tipo) as DocumentType,
    origem: String(row.origem) as DocumentOrigin,
    origem_texto: String(row.origem_texto) as TextSource,
    nome_arquivo: String(row.nome_arquivo),
    arquivo_path: String(row.arquivo_path),
    hash: String(row.hash),
    recebido_em: toIso(row.recebido_em),
    status: String(row.status) as DocumentStatus,
    confianca_geral: asNumber(row.confianca_geral),
    motivo_revisao: asString(row.motivo_revisao),
    erro_mensagem: asString(row.erro_mensagem),
  };
}

function mapExtracao(row: Row): Extracao {
  return {
    id: String(row.id),
    documento_id: String(row.documento_id),
    campo: String(row.campo),
    valor: asString(row.valor),
    confianca: asNumber(row.confianca),
    editado_manualmente: asBoolean(row.editado_manualmente),
  };
}

function mapLancamento(row: Row): Lancamento {
  const dados = typeof row.dados === 'string' ? (JSON.parse(row.dados) as LancamentoDados) : (row.dados as LancamentoDados);
  return {
    id: String(row.id),
    documento_id: String(row.documento_id),
    cliente_id: String(row.cliente_id),
    dados,
    aprovado_por: asString(row.aprovado_por),
    aprovado_em: asString(row.aprovado_em),
  };
}

function mapJob(row: Row): JobRun {
  return {
    id: String(row.id),
    tipo: String(row.tipo) as JobType,
    iniciado_em: toIso(row.iniciado_em),
    finalizado_em: row.finalizado_em ? toIso(row.finalizado_em) : null,
    status: String(row.status) as JobStatus,
    qtd_ok: asNumber(row.qtd_ok),
    qtd_revisao: asNumber(row.qtd_revisao),
    qtd_erro: asNumber(row.qtd_erro),
    detalhes: asString(row.detalhes),
  };
}

function mapAuditLog(row: Row): AuditLog {
  const detalhes =
    typeof row.detalhes === 'string' ? (JSON.parse(row.detalhes) as Record<string, unknown>) : ((row.detalhes as Record<string, unknown>) ?? {});
  return {
    id: String(row.id),
    cliente_id: asString(row.cliente_id),
    documento_id: asString(row.documento_id),
    acao: String(row.acao),
    ator: String(row.ator),
    detalhes,
    criado_em: toIso(row.criado_em),
  };
}

/* ------------------------------------------------------------------ */
/* Local: PGlite                                                       */
/* ------------------------------------------------------------------ */

function resolveSchemaPath(): string {
  const candidates: string[] = [
    fileURLToPath(new URL('./schema.sql', import.meta.url)),
    path.resolve(process.cwd(), 'src/db/schema.sql'),
    path.resolve(process.cwd(), 'dist/db/schema.sql'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error('schema.sql não encontrado — verifique a instalação do projeto');
}

/**
 * O PGlite não embarca a extensão pgcrypto, mas o PostgreSQL 16 já fornece
 * `gen_random_uuid()` nativamente. Removemos apenas o comando de extensão,
 * preservando todo o restante do schema compartilhado com o Supabase.
 */
export function prepareLocalSchema(schemaSql: string): string {
  return schemaSql.replace(/CREATE\s+EXTENSION[^;]*;/gi, '');
}

export class LocalDb implements DbClient {
  readonly mode = 'local' as const;
  private db: PGlite | null = null;
  private initPromise: Promise<void> | null = null;

  constructor(private readonly dataDir: string) {}

  async init(): Promise<void> {
    if (!this.initPromise) {
      this.initPromise = this.doInit().catch((error: unknown) => {
        this.initPromise = null;
        throw error;
      });
    }
    await this.initPromise;
  }

  private async doInit(): Promise<void> {
    const schemaSql = prepareLocalSchema(fs.readFileSync(resolveSchemaPath(), 'utf8'));
    if (this.dataDir !== 'memory://') fs.mkdirSync(this.dataDir, { recursive: true });
    const db = new PGlite(this.dataDir === 'memory://' ? undefined : this.dataDir);
    await db.waitReady;
    await db.exec(schemaSql);
    this.db = db;
  }

  private async q<T = Row>(sql: string, params: unknown[] = []): Promise<T[]> {
    await this.init();
    const db = this.db;
    if (!db) throw new Error('Banco local não inicializado');
    const result = await db.query<T>(sql, params);
    return result.rows;
  }

  async close(): Promise<void> {
    if (this.db) {
      await this.db.close();
      this.db = null;
      this.initPromise = null;
    }
  }

  async healthCheck(): Promise<boolean> {
    try {
      const rows = await this.q<{ ok: number }>('SELECT 1 AS ok');
      return rows[0]?.ok === 1;
    } catch {
      return false;
    }
  }

  async revisarDocumento(input: {
    id: string;
    clienteId: string;
    ator: string;
    decisao: { dados: LancamentoDados; observacoes?: string } | { motivo: string };
  }): Promise<boolean> {
    const aprovacao = 'dados' in input.decisao;
    const rows = await this.q(
      `WITH revisado AS (
         UPDATE documentos
         SET status = $3, motivo_revisao = $4, erro_mensagem = NULL
         WHERE id = $1 AND cliente_id = $2 AND status IN ('pendente', 'aguardando_revisao')
         RETURNING id, cliente_id
       ), aprovado AS (
         INSERT INTO lancamentos (documento_id, cliente_id, dados, aprovado_por, aprovado_em)
         SELECT id, cliente_id, $5::jsonb, $6, NOW() FROM revisado WHERE $3 = 'aprovado_humano'
         ON CONFLICT (documento_id) DO UPDATE
         SET dados = EXCLUDED.dados, aprovado_por = EXCLUDED.aprovado_por, aprovado_em = EXCLUDED.aprovado_em
       )
       INSERT INTO audit_logs (cliente_id, documento_id, acao, ator, detalhes)
       SELECT cliente_id, id, $3, $6, $7::jsonb FROM revisado RETURNING id`,
      [
        input.id, input.clienteId, aprovacao ? 'aprovado_humano' : 'rejeitado',
        'motivo' in input.decisao ? input.decisao.motivo : null,
        'dados' in input.decisao ? JSON.stringify(input.decisao.dados) : null,
        input.ator,
        JSON.stringify('motivo' in input.decisao ? { motivo: input.decisao.motivo } :
          input.decisao.observacoes ? { observacoes: input.decisao.observacoes } : {}),
      ],
    );
    return rows.length === 1;
  }

  readonly clientes: ClientesRepo = {
    create: async (input) => {
      const rows = await this.q(
        `INSERT INTO clientes (id, nome, cnpj_cpf, email_padrao, template_excel, ativo)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *`,
        [
          input.id ?? randomUUID(),
          input.nome,
          input.cnpj_cpf ?? null,
          input.email_padrao,
          input.template_excel ?? 'padrao_cg_v1',
          input.ativo ?? true,
        ],
      );
      return mapCliente(rows[0] as Row);
    },
    list: async () => {
      const rows = await this.q('SELECT * FROM clientes ORDER BY nome');
      return rows.map(mapCliente);
    },
    findById: async (id) => {
      const rows = await this.q('SELECT * FROM clientes WHERE id = $1', [id]);
      return rows[0] ? mapCliente(rows[0]) : null;
    },
    findByEmail: async (email) => {
      const rows = await this.q('SELECT * FROM clientes WHERE LOWER(email_padrao) = LOWER($1) LIMIT 1', [email]);
      return rows[0] ? mapCliente(rows[0]) : null;
    },
    update: async (id, patch) => {
      const atual = await this.clientes.findById(id);
      if (!atual) return null;
      const rows = await this.q(
        `UPDATE clientes
            SET nome = $1, cnpj_cpf = $2, email_padrao = $3, template_excel = $4, ativo = $5
          WHERE id = $6
          RETURNING *`,
        [
          patch.nome ?? atual.nome,
          patch.cnpj_cpf === undefined ? atual.cnpj_cpf : patch.cnpj_cpf,
          patch.email_padrao ?? atual.email_padrao,
          patch.template_excel ?? atual.template_excel,
          patch.ativo ?? atual.ativo,
          id,
        ],
      );
      return rows[0] ? mapCliente(rows[0]) : null;
    },
  };

  readonly documentos: DocumentosRepo = {
    create: async (input) => {
      try {
        const rows = await this.q(
          `INSERT INTO documentos
             (id, cliente_id, tipo, origem, origem_texto, nome_arquivo, arquivo_path, hash,
              recebido_em, status, confianca_geral, motivo_revisao, erro_mensagem)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, COALESCE($9::timestamptz, NOW()), $10, $11, $12, $13)
           RETURNING *`,
          [
            input.id ?? randomUUID(),
            input.clienteId,
            input.tipo,
            input.origem,
            input.origemTexto,
            input.nomeArquivo,
            input.arquivoPath,
            input.hash,
            input.recebidoEm ?? null,
            input.status ?? 'pendente',
            input.confiancaGeral ?? 0,
            input.motivoRevisao ?? null,
            input.erroMensagem ?? null,
          ],
        );
        return mapDocumento(rows[0] as Row);
      } catch (error) {
        if (isUniqueViolation(error)) throw new DuplicateDocumentoError(input.clienteId, input.hash);
        throw error;
      }
    },
    findById: async (id, clienteId) => {
      const rows = await this.q(
        `SELECT d.*, c.nome AS cliente_nome FROM documentos d
          JOIN clientes c ON c.id = d.cliente_id
          WHERE d.id = $1 AND ($2::uuid IS NULL OR d.cliente_id = $2)`,
        [id, clienteId ?? null],
      );
      return rows[0] ? mapDocumento(rows[0]) : null;
    },
    findByHash: async (clienteId, hash) => {
      const rows = await this.q('SELECT * FROM documentos WHERE cliente_id = $1 AND hash = $2 LIMIT 1', [clienteId, hash]);
      return rows[0] ? mapDocumento(rows[0]) : null;
    },
    list: async (filtros = {}) => {
      const limit = clampLimit(filtros.limit);
      const offset = Math.max(0, filtros.offset ?? 0);
      const rows = await this.q(
        `SELECT d.*, c.nome AS cliente_nome
           FROM documentos d
           JOIN clientes c ON c.id = d.cliente_id
          WHERE ($1::uuid IS NULL OR d.cliente_id = $1)
            AND ($2::text IS NULL OR d.status = $2)
            AND ($3::text IS NULL OR d.tipo = $3)
          ORDER BY d.recebido_em DESC, d.id DESC
          LIMIT $4 OFFSET $5`,
        [filtros.clienteId ?? null, filtros.status ?? null, filtros.tipo ?? null, limit, offset],
      );
      return rows.map(mapDocumento);
    },
    update: async (id, patch, clienteId) => {
      const atual = await this.documentos.findById(id, clienteId);
      if (!atual) return null;
      const next = {
        tipo: patch.tipo ?? atual.tipo,
        origemTexto: patch.origemTexto ?? atual.origem_texto,
        status: patch.status ?? atual.status,
        confiancaGeral: patch.confiancaGeral ?? atual.confianca_geral,
        motivoRevisao: patch.motivoRevisao === undefined ? atual.motivo_revisao : patch.motivoRevisao,
        erroMensagem: patch.erroMensagem === undefined ? atual.erro_mensagem : patch.erroMensagem,
        arquivoPath: patch.arquivoPath ?? atual.arquivo_path,
      };
      const rows = await this.q(
        `UPDATE documentos
            SET tipo = $1, origem_texto = $2, status = $3, confianca_geral = $4,
                motivo_revisao = $5, erro_mensagem = $6, arquivo_path = $7
          WHERE id = $8 AND ($9::uuid IS NULL OR cliente_id = $9)
          RETURNING *`,
        [
          next.tipo,
          next.origemTexto,
          next.status,
          next.confiancaGeral,
          next.motivoRevisao,
          next.erroMensagem,
          next.arquivoPath,
          id,
          clienteId ?? null,
        ],
      );
      return rows[0] ? mapDocumento(rows[0]) : null;
    },
    detail: async (id, clienteId) => {
      const documento = await this.documentos.findById(id, clienteId);
      if (!documento) return null;
      const [extracoes, lancamento, historico] = await Promise.all([
        this.extracoes.listByDocumento(id, clienteId),
        this.lancamentos.findByDocumento(id, clienteId),
        this.auditLogs.listByDocumento(id, clienteId),
      ]);
      return { documento, extracoes, lancamento, historico };
    },
  };

  readonly extracoes: ExtracoesRepo = {
    save: async (documentoId, items, clienteId) => {
      const documento = await this.documentos.findById(documentoId, clienteId);
      if (!documento) throw new Error('Documento não encontrado para o cliente informado');
      const existentes = await this.extracoes.listByDocumento(documentoId, clienteId);
      const manuais = new Set(existentes.filter((e) => e.editado_manualmente).map((e) => e.campo));
      for (const item of items) {
        // Campos corrigidos manualmente nunca são sobrescritos pelo robô.
        if (manuais.has(item.campo)) continue;
        await this.q(
          `INSERT INTO extracoes (documento_id, campo, valor, confianca, editado_manualmente)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (documento_id, campo)
           DO UPDATE SET valor = EXCLUDED.valor,
                         confianca = EXCLUDED.confianca,
                         editado_manualmente = extracoes.editado_manualmente OR EXCLUDED.editado_manualmente`,
          [documentoId, item.campo, item.valor, item.confianca, item.editadoManualmente ?? false],
        );
      }
      return this.extracoes.listByDocumento(documentoId, clienteId);
    },
    listByDocumento: async (documentoId, clienteId) => {
      const rows = await this.q(
        `SELECT e.*
           FROM extracoes e
           JOIN documentos d ON d.id = e.documento_id
          WHERE e.documento_id = $1 AND ($2::uuid IS NULL OR d.cliente_id = $2)
          ORDER BY e.campo`,
        [documentoId, clienteId ?? null],
      );
      return rows.map(mapExtracao);
    },
    updateValor: async (id, valor, confianca) => {
      const rows = await this.q(
        `UPDATE extracoes
            SET valor = $1, confianca = COALESCE($2, confianca), editado_manualmente = TRUE
          WHERE id = $3
          RETURNING *`,
        [valor, confianca ?? null, id],
      );
      return rows[0] ? mapExtracao(rows[0]) : null;
    },
  };

  readonly lancamentos: LancamentosRepo = {
    create: async (input) => {
      const rows = await this.q(
        `INSERT INTO lancamentos (id, documento_id, cliente_id, dados, aprovado_por, aprovado_em)
         VALUES ($1, $2, $3, $4::jsonb, $5, $6)
         ON CONFLICT (documento_id)
         DO UPDATE SET dados = EXCLUDED.dados,
                       cliente_id = EXCLUDED.cliente_id,
                       aprovado_por = COALESCE(EXCLUDED.aprovado_por, lancamentos.aprovado_por),
                       aprovado_em = COALESCE(EXCLUDED.aprovado_em, lancamentos.aprovado_em)
         RETURNING *`,
        [
          input.id ?? randomUUID(),
          input.documentoId,
          input.clienteId,
          JSON.stringify(input.dados),
          input.aprovadoPor ?? null,
          input.aprovadoEm ?? null,
        ],
      );
      return mapLancamento(rows[0] as Row);
    },
    findByDocumento: async (documentoId, clienteId) => {
      const rows = await this.q(
        `SELECT l.*
           FROM lancamentos l
           JOIN documentos d ON d.id = l.documento_id
          WHERE l.documento_id = $1 AND ($2::uuid IS NULL OR d.cliente_id = $2)`,
        [documentoId, clienteId ?? null],
      );
      return rows[0] ? mapLancamento(rows[0]) : null;
    },
    listByCliente: async (clienteId, limit) => {
      const rows = await this.q(
        `SELECT * FROM lancamentos WHERE cliente_id = $1 ORDER BY aprovado_em DESC NULLS LAST LIMIT $2`,
        [clienteId, clampLimit(limit)],
      );
      return rows.map(mapLancamento);
    },
    approve: async (documentoId, aprovadoPor, aprovadoEm) => {
      const rows = await this.q(
        `UPDATE lancamentos SET aprovado_por = $1, aprovado_em = COALESCE($2::timestamptz, NOW())
          WHERE documento_id = $3 RETURNING *`,
        [aprovadoPor, aprovadoEm ?? null, documentoId],
      );
      return rows[0] ? mapLancamento(rows[0]) : null;
    },
  };

  readonly jobs: JobsRepo = {
    create: async (input) => {
      const id = input.id ?? randomUUID();
      await this.q(
        `INSERT INTO jobs (id, tipo, iniciado_em, finalizado_em, status, qtd_ok, qtd_revisao, qtd_erro, detalhes)
         VALUES ($1, $2, COALESCE($3::timestamptz, NOW()), $4, $5, $6, $7, $8, $9)
         ON CONFLICT (id) DO NOTHING`,
        [
          id,
          input.tipo,
          input.iniciadoEm ?? null,
          input.finalizadoEm ?? null,
          input.status ?? 'running',
          input.qtdOk ?? 0,
          input.qtdRevisao ?? 0,
          input.qtdErro ?? 0,
          input.detalhes ?? null,
        ],
      );
      const criado = await this.jobs.findById(id);
      if (!criado) throw new Error('Falha ao criar job');
      return criado;
    },
    finish: async (id, input) => {
      const rows = await this.q(
        `UPDATE jobs
            SET status = $1, qtd_ok = $2, qtd_revisao = $3, qtd_erro = $4,
                detalhes = $5, finalizado_em = COALESCE($6::timestamptz, NOW())
          WHERE id = $7
          RETURNING *`,
        [input.status, input.qtdOk, input.qtdRevisao, input.qtdErro, input.detalhes ?? null, input.finalizadoEm ?? null, id],
      );
      return rows[0] ? mapJob(rows[0]) : null;
    },
    findById: async (id) => {
      const rows = await this.q('SELECT * FROM jobs WHERE id = $1', [id]);
      return rows[0] ? mapJob(rows[0]) : null;
    },
    list: async (limit) => {
      const rows = await this.q('SELECT * FROM jobs ORDER BY iniciado_em DESC LIMIT $1', [clampLimit(limit)]);
      return rows.map(mapJob);
    },
  };

  readonly auditLogs: AuditLogsRepo = {
    create: async (input) => {
      const rows = await this.q(
        `INSERT INTO audit_logs (id, cliente_id, documento_id, acao, ator, detalhes, criado_em)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, COALESCE($7::timestamptz, NOW()))
         RETURNING *`,
        [
          input.id ?? randomUUID(),
          input.clienteId ?? null,
          input.documentoId ?? null,
          input.acao,
          input.ator,
          JSON.stringify(input.detalhes ?? {}),
          input.criadoEm ?? null,
        ],
      );
      return mapAuditLog(rows[0] as Row);
    },
    listByDocumento: async (documentoId, clienteId) => {
      const rows = await this.q(
        `SELECT a.*
           FROM audit_logs a
           JOIN documentos d ON d.id = a.documento_id
          WHERE a.documento_id = $1 AND ($2::uuid IS NULL OR d.cliente_id = $2)
          ORDER BY a.criado_em DESC`,
        [documentoId, clienteId ?? null],
      );
      return rows.map(mapAuditLog);
    },
    listByCliente: async (clienteId, limit) => {
      const rows = await this.q(
        'SELECT * FROM audit_logs WHERE cliente_id = $1 ORDER BY criado_em DESC LIMIT $2',
        [clienteId, clampLimit(limit)],
      );
      return rows.map(mapAuditLog);
    },
  };
}

/* ------------------------------------------------------------------ */
/* Remoto: Supabase PostgreSQL                                         */
/* ------------------------------------------------------------------ */

export class SupabaseDb implements DbClient {
  readonly mode = 'supabase' as const;
  private readonly supabase: SupabaseClient;
  private initialized = false;

  constructor(
    url: string,
    serviceRoleKey: string,
  ) {
    if (!url || !serviceRoleKey) {
      throw new Error('SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY são obrigatórios no modo supabase');
    }
    this.supabase = createClient(url, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  async init(): Promise<void> {
    // O schema é gerenciado no Supabase (aplicado pelo Maestro via SQL editor/CLI).
    if (!this.initialized) {
      const { error } = await this.supabase.from('clientes').select('id', { count: 'exact', head: true });
      if (error) throw new Error(`Falha ao conectar no Supabase: ${error.message}`);
      this.initialized = true;
    }
  }

  async close(): Promise<void> {
    // Cliente HTTP stateless; nada a encerrar.
  }

  async healthCheck(): Promise<boolean> {
    try {
      await this.init();
      return true;
    } catch {
      return false;
    }
  }

  private async run<T>(builder: PromiseLike<{ data: T | null; error: { message: string; code?: string } | null }>): Promise<T> {
    const { data, error } = await builder;
    if (error) {
      if (error.code === '23505') throw new Error('Registro duplicado');
      throw new Error(`Erro no banco remoto: ${error.message}`);
    }
    return data as T;
  }

  readonly clientes: ClientesRepo = {
    create: async (input) => {
      const row = await this.run<Row>(
        this.supabase
          .from('clientes')
          .insert({
            ...(input.id ? { id: input.id } : {}),
            nome: input.nome,
            cnpj_cpf: input.cnpj_cpf ?? null,
            email_padrao: input.email_padrao,
            template_excel: input.template_excel ?? 'padrao_cg_v1',
            ativo: input.ativo ?? true,
          })
          .select('*')
          .single(),
      );
      return mapCliente(row);
    },
    list: async () => {
      const rows = await this.run<Row[]>(this.supabase.from('clientes').select('*').order('nome'));
      return rows.map(mapCliente);
    },
    findById: async (id) => {
      const { data, error } = await this.supabase.from('clientes').select('*').eq('id', id).maybeSingle();
      if (error) throw new Error(`Erro no banco remoto: ${error.message}`);
      return data ? mapCliente(data as Row) : null;
    },
    findByEmail: async (email) => {
      const { data, error } = await this.supabase
        .from('clientes')
        .select('*')
        .ilike('email_padrao', email)
        .limit(1)
        .maybeSingle();
      if (error) throw new Error(`Erro no banco remoto: ${error.message}`);
      return data ? mapCliente(data as Row) : null;
    },
    update: async (id, patch) => {
      const { data, error } = await this.supabase
        .from('clientes')
        .update(patch)
        .eq('id', id)
        .select('*')
        .maybeSingle();
      if (error) throw new Error(`Erro no banco remoto: ${error.message}`);
      return data ? mapCliente(data as Row) : null;
    },
  };

  readonly documentos: DocumentosRepo = {
    create: async (input) => {
      const { data, error } = await this.supabase
        .from('documentos')
        .insert({
          ...(input.id ? { id: input.id } : {}),
          cliente_id: input.clienteId,
          tipo: input.tipo,
          origem: input.origem,
          origem_texto: input.origemTexto,
          nome_arquivo: input.nomeArquivo,
          arquivo_path: input.arquivoPath,
          hash: input.hash,
          ...(input.recebidoEm ? { recebido_em: input.recebidoEm } : {}),
          status: input.status ?? 'pendente',
          confianca_geral: input.confiancaGeral ?? 0,
          motivo_revisao: input.motivoRevisao ?? null,
          erro_mensagem: input.erroMensagem ?? null,
        })
        .select('*')
        .single();
      if (error) {
        if (error.code === '23505') throw new DuplicateDocumentoError(input.clienteId, input.hash);
        throw new Error(`Erro no banco remoto: ${error.message}`);
      }
      return mapDocumento(data as Row);
    },
    findById: async (id, clienteId) => {
      let query = this.supabase.from('documentos').select('*').eq('id', id);
      if (clienteId) query = query.eq('cliente_id', clienteId);
      const { data, error } = await query.maybeSingle();
      if (error) throw new Error(`Erro no banco remoto: ${error.message}`);
      return data ? mapDocumento(data as Row) : null;
    },
    findByHash: async (clienteId, hash) => {
      const { data, error } = await this.supabase
        .from('documentos')
        .select('*')
        .eq('cliente_id', clienteId)
        .eq('hash', hash)
        .maybeSingle();
      if (error) throw new Error(`Erro no banco remoto: ${error.message}`);
      return data ? mapDocumento(data as Row) : null;
    },
    list: async (filtros = {}) => {
      let query = this.supabase.from('documentos').select('*, clientes(nome)');
      if (filtros.clienteId) query = query.eq('cliente_id', filtros.clienteId);
      if (filtros.status) query = query.eq('status', filtros.status);
      if (filtros.tipo) query = query.eq('tipo', filtros.tipo);
      const limit = clampLimit(filtros.limit);
      const offset = Math.max(0, filtros.offset ?? 0);
      const { data, error } = await query
        .order('recebido_em', { ascending: false })
        .range(offset, offset + limit - 1);
      if (error) throw new Error(`Erro no banco remoto: ${error.message}`);
      return (data as Array<Row & { clientes?: { nome?: string } }>).map((row) =>
        mapDocumento({ ...row, cliente_nome: row.clientes?.nome }),
      );
    },
    update: async (id, patch, clienteId) => {
      const payload: Row = {};
      if (patch.tipo !== undefined) payload.tipo = patch.tipo;
      if (patch.origemTexto !== undefined) payload.origem_texto = patch.origemTexto;
      if (patch.status !== undefined) payload.status = patch.status;
      if (patch.confiancaGeral !== undefined) payload.confianca_geral = patch.confiancaGeral;
      if (patch.motivoRevisao !== undefined) payload.motivo_revisao = patch.motivoRevisao;
      if (patch.erroMensagem !== undefined) payload.erro_mensagem = patch.erroMensagem;
      if (patch.arquivoPath !== undefined) payload.arquivo_path = patch.arquivoPath;
      let query = this.supabase.from('documentos').update(payload).eq('id', id);
      if (clienteId) query = query.eq('cliente_id', clienteId);
      const { data, error } = await query.select('*').maybeSingle();
      if (error) throw new Error(`Erro no banco remoto: ${error.message}`);
      return data ? mapDocumento(data as Row) : null;
    },
    detail: async (id, clienteId) => {
      const documento = await this.documentos.findById(id, clienteId);
      if (!documento) return null;
      const [extracoes, lancamento, historico] = await Promise.all([
        this.extracoes.listByDocumento(id, clienteId),
        this.lancamentos.findByDocumento(id, clienteId),
        this.auditLogs.listByDocumento(id, clienteId),
      ]);
      return { documento, extracoes, lancamento, historico };
    },
  };

  readonly extracoes: ExtracoesRepo = {
    save: async (documentoId, items, clienteId) => {
      const documento = await this.documentos.findById(documentoId, clienteId);
      if (!documento) throw new Error('Documento não encontrado para o cliente informado');
      const existentes = await this.extracoes.listByDocumento(documentoId, clienteId);
      const manuais = new Set(existentes.filter((e) => e.editado_manualmente).map((e) => e.campo));
      const payload = items
        .filter((item) => !manuais.has(item.campo))
        .map((item) => ({
          documento_id: documentoId,
          campo: item.campo,
          valor: item.valor,
          confianca: item.confianca,
          editado_manualmente: item.editadoManualmente ?? false,
        }));
      if (payload.length > 0) {
        await this.run(
          this.supabase.from('extracoes').upsert(payload, { onConflict: 'documento_id,campo' }),
        );
      }
      return this.extracoes.listByDocumento(documentoId, clienteId);
    },
    listByDocumento: async (documentoId, clienteId) => {
      const { data, error } = await this.supabase
        .from('extracoes')
        .select('*, documentos!inner(cliente_id)')
        .eq('documento_id', documentoId)
        .order('campo');
      if (error) throw new Error(`Erro no banco remoto: ${error.message}`);
      const rows = (data as Array<Row & { documentos?: { cliente_id?: string } }>).filter(
        (row) => !clienteId || row.documentos?.cliente_id === clienteId,
      );
      return rows.map(mapExtracao);
    },
    updateValor: async (id, valor, confianca) => {
      const payload: Row = { valor, editado_manualmente: true };
      if (confianca !== undefined) payload.confianca = confianca;
      const { data, error } = await this.supabase
        .from('extracoes')
        .update(payload)
        .eq('id', id)
        .select('*')
        .maybeSingle();
      if (error) throw new Error(`Erro no banco remoto: ${error.message}`);
      return data ? mapExtracao(data as Row) : null;
    },
  };

  readonly lancamentos: LancamentosRepo = {
    create: async (input) => {
      const { data, error } = await this.supabase
        .from('lancamentos')
        .upsert(
          {
            ...(input.id ? { id: input.id } : {}),
            documento_id: input.documentoId,
            cliente_id: input.clienteId,
            dados: input.dados,
            aprovado_por: input.aprovadoPor ?? null,
            aprovado_em: input.aprovadoEm ?? null,
          },
          { onConflict: 'documento_id' },
        )
        .select('*')
        .single();
      if (error) throw new Error(`Erro no banco remoto: ${error.message}`);
      return mapLancamento(data as Row);
    },
    findByDocumento: async (documentoId, clienteId) => {
      const { data, error } = await this.supabase
        .from('lancamentos')
        .select('*, documentos!inner(cliente_id)')
        .eq('documento_id', documentoId)
        .maybeSingle();
      if (error) throw new Error(`Erro no banco remoto: ${error.message}`);
      if (!data) return null;
      const row = data as Row & { documentos?: { cliente_id?: string } };
      if (clienteId && row.documentos?.cliente_id !== clienteId) return null;
      return mapLancamento(row);
    },
    listByCliente: async (clienteId, limit) => {
      const { data, error } = await this.supabase
        .from('lancamentos')
        .select('*')
        .eq('cliente_id', clienteId)
        .order('aprovado_em', { ascending: false, nullsFirst: false })
        .limit(clampLimit(limit));
      if (error) throw new Error(`Erro no banco remoto: ${error.message}`);
      return (data as Row[]).map(mapLancamento);
    },
    approve: async (documentoId, aprovadoPor, aprovadoEm) => {
      const { data, error } = await this.supabase
        .from('lancamentos')
        .update({ aprovado_por: aprovadoPor, aprovado_em: aprovadoEm ?? new Date().toISOString() })
        .eq('documento_id', documentoId)
        .select('*')
        .maybeSingle();
      if (error) throw new Error(`Erro no banco remoto: ${error.message}`);
      return data ? mapLancamento(data as Row) : null;
    },
  };

  readonly jobs: JobsRepo = {
    create: async (input) => {
      const id = input.id ?? randomUUID();
      await this.run(
        this.supabase.from('jobs').upsert(
          {
            id,
            tipo: input.tipo,
            ...(input.iniciadoEm ? { iniciado_em: input.iniciadoEm } : {}),
            finalizado_em: input.finalizadoEm ?? null,
            status: input.status ?? 'running',
            qtd_ok: input.qtdOk ?? 0,
            qtd_revisao: input.qtdRevisao ?? 0,
            qtd_erro: input.qtdErro ?? 0,
            detalhes: input.detalhes ?? null,
          },
          { onConflict: 'id', ignoreDuplicates: true },
        ),
      );
      const criado = await this.jobs.findById(id);
      if (!criado) throw new Error('Falha ao criar job');
      return criado;
    },
    finish: async (id, input) => {
      const { data, error } = await this.supabase
        .from('jobs')
        .update({
          status: input.status,
          qtd_ok: input.qtdOk,
          qtd_revisao: input.qtdRevisao,
          qtd_erro: input.qtdErro,
          detalhes: input.detalhes ?? null,
          finalizado_em: input.finalizadoEm ?? new Date().toISOString(),
        })
        .eq('id', id)
        .select('*')
        .maybeSingle();
      if (error) throw new Error(`Erro no banco remoto: ${error.message}`);
      return data ? mapJob(data as Row) : null;
    },
    findById: async (id) => {
      const { data, error } = await this.supabase.from('jobs').select('*').eq('id', id).maybeSingle();
      if (error) throw new Error(`Erro no banco remoto: ${error.message}`);
      return data ? mapJob(data as Row) : null;
    },
    list: async (limit) => {
      const { data, error } = await this.supabase
        .from('jobs')
        .select('*')
        .order('iniciado_em', { ascending: false })
        .limit(clampLimit(limit));
      if (error) throw new Error(`Erro no banco remoto: ${error.message}`);
      return (data as Row[]).map(mapJob);
    },
  };

  readonly auditLogs: AuditLogsRepo = {
    create: async (input) => {
      const { data, error } = await this.supabase
        .from('audit_logs')
        .insert({
          ...(input.id ? { id: input.id } : {}),
          cliente_id: input.clienteId ?? null,
          documento_id: input.documentoId ?? null,
          acao: input.acao,
          ator: input.ator,
          detalhes: input.detalhes ?? {},
          ...(input.criadoEm ? { criado_em: input.criadoEm } : {}),
        })
        .select('*')
        .single();
      if (error) throw new Error(`Erro no banco remoto: ${error.message}`);
      return mapAuditLog(data as Row);
    },
    listByDocumento: async (documentoId, clienteId) => {
      const { data, error } = await this.supabase
        .from('audit_logs')
        .select('*, documentos!inner(cliente_id)')
        .eq('documento_id', documentoId)
        .order('criado_em', { ascending: false });
      if (error) throw new Error(`Erro no banco remoto: ${error.message}`);
      const rows = (data as Array<Row & { documentos?: { cliente_id?: string } }>).filter(
        (row) => !clienteId || row.documentos?.cliente_id === clienteId,
      );
      return rows.map(mapAuditLog);
    },
    listByCliente: async (clienteId, limit) => {
      const { data, error } = await this.supabase
        .from('audit_logs')
        .select('*')
        .eq('cliente_id', clienteId)
        .order('criado_em', { ascending: false })
        .limit(clampLimit(limit));
      if (error) throw new Error(`Erro no banco remoto: ${error.message}`);
      return (data as Row[]).map(mapAuditLog);
    },
  };
}

/* ------------------------------------------------------------------ */
/* Fábrica                                                             */
/* ------------------------------------------------------------------ */

function clampLimit(limit: number | undefined, fallback = 100, max = 500): number {
  if (!Number.isFinite(limit ?? NaN)) return fallback;
  const value = Math.trunc(limit as number);
  return Math.min(max, Math.max(1, value));
}

function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const code = (error as { code?: unknown }).code;
  return code === '23505';
}

export interface CreateDbOptions {
  /** Sobrescreve o diretório do PGlite (usado em testes: `memory://`). */
  dataDir?: string;
}

export function createDb(config: AppConfig, options: CreateDbOptions = {}): DbClient {
  if (config.dbMode === 'supabase') {
    return new SupabaseDb(config.supabaseUrl, config.supabaseServiceRoleKey);
  }
  return new LocalDb(options.dataDir ?? config.dataDir);
}

/** Cria e inicializa o banco conforme a configuração. */
export async function connectDb(config: AppConfig, options: CreateDbOptions = {}): Promise<DbClient> {
  const db = createDb(config, options);
  await db.init();
  return db;
}
