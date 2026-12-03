import { createRequire } from 'node:module';
import type { PdfTextResult } from './types.js';

/**
 * Extração de texto de PDF 100% local (pdf-parse). Nenhum documento sai da
 * máquina. PDFs escaneados retornam `texto: null` para que o pipeline acione
 * OCR; PDFs corrompidos retornam erro limpo (sem stack trace).
 */

interface PdfParseResultado {
  text?: string;
  numpages?: number;
}

type PdfParseFn = (dados: Buffer | Uint8Array, opcoes?: Record<string, unknown>) => Promise<PdfParseResultado>;

const require = createRequire(import.meta.url);
let pdfParseCarregado: PdfParseFn | null = null;

function carregarPdfParse(): PdfParseFn {
  if (!pdfParseCarregado) {
    // Importa o módulo interno para evitar o modo debug do index (que tenta
    // abrir um PDF de teste inexistente quando executado como ESM).
    pdfParseCarregado = require('pdf-parse/lib/pdf-parse.js') as PdfParseFn;
  }
  return pdfParseCarregado;
}

export async function extrairTextoPdf(buffer: Buffer): Promise<PdfTextResult> {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return { texto: null, paginas: 0, erro: 'Arquivo vazio' };
  }
  if (buffer.subarray(0, 5).toString('latin1') !== '%PDF-') {
    return { texto: null, paginas: 0, erro: 'Arquivo não é um PDF válido' };
  }

  try {
    // pdf.js (via pdf-parse) tem problemas com instâncias de Buffer em alguns
    // runtimes; uma cópia Uint8Array simples é universalmente aceita.
    const dados = new Uint8Array(buffer.byteLength);
    dados.set(buffer);
    const resultado = await carregarPdfParse()(dados);
    const texto = (resultado.text ?? '')
      .split('\u0000')
      .join('')
      .replace(/\r\n/g, '\n')
      .replace(/[ \t]+\n/g, '\n')
      .trim();
    return {
      texto: texto.length > 0 ? texto : null,
      paginas: resultado.numpages ?? 0,
      erro: null,
    };
  } catch {
    return { texto: null, paginas: 0, erro: 'PDF inválido ou corrompido' };
  }
}
