import { timingSafeEqual } from 'node:crypto';
import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import cors from 'cors';
import ExcelJS from 'exceljs';
import express, { type Request, type Response, type NextFunction } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { loadConfig, type AppConfig } from '../config.js';
import { LocalDb, type DocumentoFiltros } from '../db/client.js';
import { createPipeline } from '../pipeline.js';
import { executarTriagemLocal } from '../triagem-local.js';
import { executarTriagemImap } from '../triagem-imap.js';
import type { LancamentoDados } from '../types.js';
import { validateDocumento } from '../validate/rules.js';
import { calcularMetricas } from './metrics.js';
import { autenticarIdentidade } from './identities.js';

const uuid = z.string().uuid();
const status = z.enum(['pendente', 'aprovado_auto', 'aguardando_revisao', 'aprovado_humano', 'rejeitado', 'erro']);
const tipo = z.enum(['nfse_cg', 'energisa', 'cagepa', 'boleto', 'nfe_xml', 'pix_despesa', 'desconhecido']);
const texto = z.string().trim().min(1).max(200);
const nullable = texto.nullable();
const dinheiro = z.number().int().safe();
const dadosSchema = z.object({
  tipo, valor_centavos: dinheiro.positive(), data_vencimento: nullable, competencia: nullable,
  emitente_nome: nullable, emitente_documento: nullable, tomador_nome: nullable.optional(),
  tomador_documento: nullable.optional(), numero_documento: nullable.optional(), numero_rps: nullable.optional(),
  iss_centavos: dinheiro.nullable().optional(), matricula: nullable.optional(), consumo_kwh: z.number().finite().nullable().optional(),
  consumo_m3: z.number().finite().nullable().optional(), linha_digitavel: nullable.optional(), chave_nfe: nullable.optional(),
  observacoes: nullable.optional(),
});
const clienteSchema = z.object({
  nome: texto, email_padrao: z.string().email().max(254), cnpj_cpf: nullable.optional(),
  template_excel: texto.optional(), ativo: z.boolean().optional(),
});

class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

function route(handler: (req: Request, res: Response) => Promise<unknown>) {
  return (req: Request, res: Response, next: NextFunction) => { void handler(req, res).catch(next); };
}

function mesmoToken(secret: string, token: string) {
  const a = Buffer.from(secret);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

function escopo(req: Request, res: Response, solicitado: unknown = req.query.cliente_id): string | undefined {
  const cliente = solicitado === undefined ? undefined : uuid.parse(solicitado);
  const permitido: string | undefined = res.locals.clienteId;
  if (permitido && cliente && permitido !== cliente) throw new ApiError(403, 'Acesso negado');
  return permitido ?? cliente;
}

function operador(res: Response) {
  if (res.locals.clienteId) throw new ApiError(403, 'Acesso restrito ao operador');
}

export function createApp(config: AppConfig, db: LocalDb) {
  const app = express();
  const pipeline = createPipeline({ db, config });
  const inbox = process.env.LOCAL_INBOX_DIR;
  const clienteImap = process.env.IMAP_CLIENT_ID;
  const arquivoIdentidades = process.env.API_IDENTITIES_FILE;
  let triagemEmAndamento = false;
  const tokens = z.record(z.string().min(24), uuid).parse(JSON.parse(process.env.API_TENANT_TOKENS ?? '{}'));
  const upload = multer({ limits: { fileSize: config.maxFileSizeBytes, files: 1, fields: 1, parts: 2 } });
  app.use(cors({ origin: config.corsOrigin }));
  app.get('/api/health', route(async (_req, res) => {
    const ok = await db.healthCheck();
    res.status(ok ? 200 : 503).json({ state: ok ? 'ok' : 'degraded', checkedAt: new Date().toISOString() });
  }));
  app.use('/api', (req, res, next) => {
    const token = req.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
    if (arquivoIdentidades) {
      if (!token) return res.status(401).json({ mensagem: 'Token de acesso ausente' });
      void autenticarIdentidade(arquivoIdentidades, token).then((identidade) => {
        if (!identidade) return res.status(401).json({ mensagem: 'Token de acesso inválido' });
        if (identidade.role === 'viewer' && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
          return res.status(403).json({ mensagem: 'Acesso somente para leitura' });
        }
        res.locals.ator = identidade.id;
        if ('clienteId' in identidade) res.locals.clienteId = identidade.clienteId;
        next();
      }).catch(() => res.status(503).json({ mensagem: 'Identidades indisponíveis' }));
      return;
    }
    if (token && config.apiAuthToken.length >= 24 && config.apiAuthToken !== 'dev-local-token-change-in-prod'
        && mesmoToken(config.apiAuthToken, token)) return next();
    const acesso = token && Object.entries(tokens).find(([secret]) => mesmoToken(secret, token));
    if (!acesso) return res.status(401).json({ mensagem: 'Token de acesso inválido ou ausente' });
    res.locals.clienteId = acesso[1];
    next();
  });
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/clientes', route(async (req, res) => {
    const cliente = escopo(req, res);
    res.json(cliente ? [await db.clientes.findById(cliente)].filter(Boolean) : await db.clientes.list());
  }));
  app.post('/api/clientes', route(async (req, res) => {
    operador(res);
    const { nome, email_padrao, cnpj_cpf, template_excel, ativo } = clienteSchema.parse(req.body);
    res.status(201).json(await db.clientes.create({
      nome, email_padrao, ...(cnpj_cpf !== undefined ? { cnpj_cpf } : {}),
      ...(template_excel !== undefined ? { template_excel } : {}), ...(ativo !== undefined ? { ativo } : {}),
    }));
  }));
  app.patch('/api/clientes/:id', route(async (req, res) => {
    operador(res);
    const patch = clienteSchema.partial().parse(req.body);
    const dados = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined));
    const cliente = await db.clientes.update(uuid.parse(req.params.id), dados);
    if (!cliente) throw new ApiError(404, 'Cliente não encontrado');
    res.json(cliente);
  }));

  async function detalhe(req: Request, res: Response) {
    const doc = await db.documentos.detail(uuid.parse(req.params.id), escopo(req, res));
    if (!doc) throw new ApiError(404, 'Documento não encontrado');
    return doc;
  }

  async function documentos(filtros: DocumentoFiltros) {
    const lista = [];
    for (let offset = 0; ; offset += 100) {
      const lote = await db.documentos.list({ ...filtros, limit: 100, offset });
      lista.push(...lote);
      if (lote.length < 100) return lista;
    }
  }

  app.get('/api/documentos', route(async (req, res) => {
    const clienteId = escopo(req, res);
    res.json(await documentos({
      ...(clienteId ? { clienteId } : {}),
      ...(req.query.status ? { status: status.parse(req.query.status) } : {}),
      ...(req.query.tipo ? { tipo: tipo.parse(req.query.tipo) } : {}),
    }));
  }));
  app.get('/api/documentos/:id', route(async (req, res) => res.json(await detalhe(req, res))));
  app.get('/api/documentos/:id/arquivo', route(async (req, res) => {
    const { documento } = await detalhe(req, res);
    const raiz = await realpath(config.storageDir).catch(() => null);
    const arquivo = await realpath(documento.arquivo_path).catch(() => null);
    if (!raiz || !arquivo || !arquivo.startsWith(raiz + path.sep)) throw new ApiError(404, 'Arquivo indisponível');
    res.set('X-Content-Type-Options', 'nosniff');
    res.type(arquivo.endsWith('.xml') ? 'text/plain' : 'application/pdf').sendFile(arquivo);
  }));
  app.post('/api/documentos/upload', upload.single('file'), route(async (req, res) => {
    const clienteId = escopo(req, res, uuid.parse(req.body.cliente_id));
    if (!clienteId || !req.file) throw new ApiError(400, 'Cliente e arquivo são obrigatórios');
    if (!(await db.clientes.findById(clienteId))?.ativo) throw new ApiError(404, 'Cliente ativo não encontrado');
    const { buffer, originalname } = req.file;
    const ext = path.extname(originalname).toLowerCase();
    const cabecalho = buffer.subarray(0, 1024).toString('utf8').trimStart();
    const pdf = ext === '.pdf' && cabecalho.startsWith('%PDF-');
    const xml = ext === '.xml' && cabecalho.startsWith('<') && !/<!DOCTYPE|<!ENTITY/i.test(buffer.toString('utf8'));
    if (!pdf && !xml) throw new ApiError(415, 'Envie um PDF ou XML válido');
    const resultado = await pipeline.processar({ clienteId, buffer, nomeArquivo: originalname, origem: 'upload' });
    res.status(resultado.duplicado ? 200 : 201).json(resultado);
  }));

  app.post('/api/documentos/:id/aprovar', route(async (req, res) => {
    const { documento } = await detalhe(req, res);
    const { aprovado_por, dados_corrigidos, observacoes } = z.object({
      aprovado_por: texto, dados_corrigidos: dadosSchema, observacoes: z.string().trim().max(1000).optional(),
    }).parse(req.body);
    if (dados_corrigidos.tipo !== documento.tipo) throw new ApiError(422, 'Tipo não corresponde ao documento');
    const { tipo, valor_centavos, data_vencimento, competencia, emitente_nome, emitente_documento, ...opcionais } = dados_corrigidos;
    const dados: LancamentoDados = {
      tipo, valor_centavos, data_vencimento, competencia, emitente_nome, emitente_documento,
      ...Object.fromEntries(Object.entries(opcionais).filter(([, value]) => value !== undefined)),
    };
    if (!validateDocumento({ tipo: documento.tipo, origemTexto: documento.origem_texto, dados }).valido) {
      throw new ApiError(422, 'Corrija os campos críticos antes de aprovar');
    }
    const ok = await db.revisarDocumento({ id: documento.id, clienteId: documento.cliente_id, ator: res.locals.ator ?? aprovado_por, decisao: { dados, ...(observacoes ? { observacoes } : {}) } });
    if (!ok) throw new ApiError(409, 'Documento não está em revisão');
    res.json(await detalhe(req, res));
  }));
  app.post('/api/documentos/:id/rejeitar', route(async (req, res) => {
    const { documento } = await detalhe(req, res);
    const { rejeitado_por, motivo } = z.object({ rejeitado_por: texto, motivo: texto }).parse(req.body);
    const ok = await db.revisarDocumento({ id: documento.id, clienteId: documento.cliente_id, ator: res.locals.ator ?? rejeitado_por, decisao: { motivo } });
    if (!ok) throw new ApiError(409, 'Documento não está em revisão');
    res.json(await detalhe(req, res));
  }));

  app.get('/api/jobs', route(async (_req, res) => {
    operador(res);
    res.json(await db.jobs.list());
  }));
  app.post('/api/jobs/run', route(async (req, res) => {
    operador(res);
    const usarImap = req.query.fonte === 'imap' || (!inbox && Boolean(clienteImap));
    if (usarImap && (!clienteImap || !config.imap.host || !config.imap.user || !config.imap.pass
        || !config.imap.secure || !config.imap.allowedSenders.length)) throw new ApiError(409, 'Configure IMAP seguro, cliente e remetentes permitidos');
    if (!usarImap && !inbox) throw new ApiError(409, 'Configure LOCAL_INBOX_DIR para executar a triagem por pasta');
    const clienteId = escopo(req, res);
    if (triagemEmAndamento) throw new ApiError(409, 'Já há uma triagem em andamento');
    triagemEmAndamento = true;
    try {
      if (usarImap && clienteImap) {
        const vinculado = uuid.parse(clienteImap);
        if (clienteId && clienteId !== vinculado) throw new ApiError(403, 'Caixa IMAP vinculada a outro cliente');
        res.status(201).json(await executarTriagemImap(db, pipeline, config, vinculado));
      } else if (inbox) {
        res.status(201).json(await executarTriagemLocal(db, pipeline, config, path.resolve(inbox), clienteId));
      }
    } finally {
      triagemEmAndamento = false;
    }
  }));
  app.get('/api/logs', route(async (req, res) => {
    const clienteId = escopo(req, res);
    const limit = z.coerce.number().int().min(1).max(500).parse(req.query.limit ?? 100);
    const clientes = clienteId ? [clienteId] : (await db.clientes.list()).map((cliente) => cliente.id);
    const logs = (await Promise.all(clientes.map((id) => db.auditLogs.listByCliente(id, limit)))).flat();
    res.json(logs.sort((a, b) => b.criado_em.localeCompare(a.criado_em)).slice(0, limit));
  }));
  app.get('/api/metrics', route(async (req, res) => {
    const clienteId = escopo(req, res);
    const lista = await documentos(clienteId ? { clienteId } : {});
    res.json(calcularMetricas(lista, config.minutesSavedPerDoc));
  }));
  app.get('/api/export/excel', route(async (req, res) => {
    const clienteId = escopo(req, res);
    const mes = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional().parse(req.query.mes);
    const workbook = new ExcelJS.Workbook();
    const planilha = workbook.addWorksheet('Lançamentos');
    planilha.addRow(['Cliente', 'Documento', 'Tipo', 'Emitente', 'Número', 'Competência', 'Vencimento', 'Valor (centavos)']);
    const lista = await documentos(clienteId ? { clienteId } : {});
    for (const doc of lista) {
      if (doc.status !== 'aprovado_auto' && doc.status !== 'aprovado_humano') continue;
      const lancamento = await db.lancamentos.findByDocumento(doc.id, doc.cliente_id);
      if (!lancamento?.aprovado_em) continue;
      const dados = lancamento.dados;
      if (mes && (dados.competencia?.slice(0, 7) ?? lancamento.aprovado_em.slice(0, 7)) !== mes) continue;
      planilha.addRow([doc.cliente_id, doc.id, doc.tipo, dados.emitente_nome, dados.numero_documento,
        dados.competencia, dados.data_vencimento, dados.valor_centavos]);
    }
    const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
    res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.attachment('lancamentos.xlsx').send(buffer);
  }));
  const interfaceDir = fileURLToPath(new URL('../../dist/review/', import.meta.url));
  app.use(express.static(interfaceDir, { dotfiles: 'deny' }));
  app.use((_req, res) => res.status(404).json({ mensagem: 'Rota não encontrada' }));
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof ApiError) return res.status(error.status).json({ mensagem: error.message });
    if (error instanceof z.ZodError) return res.status(400).json({ mensagem: 'Dados inválidos' });
    if (error instanceof multer.MulterError) {
      return res.status(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ mensagem: 'Upload inválido ou acima do tamanho permitido' });
    }
    if (error instanceof SyntaxError && 'status' in error && error.status === 400) {
      return res.status(400).json({ mensagem: 'JSON inválido' });
    }
    console.error('Falha interna na API');
    res.status(500).json({ mensagem: 'Erro interno do servidor' });
  });
  return app;
}

export async function startServer(config: AppConfig) {
  if (config.dbMode !== 'local') throw new Error('A API de revisão requer PGlite local');
  const db = new LocalDb(config.dataDir);
  const app = createApp(config, db);
  await db.init();
  const server = app.listen(config.apiPort, '127.0.0.1', () => console.log(`API local na porta ${config.apiPort}`));
  process.once('SIGTERM', () => server.close(() => { void db.close(); }));
  return server;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  await startServer(loadConfig());
}
