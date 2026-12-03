import { ImapFlow, type MessageStructureObject } from 'imapflow';
import type { AppConfig } from './config.js';
import type { DbClient } from './db/client.js';
import type { Pipeline } from './pipeline.js';

type Caixa = Pick<ImapFlow, 'connect' | 'close' | 'getMailboxLock' | 'search' | 'fetchAll' | 'download'>;

function* anexos(node: MessageStructureObject): Generator<{ parte: string; nome: string }> {
  const nome = node.dispositionParameters?.filename ?? node.parameters?.name;
  if (node.part && nome && /\.(pdf|xml)$/i.test(nome)) yield { parte: node.part, nome };
  for (const child of node.childNodes ?? []) yield* anexos(child);
}

export async function executarTriagemImap(
  db: DbClient, pipeline: Pipeline, config: AppConfig, clienteId: string,
  caixa: Caixa = new ImapFlow({
    host: config.imap.host, port: config.imap.port, secure: true,
    auth: { user: config.imap.user, pass: config.imap.pass },
    logger: false, connectionTimeout: 10_000, socketTimeout: 30_000,
  }),
) {
  if (!config.imap.secure) throw new Error('IMAP exige TLS');
  if (!(await db.clientes.findById(clienteId))?.ativo) throw new Error('Cliente IMAP indisponível');
  const job = await db.jobs.create({ tipo: 'daily_ingest' });
  const totais = { qtdOk: 0, qtdRevisao: 0, qtdErro: 0 };
  let falhou = false;
  try {
    await caixa.connect();
    const lock = await caixa.getMailboxLock(config.imap.mailbox, { readOnly: true });
    try {
      const uids = await caixa.search({ since: new Date(Date.now() - 30 * 86_400_000) }, { uid: true });
      if (uids && uids.length > 0) {
        const mensagens = await caixa.fetchAll(uids.slice(-100), { envelope: true, bodyStructure: true }, { uid: true });
        for (const mensagem of mensagens) {
          const remetente = mensagem.envelope?.from?.[0]?.address?.trim().toLowerCase();
          if (!remetente || !config.imap.allowedSenders.includes(remetente) || !mensagem.bodyStructure) continue;
          for (const { parte, nome } of anexos(mensagem.bodyStructure)) {
            try {
              const limite = config.maxFileSizeBytes;
              const { meta, content } = await caixa.download(String(mensagem.uid), parte, { uid: true, maxBytes: limite + 1 });
              if (meta.expectedSize > limite) {
                content.destroy();
                totais.qtdErro++;
                continue;
              }
              const chunks: Buffer[] = [];
              let tamanho = 0;
              for await (const chunk of content) {
                const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
                tamanho += bytes.length;
                if (tamanho > limite) break;
                chunks.push(bytes);
              }
              if (tamanho > limite) {
                totais.qtdErro++;
                continue;
              }
              const resultado = await pipeline.processar({ clienteId, nomeArquivo: nome, buffer: Buffer.concat(chunks), origem: 'email' });
              if (resultado.duplicado) continue;
              if (resultado.status === 'erro') totais.qtdErro++;
              else if (resultado.status === 'aguardando_revisao') totais.qtdRevisao++;
              else totais.qtdOk++;
            } catch {
              totais.qtdErro++;
            }
          }
        }
      }
    } finally {
      lock.release();
    }
  } catch {
    falhou = true;
  } finally {
    caixa.close();
  }
  return db.jobs.finish(job.id, {
    ...totais, status: falhou ? 'failed' : 'completed',
    detalhes: falhou ? 'Falha na conexão ou leitura IMAP' : 'Triagem da caixa IMAP concluída',
  });
}
