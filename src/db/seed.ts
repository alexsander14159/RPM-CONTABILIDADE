import { createHash } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadConfig } from '../config.js';
import type { CreateExtracaoInput, DbClient } from './client.js';
import { connectDb, DuplicateDocumentoError } from './client.js';
import type { DocumentStatus, DocumentType, LancamentoDados, TextSource } from '../types.js';

/**
 * Seed idempotente para demonstração local.
 *
 * Popula 2 clientes sintéticos de Campina Grande/PB e documentos em estados
 * variados (aprovado_auto, aguardando_revisao, erro), com extrações,
 * lançamentos e jobs. Todos os IDs são fixos e os inserts são idempotentes,
 * portanto executar `npm run db:seed` várias vezes não duplica registros.
 *
 * Dados 100% sintéticos: nenhum CPF, CNPJ ou valor de pessoa real.
 */

export interface SeedSummary {
  clientes: number;
  documentos: number;
  extracoes: number;
  lancamentos: number;
  jobs: number;
}

const CLIENTE_MERCADINHO = '11111111-1111-4111-8111-111111111111';
const CLIENTE_CLINICA = '22222222-2222-4222-8222-222222222222';
const JOB_DIARIO = '33333333-3333-4333-8333-333333333333';
const JOB_FALHA = '44444444-4444-4444-8444-444444444444';

function hashConteudo(label: string): string {
  return createHash('sha256').update(`seed:${label}`).digest('hex');
}

function diasAtras(dias: number): string {
  const data = new Date();
  data.setUTCDate(data.getUTCDate() - dias);
  return data.toISOString();
}

function dataIso(diasAFrente: number): string {
  const data = new Date();
  data.setUTCDate(data.getUTCDate() + diasAFrente);
  return data.toISOString().slice(0, 10);
}

function competenciaAtual(): string {
  return new Date().toISOString().slice(0, 7);
}

interface SeedDocumento {
  id: string;
  clienteId: string;
  tipo: DocumentType;
  origemTexto: TextSource;
  nomeArquivo: string;
  hash: string;
  status: DocumentStatus;
  confianca: number;
  recebidoEmDiasAtras: number;
  motivoRevisao?: string;
  erroMensagem?: string;
  dados: LancamentoDados;
  extracoes: CreateExtracaoInput[];
  aprovadoPor?: string;
}

function montarDocumentos(): SeedDocumento[] {
  const competencia = competenciaAtual();
  const vencimento = dataIso(7);

  return [
    {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
      clienteId: CLIENTE_MERCADINHO,
      tipo: 'nfse_cg',
      origemTexto: 'pdf_text',
      nomeArquivo: 'nfse-mercadinho-2026-05.pdf',
      hash: hashConteudo('nfse-mercadinho-2026-05'),
      status: 'aprovado_auto',
      confianca: 0.97,
      recebidoEmDiasAtras: 6,
      dados: {
        tipo: 'nfse_cg',
        valor_centavos: 150000,
        data_vencimento: vencimento,
        competencia,
        emitente_nome: 'Contabilidade Serra Azul Ltda',
        emitente_documento: '11222333000181',
        tomador_nome: 'Mercadinho São José Ltda',
        tomador_documento: '04252011000110',
        numero_documento: '2026000123',
        numero_rps: 'RPS-4412',
        iss_centavos: 7500,
        observacoes: 'Serviços contábeis do mês',
      },
      extracoes: [
        { campo: 'valor_centavos', valor: '150000', confianca: 0.98 },
        { campo: 'emitente_nome', valor: 'Contabilidade Serra Azul Ltda', confianca: 0.97 },
        { campo: 'emitente_documento', valor: '11222333000181', confianca: 0.98 },
        { campo: 'competencia', valor: competencia, confianca: 0.96 },
        { campo: 'iss_centavos', valor: '7500', confianca: 0.95 },
      ],
      aprovadoPor: 'robô',
    },
    {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
      clienteId: CLIENTE_MERCADINHO,
      tipo: 'energisa',
      origemTexto: 'ocr',
      nomeArquivo: 'conta-energisa-scan.pdf',
      hash: hashConteudo('conta-energisa-scan'),
      status: 'aguardando_revisao',
      confianca: 0.84,
      recebidoEmDiasAtras: 4,
      motivoRevisao: 'Documento lido por OCR e confiança abaixo de 90%',
      dados: {
        tipo: 'energisa',
        valor_centavos: 43218,
        data_vencimento: vencimento,
        competencia,
        emitente_nome: 'Energisa Paraíba',
        emitente_documento: null,
        matricula: '0012345678',
        consumo_kwh: 312,
        observacoes: null,
      },
      extracoes: [
        { campo: 'valor_centavos', valor: '43218', confianca: 0.86 },
        { campo: 'data_vencimento', valor: vencimento, confianca: 0.85 },
        { campo: 'matricula', valor: '0012345678', confianca: 0.9 },
        { campo: 'consumo_kwh', valor: '312', confianca: 0.8 },
      ],
    },
    {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3',
      clienteId: CLIENTE_MERCADINHO,
      tipo: 'cagepa',
      origemTexto: 'pdf_text',
      nomeArquivo: 'conta-cagepa-maio.pdf',
      hash: hashConteudo('conta-cagepa-maio'),
      status: 'aprovado_auto',
      confianca: 0.96,
      recebidoEmDiasAtras: 5,
      dados: {
        tipo: 'cagepa',
        valor_centavos: 12890,
        data_vencimento: vencimento,
        competencia,
        emitente_nome: 'CAGEPA',
        emitente_documento: '09000000000105',
        matricula: '987654321',
        consumo_m3: 18,
        observacoes: null,
      },
      extracoes: [
        { campo: 'valor_centavos', valor: '12890', confianca: 0.97 },
        { campo: 'data_vencimento', valor: vencimento, confianca: 0.96 },
        { campo: 'matricula', valor: '987654321', confianca: 0.95 },
        { campo: 'consumo_m3', valor: '18', confianca: 0.94 },
      ],
      aprovadoPor: 'robô',
    },
    {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4',
      clienteId: CLIENTE_MERCADINHO,
      tipo: 'boleto',
      origemTexto: 'pdf_text',
      nomeArquivo: 'boleto-fornecedor-embalagens.pdf',
      hash: hashConteudo('boleto-fornecedor-embalagens'),
      status: 'aguardando_revisao',
      confianca: 0.91,
      recebidoEmDiasAtras: 3,
      motivoRevisao: 'Cedente divergente do cadastro do cliente',
      dados: {
        tipo: 'boleto',
        valor_centavos: 26000,
        data_vencimento: vencimento,
        competencia,
        emitente_nome: 'Embalagens Borborema Ltda',
        emitente_documento: null,
        numero_documento: '00012345',
        linha_digitavel: '34191790010104351004791020150008184410000026000',
        observacoes: null,
      },
      extracoes: [
        { campo: 'linha_digitavel', valor: '34191790010104351004791020150008484410026000', confianca: 0.98 },
        { campo: 'valor_centavos', valor: '26000', confianca: 0.95 },
        { campo: 'data_vencimento', valor: vencimento, confianca: 0.93 },
        { campo: 'emitente_nome', valor: 'Embalagens Borborema Ltda', confianca: 0.9 },
      ],
    },
    {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5',
      clienteId: CLIENTE_MERCADINHO,
      tipo: 'pix_despesa',
      origemTexto: 'ocr',
      nomeArquivo: 'comprovante-pix-compra.pdf',
      hash: hashConteudo('comprovante-pix-compra'),
      status: 'aguardando_revisao',
      confianca: 0.7,
      recebidoEmDiasAtras: 2,
      motivoRevisao: 'Comprovante Pix exige revisão humana obrigatória',
      dados: {
        tipo: 'pix_despesa',
        valor_centavos: 8950,
        data_vencimento: dataIso(-2),
        competencia,
        emitente_nome: 'Distribuidora Borborema',
        emitente_documento: null,
        tomador_nome: 'Mercadinho São José Ltda',
        numero_documento: 'E00000000202605011234567890',
        observacoes: 'Chave Pix sintética',
      },
      extracoes: [
        { campo: 'valor_centavos', valor: '8950', confianca: 0.74 },
        { campo: 'data_vencimento', valor: dataIso(-2), confianca: 0.7 },
        { campo: 'emitente_nome', valor: 'Distribuidora Borborema', confianca: 0.66 },
      ],
    },
    {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa6',
      clienteId: CLIENTE_MERCADINHO,
      tipo: 'desconhecido',
      origemTexto: 'pdf_text',
      nomeArquivo: 'documento-diverso.pdf',
      hash: hashConteudo('documento-diverso'),
      status: 'aguardando_revisao',
      confianca: 0.25,
      recebidoEmDiasAtras: 1,
      motivoRevisao: 'Tipo de documento não reconhecido',
      dados: {
        tipo: 'desconhecido',
        valor_centavos: null,
        data_vencimento: null,
        competencia: null,
        emitente_nome: null,
        emitente_documento: null,
        observacoes: 'Sem campos extraídos',
      },
      extracoes: [],
    },
    {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa7',
      clienteId: CLIENTE_CLINICA,
      tipo: 'nfse_cg',
      origemTexto: 'pdf_text',
      nomeArquivo: 'nfse-clinica-2026-05.pdf',
      hash: hashConteudo('nfse-clinica-2026-05'),
      status: 'aprovado_auto',
      confianca: 0.98,
      recebidoEmDiasAtras: 5,
      dados: {
        tipo: 'nfse_cg',
        valor_centavos: 320000,
        data_vencimento: vencimento,
        competencia,
        emitente_nome: 'Contabilidade Serra Azul Ltda',
        emitente_documento: '11222333000181',
        tomador_nome: 'Clínica Bem Viver Ltda',
        tomador_documento: '04572317000110',
        numero_documento: '2026000124',
        numero_rps: 'RPS-4413',
        iss_centavos: 16000,
        observacoes: 'Assessoria contábil mensal',
      },
      extracoes: [
        { campo: 'valor_centavos', valor: '320000', confianca: 0.98 },
        { campo: 'emitente_nome', valor: 'Contabilidade Serra Azul Ltda', confianca: 0.97 },
        { campo: 'emitente_documento', valor: '11222333000181', confianca: 0.98 },
        { campo: 'competencia', valor: competencia, confianca: 0.97 },
        { campo: 'iss_centavos', valor: '16000', confianca: 0.96 },
      ],
      aprovadoPor: 'robô',
    },
    {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa8',
      clienteId: CLIENTE_CLINICA,
      tipo: 'nfe_xml',
      origemTexto: 'xml',
      nomeArquivo: 'nfe-clinica-material.xml',
      hash: hashConteudo('nfe-clinica-material'),
      status: 'erro',
      confianca: 0,
      recebidoEmDiasAtras: 1,
      erroMensagem: 'Falha ao ler XML: arquivo truncado',
      dados: {
        tipo: 'nfe_xml',
        valor_centavos: null,
        data_vencimento: null,
        competencia: null,
        emitente_nome: null,
        emitente_documento: null,
        chave_nfe: null,
        observacoes: null,
      },
      extracoes: [],
    },
    {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9',
      clienteId: CLIENTE_CLINICA,
      tipo: 'boleto',
      origemTexto: 'pdf_text',
      nomeArquivo: 'boleto-laboratorio.pdf',
      hash: hashConteudo('boleto-laboratorio'),
      status: 'aprovado_humano',
      confianca: 0.93,
      recebidoEmDiasAtras: 7,
      dados: {
        tipo: 'boleto',
        valor_centavos: 18000,
        data_vencimento: vencimento,
        competencia,
        emitente_nome: 'Laboratório Análises CG',
        emitente_documento: null,
        numero_documento: '987654',
        linha_digitavel: null,
        observacoes: 'Aprovado manualmente na revisão',
      },
      extracoes: [
        { campo: 'valor_centavos', valor: '18000', confianca: 0.93 },
        { campo: 'data_vencimento', valor: vencimento, confianca: 0.91 },
      ],
      aprovadoPor: 'ana.souza',
    },
  ];
}

export async function seedDatabase(db: DbClient): Promise<SeedSummary> {
  const clientesSeed = [
    {
      id: CLIENTE_MERCADINHO,
      nome: 'Mercadinho São José Ltda',
      cnpj_cpf: '04252011000110',
      email_padrao: 'financeiro@mercadinhosaojose.com.br',
      template_excel: 'padrao_cg_v1',
    },
    {
      id: CLIENTE_CLINICA,
      nome: 'Clínica Bem Viver Ltda',
      cnpj_cpf: '11222333000181',
      email_padrao: 'contas@clinicabemviver.com.br',
      template_excel: 'padrao_cg_v1',
    },
  ];

  for (const cliente of clientesSeed) {
    const existente = await db.clientes.findByEmail(cliente.email_padrao);
    if (!existente) await db.clientes.create(cliente);
  }

  const documentos = montarDocumentos();
  for (const doc of documentos) {
    let documento;
    try {
      documento = await db.documentos.create({
        id: doc.id,
        clienteId: doc.clienteId,
        tipo: doc.tipo,
        origem: 'email',
        origemTexto: doc.origemTexto,
        nomeArquivo: doc.nomeArquivo,
        arquivoPath: `storage/seed/${doc.nomeArquivo}`,
        hash: doc.hash,
        recebidoEm: diasAtras(doc.recebidoEmDiasAtras),
        status: doc.status,
        confiancaGeral: doc.confianca,
        motivoRevisao: doc.motivoRevisao ?? null,
        erroMensagem: doc.erroMensagem ?? null,
      });
    } catch (error) {
      if (!(error instanceof DuplicateDocumentoError)) throw error;
      const existente = await db.documentos.findByHash(doc.clienteId, doc.hash);
      if (!existente) throw error;
      documento = existente;
    }

    if (doc.extracoes.length > 0) {
      await db.extracoes.save(documento.id, doc.extracoes, doc.clienteId);
    }
    const lancamentoExistente = await db.lancamentos.findByDocumento(documento.id, doc.clienteId);
    if (!lancamentoExistente) {
      await db.lancamentos.create({
        documentoId: documento.id,
        clienteId: doc.clienteId,
        dados: doc.dados,
        aprovadoPor: doc.status === 'aprovado_auto' ? (doc.aprovadoPor ?? 'robô') : null,
        aprovadoEm: doc.status === 'aprovado_auto' ? documento.recebido_em : null,
      });
    }
  }

  await db.jobs.create({
    id: JOB_DIARIO,
    tipo: 'daily_ingest',
    iniciadoEm: diasAtras(1),
    finalizadoEm: diasAtras(1),
    status: 'completed',
    qtdOk: 3,
    qtdRevisao: 4,
    qtdErro: 1,
    detalhes: 'Seed de demonstração — coleta diária de e-mails',
  });
  await db.jobs.create({
    id: JOB_FALHA,
    tipo: 'heartbeat',
    iniciadoEm: diasAtras(0),
    finalizadoEm: diasAtras(0),
    status: 'failed',
    qtdOk: 0,
    qtdRevisao: 0,
    qtdErro: 1,
    detalhes: 'SMTP indisponível no ambiente de demonstração',
  });

  const [clientes, docs, jobs] = await Promise.all([db.clientes.list(), db.documentos.list({ limit: 500 }), db.jobs.list(100)]);
  const extracoes = await Promise.all(docs.map((doc) => db.extracoes.listByDocumento(doc.id)));
  const lancamentos = await Promise.all(docs.map((doc) => db.lancamentos.findByDocumento(doc.id)));

  return {
    clientes: clientes.length,
    documentos: docs.length,
    extracoes: extracoes.reduce((total, itens) => total + itens.length, 0),
    lancamentos: lancamentos.filter(Boolean).length,
    jobs: jobs.length,
  };
}

async function main(): Promise<void> {
  const config = loadConfig();
  const db = await connectDb(config);
  try {
    const resumo = await seedDatabase(db);
    console.log(
      `Seed concluído: ${resumo.clientes} clientes, ${resumo.documentos} documentos, ` +
        `${resumo.extracoes} extrações, ${resumo.lancamentos} lançamentos, ${resumo.jobs} jobs.`,
    );
  } finally {
    await db.close();
  }
}

const executadoDiretamente =
  process.argv[1] !== undefined && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (executadoDiretamente) {
  main().catch((error: unknown) => {
    console.error('Falha ao executar seed:', error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
