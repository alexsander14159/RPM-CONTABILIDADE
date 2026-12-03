import type { DocumentType, LancamentoDados, TextSource } from '../types.js';
import type { CampoInformado } from '../validate/rules.js';

/** Resultado padronizado de qualquer extrator. */
export interface ExtracaoResultado {
  tipo: DocumentType;
  origemTexto: TextSource;
  dados: LancamentoDados;
  campos: CampoInformado[];
  /** 0 a 1 — confiança apenas da extração (a validação recalcula com pesos). */
  confianca: number;
  avisos: string[];
}

export interface PdfTextResult {
  texto: string | null;
  paginas: number;
  erro: string | null;
}

export interface OcrResult {
  texto: string | null;
  confianca: number;
  erro: string | null;
}

export interface OcrEngine {
  (imagem: Buffer | string, idiomas: string[]): Promise<{ texto: string; confianca: number }>;
}

export const DADOS_VAZIOS: LancamentoDados = {
  tipo: 'desconhecido',
  valor_centavos: null,
  data_vencimento: null,
  competencia: null,
  emitente_nome: null,
  emitente_documento: null,
};
