import { execFile } from 'node:child_process';
import { access, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { OcrResult } from './types.js';

const executar = promisify(execFile);

export async function reconhecerPdfEscaneado(pdf: Buffer): Promise<OcrResult> {
  const executavel = process.env.OCR_PDF_RENDERER;
  const modelos = process.env.OCR_LANG_PATH;
  if (!executavel || !modelos || !path.isAbsolute(executavel) || !path.isAbsolute(modelos)) {
    return { texto: null, confianca: 0, erro: 'OCR local ainda não configurado' };
  }

  let diretorio: string | undefined;
  try {
    await Promise.all([access(path.join(modelos, 'por.traineddata')), access(executavel)]);
    diretorio = await mkdtemp(path.join(os.tmpdir(), 'rpa-ocr-'));
    const entrada = path.join(diretorio, 'documento.pdf');
    await writeFile(entrada, pdf);
    await executar(executavel, ['-f', '1', '-l', '3', '-scale-to', '2100', '-png', entrada, path.join(diretorio, 'pagina')], {
      timeout: 30_000, maxBuffer: 64 * 1024, windowsHide: true,
    });
    const arquivos = (await readdir(diretorio)).filter((nome) => /^pagina-\d+\.png$/.test(nome))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    if (!arquivos.length) return { texto: null, confianca: 0, erro: 'PDF sem páginas renderizadas' };

    const { createWorker } = await import('tesseract.js');
    const worker = await createWorker('por', 1, { langPath: modelos, gzip: false, cacheMethod: 'none' });
    try {
      const textos: string[] = [];
      let confianca = 0;
      for (const arquivo of arquivos) {
        const imagem = await readFile(path.join(diretorio, arquivo));
        const { data } = await worker.recognize(imagem);
        textos.push(data.text.replace(/\0/g, '').trim());
        confianca += data.confidence;
      }
      const texto = textos.filter(Boolean).join('\n');
      return { texto: texto || null, confianca: Math.max(0, Math.min(1, confianca / arquivos.length / 100)), erro: null };
    } finally {
      await worker.terminate();
    }
  } catch {
    return { texto: null, confianca: 0, erro: 'Falha durante o OCR local' };
  } finally {
    if (diretorio) await rm(diretorio, { recursive: true, force: true });
  }
}
