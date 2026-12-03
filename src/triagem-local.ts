import { open, readdir } from 'node:fs/promises';
import path from 'node:path';
import type { AppConfig } from './config.js';
import type { DbClient } from './db/client.js';
import type { Pipeline } from './pipeline.js';

export async function executarTriagemLocal(
  db: DbClient, pipeline: Pipeline, config: AppConfig, inbox: string, clienteId?: string,
) {
  const clientes = (await db.clientes.list()).filter((cliente) => cliente.ativo && (!clienteId || cliente.id === clienteId));
  const job = await db.jobs.create({ tipo: 'manual_run' });
  const totais = { qtdOk: 0, qtdRevisao: 0, qtdErro: 0 };
  let falhou = false;
  try {
    for (const cliente of clientes) {
      const diretorio = path.join(inbox, cliente.id);
      const entradas = await readdir(diretorio, { withFileTypes: true }).catch((error: unknown) => {
        if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return [];
        throw error;
      });
      for (const entrada of entradas) {
        if (!entrada.isFile() || !/\.(pdf|xml)$/i.test(entrada.name)) continue;
        try {
          const arquivo = await open(path.join(diretorio, entrada.name));
          try {
            const info = await arquivo.stat();
            if (!info.isFile() || info.size === 0 || info.size > config.maxFileSizeBytes) {
              totais.qtdErro++;
              continue;
            }
            const dados = await arquivo.read(Buffer.alloc(info.size + 1));
            if (dados.bytesRead !== info.size) {
              totais.qtdErro++;
              continue;
            }
            const resultado = await pipeline.processar({
              buffer: dados.buffer.subarray(0, dados.bytesRead), clienteId: cliente.id,
              nomeArquivo: entrada.name, origem: 'local_folder',
            });
            if (resultado.duplicado) continue;
            if (resultado.status === 'erro') totais.qtdErro++;
            else if (resultado.status === 'aguardando_revisao') totais.qtdRevisao++;
            else totais.qtdOk++;
          } finally {
            await arquivo.close();
          }
        } catch {
          totais.qtdErro++;
        }
      }
    }
  } catch {
    falhou = true;
  }
  return db.jobs.finish(job.id, {
    ...totais, status: falhou ? 'failed' : 'completed',
    detalhes: falhou ? 'Não foi possível ler a pasta de entrada' : 'Triagem da pasta local concluída',
  });
}
