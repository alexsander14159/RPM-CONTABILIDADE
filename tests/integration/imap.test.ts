import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { expect, it, vi } from 'vitest';
import { loadConfig } from '../../src/config.js';
import { LocalDb } from '../../src/db/client.js';
import { createPipeline } from '../../src/pipeline.js';
import { executarTriagemImap } from '../../src/triagem-imap.js';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

it('ingere o anexo permitido em modo somente leitura e deduplica na repetição', async () => {
  const storageDir = await mkdtemp(path.join(os.tmpdir(), 'rpa-imap-test-'));
  const db = new LocalDb('memory://');
  const config = loadConfig();
  config.storageDir = storageDir;
  config.imap = { ...config.imap, secure: true, allowedSenders: ['fornecedor@example.test'] };
  try {
    const cliente = await db.clientes.create({ nome: 'Cliente IMAP', email_padrao: 'cliente@example.test' });
    const outro = await db.clientes.create({ nome: 'Outro cliente', email_padrao: 'outro@example.test' });
    const buffer = await readFile('tests/fixtures/nfe.xml');
    const bodyStructure = { type: 'application/xml', part: '1', dispositionParameters: { filename: 'nfe.xml' } };
    const caixa = {
      connect: vi.fn(async () => undefined), close: vi.fn(),
      getMailboxLock: vi.fn(async () => ({ path: 'INBOX', release: vi.fn() })),
      search: vi.fn(async () => [1, 2]),
      fetchAll: vi.fn(async () => [
        { seq: 1, uid: 1, envelope: { from: [{ address: 'fornecedor@example.test' }] }, bodyStructure },
        { seq: 2, uid: 2, envelope: { from: [{ address: 'ignorar@example.test' }] }, bodyStructure },
      ]),
      download: vi.fn(async () => ({
        meta: { expectedSize: buffer.length, contentType: 'application/xml' },
        content: Readable.from([buffer]),
      })),
    };
    const pipeline = createPipeline({ db, config });
    expect(await executarTriagemImap(db, pipeline, config, cliente.id, caixa)).toMatchObject({ status: 'completed', qtd_ok: 1 });
    expect(await executarTriagemImap(db, pipeline, config, cliente.id, caixa)).toMatchObject({ status: 'completed', qtd_ok: 0 });
    expect(caixa.getMailboxLock).toHaveBeenCalledWith(config.imap.mailbox, { readOnly: true });
    expect(caixa.download.mock.calls).toHaveLength(2);
    expect(caixa.download).not.toHaveBeenCalledWith('2', expect.anything(), expect.anything());
    expect(await db.documentos.list({ clienteId: cliente.id })).toMatchObject([{ origem: 'email', tipo: 'nfe_xml' }]);
    expect(await db.documentos.list({ clienteId: outro.id })).toHaveLength(0);
  } finally {
    await db.close();
    await rm(storageDir, { recursive: true, force: true });
  }
});
