import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import type { AppConfig } from '../../src/config';
import { LocalDb } from '../../src/db/client';
import { createPipeline, type Pipeline } from '../../src/pipeline';

/**
 * Testes de integração do pipeline completo (T-05/T-06).
 *
 * Cada teste usa um banco PGlite e diretórios de storage/output temporários.
 * Nenhum dado real: as fixtures são sintéticas.
 */

function fixture(nome: string): string {
  return readFileSync(new URL(`../fixtures/${nome}`, import.meta.url), 'utf8');
}

function configPara(diretorio: string): AppConfig {
  return {
    nodeEnv: 'test',
    apiPort: 0,
    apiAuthToken: 'token-de-teste',
    corsOrigin: 'http://localhost:5173',
    storageDir: path.join(diretorio, 'storage'),
    outputDir: path.join(diretorio, 'output'),
    dataDir: path.join(diretorio, 'data'),
    maxFileSizeBytes: 15 * 1024 * 1024,
    retentionDays: 180,
    dbMode: 'local',
    supabaseUrl: '',
    supabaseServiceRoleKey: '',
    imap: {
      host: '',
      port: 993,
      secure: true,
      user: '',
      pass: '',
      mailbox: 'INBOX',
      allowedSenders: [],
    },
    smtp: { host: '', port: 587, user: '', pass: '', alertTo: '' },
    cronDailySchedule: '0 17 * * 1-5',
    confidenceThreshold: 0.9,
    minutesSavedPerDoc: 4,
  };
}

async function pdfComTexto(texto: string): Promise<Buffer> {
  const pdf = await PDFDocument.create({ updateMetadata: false });
  const fonte = await pdf.embedFont(StandardFonts.Helvetica);
  const pagina = pdf.addPage([595, 842]);
  let y = 800;
  for (const linha of texto.split(/\r?\n/)) {
    if (linha.trim().length > 0) pagina.drawText(linha, { x: 40, y, size: 10, font: fonte });
    y -= 16;
  }
  return Buffer.from(await pdf.save({ useObjectStreams: false }));
}

async function pdfEmBranco(): Promise<Buffer> {
  const pdf = await PDFDocument.create({ updateMetadata: false });
  pdf.addPage([595, 842]);
  return Buffer.from(await pdf.save({ useObjectStreams: false }));
}

let diretorio: string;
let db: LocalDb;
let config: AppConfig;
let pipeline: Pipeline;
let clienteA: string;
let clienteB: string;

beforeEach(async () => {
  diretorio = mkdtempSync(path.join(os.tmpdir(), 'rpa-pipeline-'));
  config = configPara(diretorio);
  db = new LocalDb(path.join(diretorio, 'data'));
  await db.init();
  pipeline = createPipeline({ db, config });
  const a = await db.clientes.create({
    nome: 'Cliente A',
    email_padrao: 'a@exemplo.com',
    cnpj_cpf: '11222333000181',
  });
  const b = await db.clientes.create({
    nome: 'Cliente B',
    email_padrao: 'b@exemplo.com',
    cnpj_cpf: '04252011000110',
  });
  clienteA = a.id;
  clienteB = b.id;
}, 30_000);

afterEach(async () => {
  await db.close();
  rmSync(diretorio, { recursive: true, force: true });
});

describe('pipeline — caminho feliz', () => {
  it('processa NF-e XML, persiste documento, extrações, lançamento e auditoria', async () => {
    const buffer = Buffer.from(fixture('nfe.xml'), 'utf8');
    const resultado = await pipeline.processar({
      buffer,
      nomeArquivo: 'nfe.xml',
      clienteId: clienteA,
      origem: 'email',
    });

    expect(resultado.duplicado).toBe(false);
    expect(resultado.status).toBe('aprovado_auto');
    expect(resultado.documento.tipo).toBe('nfe_xml');
    expect(resultado.documento.origem_texto).toBe('xml');
    expect(resultado.documento.confianca_geral).toBeGreaterThanOrEqual(0.9);
    expect(resultado.documento.arquivo_path).toContain(diretorio);

    const detalhe = await db.documentos.detail(resultado.documento.id, clienteA);
    expect(detalhe).not.toBeNull();
    expect(detalhe?.extracoes.length).toBeGreaterThan(0);
    expect(detalhe?.lancamento?.dados.valor_centavos).toBe(15000);
    expect(detalhe?.lancamento?.aprovado_por).toBe('robô');
    expect(detalhe?.historico.some((log) => log.acao === 'documento_ingerido')).toBe(true);
  });

  it('processa PDF de NFS-e com texto e aprova automaticamente', async () => {
    const buffer = await pdfComTexto(fixture('nfse-cg.txt'));
    const resultado = await pipeline.processar({
      buffer,
      nomeArquivo: 'nfse.pdf',
      clienteId: clienteA,
      origem: 'upload',
    });

    expect(resultado.documento.tipo).toBe('nfse_cg');
    expect(resultado.documento.origem_texto).toBe('pdf_text');
    expect(resultado.status).toBe('aprovado_auto');
    expect(resultado.documento.confianca_geral).toBeGreaterThanOrEqual(0.9);
  });
});

describe('pipeline — deduplicação SHA-256', () => {
  it('não duplica o mesmo arquivo para o mesmo cliente', async () => {
    const buffer = Buffer.from(fixture('nfe.xml'), 'utf8');
    const primeiro = await pipeline.processar({ buffer, nomeArquivo: 'nfe.xml', clienteId: clienteA, origem: 'upload' });
    const segundo = await pipeline.processar({ buffer, nomeArquivo: 'nfe.xml', clienteId: clienteA, origem: 'upload' });

    expect(segundo.duplicado).toBe(true);
    expect(segundo.documento.id).toBe(primeiro.documento.id);
    const documentos = await db.documentos.list({ clienteId: clienteA });
    expect(documentos).toHaveLength(1);
  });

  it('permite o mesmo arquivo em tenants diferentes (isolamento)', async () => {
    const buffer = Buffer.from(fixture('nfe.xml'), 'utf8');
    const a = await pipeline.processar({ buffer, nomeArquivo: 'nfe.xml', clienteId: clienteA, origem: 'upload' });
    const b = await pipeline.processar({ buffer, nomeArquivo: 'nfe.xml', clienteId: clienteB, origem: 'upload' });

    expect(a.duplicado).toBe(false);
    expect(b.duplicado).toBe(false);
    expect(a.documento.id).not.toBe(b.documento.id);
    expect(a.documento.hash).toBe(b.documento.hash);

    const doA = await db.documentos.list({ clienteId: clienteA });
    const doB = await db.documentos.list({ clienteId: clienteB });
    expect(doA).toHaveLength(1);
    expect(doB).toHaveLength(1);
    expect(await db.documentos.findById(a.documento.id, clienteB)).toBeNull();
  });
});

describe('pipeline — regras de ouro', () => {
  it('encaminha comprovante Pix para revisão humana', async () => {
    const buffer = await pdfComTexto(fixture('pix.txt'));
    const resultado = await pipeline.processar({ buffer, nomeArquivo: 'pix.pdf', clienteId: clienteA, origem: 'upload' });

    expect(resultado.documento.tipo).toBe('pix_despesa');
    expect(resultado.status).toBe('aguardando_revisao');
    expect(resultado.documento.motivo_revisao).toContain('Pix');
    expect(resultado.documento.confianca_geral).toBeLessThan(0.9);
  });

  it('encaminha documento desconhecido para revisão humana', async () => {
    const buffer = await pdfComTexto('Documento sem qualquer palavra-chave reconhecível.\nApenas texto genérico.');
    const resultado = await pipeline.processar({
      buffer,
      nomeArquivo: 'diverso.pdf',
      clienteId: clienteA,
      origem: 'upload',
    });

    expect(resultado.documento.tipo).toBe('desconhecido');
    expect(resultado.status).toBe('aguardando_revisao');
    expect(resultado.documento.motivo_revisao).toContain('desconhecido');
  });

  it('trata PDF escaneado (sem texto) como OCR e exige revisão', async () => {
    const buffer = await pdfEmBranco();
    const resultado = await pipeline.processar({
      buffer,
      nomeArquivo: 'digitalizado.pdf',
      clienteId: clienteA,
      origem: 'upload',
    });

    expect(resultado.documento.origem_texto).toBe('ocr');
    expect(resultado.status).toBe('aguardando_revisao');
    expect(resultado.documento.motivo_revisao).toContain('OCR');
  });

  it('usa campos reconhecidos no PDF escaneado sem liberar aprovação automática', async () => {
    const pipelineComOcr = createPipeline({
      db, config, reconhecerPdf: async () => ({ texto: fixture('nfse-cg.txt'), confianca: 0.99, erro: null }),
    });
    const resultado = await pipelineComOcr.processar({
      buffer: await pdfEmBranco(), nomeArquivo: 'digitalizado.pdf', clienteId: clienteA, origem: 'upload',
    });
    expect(resultado.documento.tipo).toBe('nfse_cg');
    expect(resultado.documento.origem_texto).toBe('ocr');
    expect(resultado.status).toBe('aguardando_revisao');
    expect(resultado.documento.confianca_geral).toBeLessThan(0.9);
    expect((await db.lancamentos.findByDocumento(resultado.documento.id, clienteA))?.dados.valor_centavos).toBe(150000);
  });

  it('encaminha para revisão quando a confiança fica abaixo de 90%', async () => {
    const texto = 'Nota Fiscal de Serviço\nPrestador: Empresa Parcial\nCompetência: 05/2026';
    const buffer = await pdfComTexto(texto);
    const resultado = await pipeline.processar({
      buffer,
      nomeArquivo: 'nfse-incompleta.pdf',
      clienteId: clienteA,
      origem: 'upload',
    });

    expect(resultado.documento.tipo).toBe('nfse_cg');
    expect(resultado.status).toBe('aguardando_revisao');
    expect(resultado.documento.confianca_geral).toBeLessThan(0.9);
  });

  it('registra erro legível sem lançar exceção para PDF corrompido', async () => {
    const buffer = Buffer.from('%PDF-1.7\nconteúdo corrompido', 'utf8');
    const resultado = await pipeline.processar({
      buffer,
      nomeArquivo: 'corrompido.pdf',
      clienteId: clienteA,
      origem: 'upload',
    });

    expect(resultado.status).toBe('erro');
    expect(resultado.documento.erro_mensagem).toBeTruthy();
    expect(resultado.documento.erro_mensagem?.toLowerCase()).toContain('pdf');
  });
});
