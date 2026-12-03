import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { classificarDocumento, extensaoDe } from '../classify/classifier.js';
import { loadConfig } from '../config.js';
import { extrairTextoPdf } from '../extract/pdf.js';

const config = loadConfig();
for (const argumento of process.argv.slice(2)) {
  const nomeArquivo = path.basename(argumento);
  const extensao = extensaoDe(nomeArquivo);
  if (extensao !== 'xml' && extensao !== 'pdf') continue;
  const buffer = await readFile(argumento);
  if (buffer.length > config.maxFileSizeBytes) throw new Error('Arquivo acima do limite');
  const texto = extensao === 'xml' ? buffer.toString('utf8') : (await extrairTextoPdf(buffer)).texto;
  const { tipo, confianca } = classificarDocumento({ nomeArquivo, texto });
  console.log(JSON.stringify({ tipo, confianca }));
}
