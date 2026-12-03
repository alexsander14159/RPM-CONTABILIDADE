import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { expect, it } from 'vitest';
import { reconhecerPdfEscaneado } from '../../src/extract/pdf-ocr.js';
import { LocalDb } from '../../src/db/client.js';
import { createPipeline } from '../../src/pipeline.js';
import { loadConfig } from '../../src/config.js';

it.skipIf(!process.env.OCR_PDF_RENDERER || !process.env.OCR_LANG_PATH)(
  'reconhece texto de um PDF sintético que contém apenas uma imagem',
  async () => {
    const executavel = process.env.OCR_PDF_RENDERER;
    if (!executavel) throw new Error('Renderizador não configurado');
    const dir = await mkdtemp(path.join(os.tmpdir(), 'rpa-ocr-test-'));
    const db = new LocalDb('memory://');
    try {
      const original = await PDFDocument.create();
      const fonte = await original.embedFont(StandardFonts.Helvetica);
      original.addPage([450, 220]).drawText('Empresa Sintetica\nNota Fiscal de Servico\nValor dos Servicos: R$ 150,00', {
        x: 25, y: 170, size: 19, lineHeight: 27, font: fonte,
      });
      const arquivo = path.join(dir, 'origem.pdf');
      const prefixo = path.join(dir, 'imagem');
      await writeFile(arquivo, await original.save());
      await promisify(execFile)(executavel, ['-singlefile', '-r', '175', '-png', arquivo, prefixo], { timeout: 20_000 });
      const escaneado = await PDFDocument.create();
      const imagem = await escaneado.embedPng(await readFile(prefixo + '.png'));
      escaneado.addPage([450, 220]).drawImage(imagem, { x: 0, y: 0, width: 450, height: 220 });
      const buffer = Buffer.from(await escaneado.save({ useObjectStreams: false }));
      const resultado = await reconhecerPdfEscaneado(buffer);
      expect(resultado.erro).toBeNull();
      expect(resultado.texto).toContain('Empresa Sintetica');
      expect(resultado.texto).toContain('150,00');
      expect(resultado.confianca).toBeGreaterThan(0.5);
      const cliente = await db.clientes.create({ nome: 'Cliente OCR', email_padrao: 'ocr@example.test' });
      const pipeline = createPipeline({ db, config: { ...loadConfig(), storageDir: dir } });
      const processado = await pipeline.processar({ buffer, clienteId: cliente.id, nomeArquivo: 'nfse-scan.pdf', origem: 'upload' });
      expect(processado.documento).toMatchObject({ tipo: 'nfse_cg', origem_texto: 'ocr', status: 'aguardando_revisao' });
      expect(processado.documento.confianca_geral).toBeLessThan(0.9);
      expect((await db.documentos.detail(processado.documento.id, cliente.id))?.lancamento?.dados.valor_centavos).toBe(15000);
    } finally {
      await db.close();
      await rm(dir, { recursive: true, force: true });
    }
  },
  90_000,
);
