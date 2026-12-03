import { cp, mkdtemp, mkdir, readFile, rename, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { loadConfig } from '../../src/config.js';
import { LocalDb } from '../../src/db/client.js';
import { createPipeline } from '../../src/pipeline.js';

it('restaura uma cópia offline do banco e dos originais sem perder lançamento e trilha', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'rpa-backup-'));
  const config = { ...loadConfig(), dataDir: path.join(dir, 'banco'), storageDir: path.join(dir, 'arquivos') };
  const db = new LocalDb(config.dataDir);
  const copia = path.join(dir, 'backup');
  let restaurado: LocalDb | undefined;
  try {
    const cliente = await db.clientes.create({ nome: 'Conta sintética', email_padrao: 'backup@example.test' });
    const buffer = await readFile('tests/fixtures/nfe.xml');
    const { documento } = await createPipeline({ db, config }).processar({
      buffer, clienteId: cliente.id, nomeArquivo: 'nfe.xml', origem: 'upload',
    });
    await db.close();
    await mkdir(copia);
    await cp(config.dataDir, path.join(copia, 'banco'), { recursive: true });
    await cp(config.storageDir, path.join(copia, 'arquivos'), { recursive: true });
    await rename(config.dataDir, config.dataDir + '-original');
    await rename(config.storageDir, config.storageDir + '-originais');
    await cp(path.join(copia, 'banco'), config.dataDir, { recursive: true });
    await cp(path.join(copia, 'arquivos'), config.storageDir, { recursive: true });
    restaurado = new LocalDb(config.dataDir);
    const detalhe = await restaurado.documentos.detail(documento.id, cliente.id);
    expect(detalhe?.lancamento?.dados.valor_centavos).toBe(15000);
    expect(detalhe?.historico).toEqual(expect.arrayContaining([expect.objectContaining({ acao: 'documento_ingerido' })]));
    expect(await readFile(documento.arquivo_path)).toEqual(buffer);
  } finally {
    await restaurado?.close();
    await db.close();
    await rm(dir, { recursive: true, force: true });
  }
}, 60_000);
