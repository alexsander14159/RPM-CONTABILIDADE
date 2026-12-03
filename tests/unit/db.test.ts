import { afterEach, describe, expect, it } from 'vitest';
import { DuplicateDocumentoError, LocalDb, prepareLocalSchema } from '../../src/db/client';
import { seedDatabase } from '../../src/db/seed';
import type { LancamentoDados } from '../../src/types';

const abertos: LocalDb[] = [];

async function novoBanco(): Promise<LocalDb> {
  const db = new LocalDb('memory://');
  await db.init();
  abertos.push(db);
  return db;
}

afterEach(async () => {
  await Promise.all(abertos.splice(0).map((db) => db.close()));
});

const dadosLancamento: LancamentoDados = {
  tipo: 'nfse_cg',
  valor_centavos: 100000,
  data_vencimento: '2026-06-10',
  competencia: '2026-05',
  emitente_nome: 'Prestador Sintético',
  emitente_documento: '11222333000181',
};

async function criarCliente(db: LocalDb, nome: string, email: string): Promise<string> {
  const cliente = await db.clientes.create({ nome, email_padrao: email, cnpj_cpf: '11222333000181' });
  return cliente.id;
}

describe('schema local PGlite', () => {
  it('aplica o schema automaticamente e responde health check', async () => {
    const db = await novoBanco();
    expect(await db.healthCheck()).toBe(true);
    expect(db.mode).toBe('local');
  });

  it('remove apenas o comando de extensão pgcrypto do schema compartilhado', () => {
    const schema = prepareLocalSchema('CREATE EXTENSION IF NOT EXISTS "pgcrypto";\nCREATE TABLE t (id UUID);');
    expect(schema).not.toContain('CREATE EXTENSION');
    expect(schema).toContain('CREATE TABLE t');
    expect(schema).toContain('UUID');
  });
});

describe('clientes', () => {
  it('cria, lista e busca por id/email', async () => {
    const db = await novoBanco();
    const id = await criarCliente(db, 'Cliente A', 'a@exemplo.com');

    const porId = await db.clientes.findById(id);
    expect(porId?.nome).toBe('Cliente A');
    expect(porId?.ativo).toBe(true);
    expect(porId?.template_excel).toBe('padrao_cg_v1');
    expect(porId?.criado_em).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    const porEmail = await db.clientes.findByEmail('A@EXEMPLO.COM');
    expect(porEmail?.id).toBe(id);

    expect(await db.clientes.list()).toHaveLength(1);
    expect(await db.clientes.findById('00000000-0000-4000-8000-000000000000')).toBeNull();
  });
});

describe('documentos e isolamento por cliente_id', () => {
  it('cria documento, lista por cliente e isola consultas entre tenants', async () => {
    const db = await novoBanco();
    const clienteA = await criarCliente(db, 'Cliente A', 'a@exemplo.com');
    const clienteB = await criarCliente(db, 'Cliente B', 'b@exemplo.com');

    const docA = await db.documentos.create({
      clienteId: clienteA,
      tipo: 'nfse_cg',
      origem: 'email',
      origemTexto: 'pdf_text',
      nomeArquivo: 'nota-a.pdf',
      arquivoPath: 'storage/a.pdf',
      hash: 'a'.repeat(64),
      status: 'aprovado_auto',
      confiancaGeral: 0.97,
    });
    const docB = await db.documentos.create({
      clienteId: clienteB,
      tipo: 'boleto',
      origem: 'upload',
      origemTexto: 'pdf_text',
      nomeArquivo: 'boleto-b.pdf',
      arquivoPath: 'storage/b.pdf',
      hash: 'b'.repeat(64),
      status: 'aguardando_revisao',
      confiancaGeral: 0.75,
      motivoRevisao: 'Teste',
    });

    expect(docA.confianca_geral).toBeCloseTo(0.97);
    expect(docB.motivo_revisao).toBe('Teste');
    expect(docA.recebido_em).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    const listaA = await db.documentos.list({ clienteId: clienteA });
    expect(listaA).toHaveLength(1);
    expect(listaA[0]?.cliente_id).toBe(clienteA);
    expect(listaA[0]?.cliente_nome).toBe('Cliente A');

    expect(await db.documentos.list({ clienteId: clienteB })).toHaveLength(1);
    expect(await db.documentos.list()).toHaveLength(2);
    expect(await db.documentos.list({ status: 'aprovado_auto' })).toHaveLength(1);

    // Um cliente nunca enxerga documento de outro, mesmo sabendo o UUID.
    expect(await db.documentos.findById(docB.id, clienteA)).toBeNull();
    expect(await db.documentos.findById(docB.id, clienteB)).not.toBeNull();
    expect(await db.documentos.detail(docB.id, clienteA)).toBeNull();
    expect(await db.documentos.findByHash(clienteB, 'a'.repeat(64))).toBeNull();
  });

  it('impede hash duplicado dentro do mesmo cliente', async () => {
    const db = await novoBanco();
    const cliente = await criarCliente(db, 'Cliente A', 'a@exemplo.com');
    const entrada = {
      clienteId: cliente,
      tipo: 'nfse_cg' as const,
      origem: 'email' as const,
      origemTexto: 'pdf_text' as const,
      nomeArquivo: 'nota.pdf',
      arquivoPath: 'storage/nota.pdf',
      hash: 'c'.repeat(64),
    };
    await db.documentos.create(entrada);
    await expect(db.documentos.create(entrada)).rejects.toBeInstanceOf(DuplicateDocumentoError);
  });

  it('atualiza status e motivo apenas dentro do tenant', async () => {
    const db = await novoBanco();
    const clienteA = await criarCliente(db, 'Cliente A', 'a@exemplo.com');
    const clienteB = await criarCliente(db, 'Cliente B', 'b@exemplo.com');
    const doc = await db.documentos.create({
      clienteId: clienteA,
      tipo: 'boleto',
      origem: 'email',
      origemTexto: 'pdf_text',
      nomeArquivo: 'boleto.pdf',
      arquivoPath: 'storage/boleto.pdf',
      hash: 'd'.repeat(64),
    });

    expect(await db.documentos.update(doc.id, { status: 'erro' }, clienteB)).toBeNull();
    const atualizado = await db.documentos.update(
      doc.id,
      { status: 'aguardando_revisao', confiancaGeral: 0.88, motivoRevisao: 'Confiança baixa' },
      clienteA,
    );
    expect(atualizado?.status).toBe('aguardando_revisao');
    expect(atualizado?.confianca_geral).toBeCloseTo(0.88);
    expect(atualizado?.motivo_revisao).toBe('Confiança baixa');
  });
});

describe('extrações', () => {
  it('faz upsert de campos e nunca sobrescreve edição manual', async () => {
    const db = await novoBanco();
    const cliente = await criarCliente(db, 'Cliente A', 'a@exemplo.com');
    const doc = await db.documentos.create({
      clienteId: cliente,
      tipo: 'nfse_cg',
      origem: 'email',
      origemTexto: 'pdf_text',
      nomeArquivo: 'nota.pdf',
      arquivoPath: 'storage/nota.pdf',
      hash: 'e'.repeat(64),
    });

    await db.extracoes.save(
      doc.id,
      [
        { campo: 'valor_centavos', valor: '100000', confianca: 0.95 },
        { campo: 'emitente_nome', valor: 'Prestador', confianca: 0.9 },
      ],
      cliente,
    );
    let extracoes = await db.extracoes.listByDocumento(doc.id, cliente);
    expect(extracoes).toHaveLength(2);

    const valor = extracoes.find((item) => item.campo === 'valor_centavos');
    expect(valor).toBeDefined();
    await db.extracoes.updateValor(valor!.id, '120000', 1);

    await db.extracoes.save(
      doc.id,
      [
        { campo: 'valor_centavos', valor: '999999', confianca: 0.5 },
        { campo: 'emitente_nome', valor: 'Prestador Atualizado', confianca: 0.92 },
      ],
      cliente,
    );

    extracoes = await db.extracoes.listByDocumento(doc.id, cliente);
    const valorFinal = extracoes.find((item) => item.campo === 'valor_centavos');
    const nomeFinal = extracoes.find((item) => item.campo === 'emitente_nome');
    expect(valorFinal?.valor).toBe('120000');
    expect(valorFinal?.editado_manualmente).toBe(true);
    expect(nomeFinal?.valor).toBe('Prestador Atualizado');
  });

  it('não grava extrações em documento de outro cliente', async () => {
    const db = await novoBanco();
    const clienteA = await criarCliente(db, 'Cliente A', 'a@exemplo.com');
    const clienteB = await criarCliente(db, 'Cliente B', 'b@exemplo.com');
    const doc = await db.documentos.create({
      clienteId: clienteB,
      tipo: 'nfse_cg',
      origem: 'email',
      origemTexto: 'pdf_text',
      nomeArquivo: 'nota.pdf',
      arquivoPath: 'storage/nota.pdf',
      hash: 'f'.repeat(64),
    });

    await expect(
      db.extracoes.save(doc.id, [{ campo: 'valor_centavos', valor: '1', confianca: 1 }], clienteA),
    ).rejects.toThrow('Documento não encontrado');
    expect(await db.extracoes.listByDocumento(doc.id, clienteA)).toHaveLength(0);
  });
});

describe('lançamentos, jobs e auditoria', () => {
  it('cria lançamento idempotente por documento e aprova', async () => {
    const db = await novoBanco();
    const cliente = await criarCliente(db, 'Cliente A', 'a@exemplo.com');
    const doc = await db.documentos.create({
      clienteId: cliente,
      tipo: 'nfse_cg',
      origem: 'email',
      origemTexto: 'pdf_text',
      nomeArquivo: 'nota.pdf',
      arquivoPath: 'storage/nota.pdf',
      hash: '1'.repeat(64),
    });

    const lancamento = await db.lancamentos.create({ documentoId: doc.id, clienteId: cliente, dados: dadosLancamento });
    expect(lancamento.dados.valor_centavos).toBe(100000);
    expect(lancamento.cliente_id).toBe(cliente);

    const atualizado = await db.lancamentos.create({
      documentoId: doc.id,
      clienteId: cliente,
      dados: { ...dadosLancamento, valor_centavos: 120000 },
    });
    expect(atualizado.id).toBe(lancamento.id);

    const aprovado = await db.lancamentos.approve(doc.id, 'ana.souza', '2026-06-01T10:00:00Z');
    expect(aprovado?.aprovado_por).toBe('ana.souza');
    expect(aprovado?.aprovado_em).toMatch(/^2026-06-01/);

    expect(await db.lancamentos.findByDocumento(doc.id, cliente)).not.toBeNull();
    expect(await db.lancamentos.listByCliente(cliente)).toHaveLength(1);
  });

  it('cria job, finaliza e lista', async () => {
    const db = await novoBanco();
    const job = await db.jobs.create({ tipo: 'daily_ingest' });
    expect(job.status).toBe('running');
    expect(job.qtd_ok).toBe(0);

    const finalizado = await db.jobs.finish(job.id, {
      status: 'completed',
      qtdOk: 3,
      qtdRevisao: 1,
      qtdErro: 0,
      detalhes: 'Execução de teste',
    });
    expect(finalizado?.status).toBe('completed');
    expect(finalizado?.qtd_ok).toBe(3);
    expect(finalizado?.finalizado_em).not.toBeNull();

    const jobs = await db.jobs.list();
    expect(jobs).toHaveLength(1);
    expect(jobs[0]?.detalhes).toBe('Execução de teste');
  });

  it('registra auditoria e filtra por documento/cliente', async () => {
    const db = await novoBanco();
    const cliente = await criarCliente(db, 'Cliente A', 'a@exemplo.com');
    const doc = await db.documentos.create({
      clienteId: cliente,
      tipo: 'nfse_cg',
      origem: 'email',
      origemTexto: 'pdf_text',
      nomeArquivo: 'nota.pdf',
      arquivoPath: 'storage/nota.pdf',
      hash: '2'.repeat(64),
    });

    const log = await db.auditLogs.create({
      clienteId: cliente,
      documentoId: doc.id,
      acao: 'validacao',
      ator: 'sistema',
      detalhes: { confianca: 0.97, revisao: false },
    });
    expect(log.detalhes).toEqual({ confianca: 0.97, revisao: false });

    const logs = await db.auditLogs.listByDocumento(doc.id, cliente);
    expect(logs).toHaveLength(1);
    expect(await db.auditLogs.listByDocumento(doc.id, '00000000-0000-4000-8000-000000000000')).toHaveLength(0);
    expect(await db.auditLogs.listByCliente(cliente)).toHaveLength(1);
  });
});

describe('seed idempotente', () => {
  it('popula 2 clientes e cenários completos sem duplicar ao rodar novamente', async () => {
    const db = await novoBanco();
    const primeiro = await seedDatabase(db);
    expect(primeiro.clientes).toBe(2);
    expect(primeiro.documentos).toBe(9);
    expect(primeiro.jobs).toBe(2);
    expect(primeiro.lancamentos).toBe(9);
    expect(primeiro.extracoes).toBeGreaterThan(0);

    const clientes = await db.clientes.list();
    expect(clientes.map((cliente) => cliente.nome)).toEqual(
      expect.arrayContaining(['Mercadinho São José Ltda', 'Clínica Bem Viver Ltda']),
    );

    const documentos = await db.documentos.list({ limit: 500 });
    expect(documentos.filter((doc) => doc.status === 'aprovado_auto')).toHaveLength(3);
    expect(documentos.filter((doc) => doc.status === 'aguardando_revisao')).toHaveLength(4);
    expect(documentos.filter((doc) => doc.status === 'aprovado_humano')).toHaveLength(1);
    expect(documentos.filter((doc) => doc.status === 'erro')).toHaveLength(1);
    expect(documentos.some((doc) => doc.tipo === 'pix_despesa')).toBe(true);
    expect(documentos.some((doc) => doc.tipo === 'desconhecido')).toBe(true);

    const segundo = await seedDatabase(db);
    expect(segundo).toEqual(primeiro);
    expect(await db.clientes.list()).toHaveLength(2);
    expect(await db.documentos.list({ limit: 500 })).toHaveLength(9);
    expect(await db.jobs.list()).toHaveLength(2);
  });
});
