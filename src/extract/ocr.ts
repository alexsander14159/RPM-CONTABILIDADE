import path from 'node:path';
import type { OcrEngine, OcrResult } from './types.js';

/**
 * OCR local com tesseract.js (português + inglês).
 *
 * - 100% na máquina: apenas o download inicial dos modelos de idioma é feito
 *   pelo tesseract.js e fica em cache local (`OCR_CACHE_DIR`, default ./data/ocr).
 * - Falhas (modelo indisponível/offline, imagem inválida) retornam resultado
 *   limpo com `texto: null` e `erro`, sem lançar exceção no pipeline.
 */

export interface OcrOptions {
  idiomas?: string[];
  cachePath?: string;
  engine?: OcrEngine;
}

export interface Ocr {
  recognize(imagem: Buffer | string): Promise<OcrResult>;
}

async function engineTesseract(imagem: Buffer | string, idiomas: string[]): Promise<{ texto: string; confianca: number }> {
  const { createWorker } = await import('tesseract.js');
  const cachePath = process.env.OCR_CACHE_DIR ? path.resolve(process.env.OCR_CACHE_DIR) : path.resolve('./data/ocr');
  const worker = await createWorker(idiomas, 1, { cachePath });
  try {
    const resultado = await worker.recognize(imagem);
    const confianca = typeof resultado.data.confidence === 'number' ? resultado.data.confidence / 100 : 0;
    return { texto: resultado.data.text ?? '', confianca: Math.max(0, Math.min(1, confianca)) };
  } finally {
    await worker.terminate();
  }
}

export function createOcr(options: OcrOptions = {}): Ocr {
  const idiomas = options.idiomas ?? ['por', 'eng'];
  const engine = options.engine ?? engineTesseract;

  return {
    async recognize(imagem: Buffer | string): Promise<OcrResult> {
      if (typeof imagem === 'string' ? imagem.trim() === '' : !Buffer.isBuffer(imagem) || imagem.length === 0) {
        return { texto: null, confianca: 0, erro: 'Imagem vazia para OCR' };
      }
      try {
        const resultado = await engine(imagem, idiomas);
        const texto = (resultado.texto ?? '').split('\u0000').join('').trim();
        return {
          texto: texto.length > 0 ? texto : null,
          confianca: Number.isFinite(resultado.confianca) ? Math.max(0, Math.min(1, resultado.confianca)) : 0,
          erro: null,
        };
      } catch {
        return { texto: null, confianca: 0, erro: 'OCR indisponível (modelo local ausente ou imagem inválida)' };
      }
    },
  };
}

/** Instância padrão (tesseract.js local, por+eng). */
export const ocrPadrao: Ocr = createOcr();

export async function reconhecerTexto(imagem: Buffer | string): Promise<OcrResult> {
  return ocrPadrao.recognize(imagem);
}
