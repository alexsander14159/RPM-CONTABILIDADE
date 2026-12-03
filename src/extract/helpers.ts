import type { CampoInformado } from '../validate/rules.js';
import type { DocumentType, LancamentoDados, TextSource } from '../types.js';
import type { ExtracaoResultado } from './types.js';

/**
 * Utilidades compartilhadas pelos extratores.
 *
 * Princípio: o robô nunca inventa dado. Se um valor não for encontrado com
 * segurança, retornamos `null`, registramos um aviso e reduzimos a confiança.
 */

const ACENTOS: Record<string, string> = {
  a: 'aáàâãä',
  e: 'eéèêë',
  i: 'iíìîï',
  o: 'oóòôõö',
  u: 'uúùûü',
  c: 'cç',
  n: 'nñ',
};

function escaparRegex(texto: string): string {
  return texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Monta um trecho de regex tolerante a acentos/caixa para rótulos. */
export function rotuloRegex(rotulo: string): string {
  return rotulo
    .split('')
    .map((caractere) => {
      const base = caractere.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
      const alternativas = ACENTOS[base];
      if (alternativas) return `[${alternativas}]`;
      if (caractere === ' ') return '\\s+';
      return escaparRegex(caractere);
    })
    .join('\\s*');
}

/**
 * Procura o primeiro rótulo que casar e retorna o grupo 1 da captura.
 * `captura` é uma regex sem grupos externos; internamente vira grupo 1.
 */
export function buscarCampo(texto: string, rotulos: string[], captura: string): string | null {
  for (const rotulo of rotulos) {
    const regex = new RegExp(`(?:${rotuloRegex(rotulo)})\\s*[:.\\-]?\\s*(?:${captura})`, 'iu');
    const match = regex.exec(texto);
    const valor = match?.[1]?.trim();
    if (valor) return valor;
  }
  return null;
}

export function normalizarEspacos(texto: string): string {
  return texto.replace(/\s+/g, ' ').trim();
}

/** Remove sufixos de documentos que costumam grudar no nome extraído. */
export function limparNome(valor: string | null): string | null {
  if (!valor) return null;
  const limpo = normalizarEspacos(valor)
    .replace(/\s*(?:[-–|]\s*)?(?:CNPJ|CPF|CPF\/CNPJ|CNPJ\/CPF)\b.*$/i, '')
    .replace(/[;|,]+$/g, '')
    .trim();
  return limpo.length >= 2 ? limpo : null;
}

export const CAPTURA_CNPJ = String.raw`(\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2})`;
export const CAPTURA_CPF = String.raw`(\d{3}\.?\d{3}\.?\d{3}-?\d{2})`;
export const CAPTURA_CPF_CNPJ = String.raw`(\d{2,3}\.?\d{3}\.?\d{3}\/?\d{0,4}-?\d{0,2})`;
export const CAPTURA_VALOR = String.raw`(?:R\$\s*)?([\d]{1,3}(?:\.[\d]{3})+(?:,[\d]{2})?|[\d]+,[\d]{2}|[\d]+(?:\.\d{2})?)`;
export const CAPTURA_DATA = String.raw`(\d{1,2}\/\d{1,2}\/\d{2,4}|\d{4}-\d{2}-\d{2})`;
export const CAPTURA_DATA_OU_COMPETENCIA = String.raw`(\d{1,2}\/\d{1,2}\/\d{2,4}|\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{4})`;
export const CAPTURA_NOME = String.raw`([^\n\r]{3,90})`;

/**
 * Converte texto monetário brasileiro em centavos inteiros.
 * Aceita "R$ 1.234,56", "1234,56", "1234.56" e "1.234,56".
 * Retorna `null` quando não há número parseável (nunca assume zero).
 */
export function parseValorCentavos(entrada: string | null | undefined): number | null {
  if (!entrada) return null;
  let texto = entrada.replace(/R\$/gi, '').replace(/\s/g, '').replace(/[^\d.,-]/g, '');
  if (!texto) return null;

  const negativo = texto.startsWith('-');
  if (negativo) texto = texto.slice(1);

  const ultimaVirgula = texto.lastIndexOf(',');
  const ultimoPonto = texto.lastIndexOf('.');

  if (ultimaVirgula >= 0 && ultimoPonto >= 0) {
    if (ultimaVirgula > ultimoPonto) {
      texto = texto.replace(/\./g, '').replace(',', '.');
    } else {
      texto = texto.replace(/,/g, '');
    }
  } else if (ultimaVirgula >= 0) {
    const casas = texto.length - ultimaVirgula - 1;
    texto = casas <= 2 ? texto.replace(',', '.') : texto.replace(/,/g, '');
  } else if (ultimoPonto >= 0) {
    const casas = texto.length - ultimoPonto - 1;
    if (casas > 2) texto = texto.replace(/\./g, '');
  }

  if (!/^\d+(?:\.\d+)?$/.test(texto)) return null;
  const numero = Number(texto);
  if (!Number.isFinite(numero)) return null;
  return Math.round(numero * 100) * (negativo ? -1 : 1);
}

const MESES: Record<string, number> = {
  janeiro: 1,
  fevereiro: 2,
  marco: 3,
  abril: 4,
  maio: 5,
  junho: 6,
  julho: 7,
  agosto: 8,
  setembro: 9,
  outubro: 10,
  novembro: 11,
  dezembro: 12,
};

function montarData(ano: number, mes: number, dia: number): string | null {
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31) return null;
  const data = new Date(Date.UTC(ano, mes - 1, dia));
  if (data.getUTCFullYear() !== ano || data.getUTCMonth() !== mes - 1 || data.getUTCDate() !== dia) return null;
  return data.toISOString().slice(0, 10);
}

function normalizarTexto(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/**
 * Converte data brasileira, ISO ou "12 de maio de 2026" em AAAA-MM-DD.
 */
export function parseDataBr(entrada: string | null | undefined): string | null {
  if (!entrada) return null;
  const texto = entrada.trim();

  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(texto);
  if (iso) return montarData(Number(iso[1]), Number(iso[2]), Number(iso[3]));

  const br = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(texto);
  if (br) {
    const ano = Number(br[3]) < 100 ? 2000 + Number(br[3]) : Number(br[3]);
    return montarData(ano, Number(br[2]), Number(br[1]));
  }

  const extenso = /^(\d{1,2})\s+de\s+([a-z]+)\s+de\s+(\d{4})$/i.exec(texto);
  if (extenso) {
    const mes = MESES[normalizarTexto(extenso[2] ?? '')];
    if (mes) return montarData(Number(extenso[3]), mes, Number(extenso[1]));
  }

  return null;
}

/** Converte "05/2026", "2026-05" ou "maio/2026" em AAAA-MM. */
export function parseCompetencia(entrada: string | null | undefined): string | null {
  if (!entrada) return null;
  const texto = entrada.trim();
  const iso = /^(\d{4})-(\d{1,2})$/.exec(texto);
  if (iso) {
    const mes = Number(iso[2]);
    return mes >= 1 && mes <= 12 ? `${iso[1]}-${String(mes).padStart(2, '0')}` : null;
  }
  const br = /^(\d{1,2})\/(\d{4})$/.exec(texto);
  if (br) {
    const mes = Number(br[1]);
    return mes >= 1 && mes <= 12 ? `${br[2]}-${String(mes).padStart(2, '0')}` : null;
  }
  const extenso = /^([a-z]+)\/(\d{4})$/i.exec(texto);
  if (extenso) {
    const mes = MESES[normalizarTexto(extenso[1] ?? '')];
    if (mes) return `${extenso[2]}-${String(mes).padStart(2, '0')}`;
  }
  // Aceita data completa e aproveita apenas mês/ano.
  const data = parseDataBr(texto);
  return data ? data.slice(0, 7) : null;
}

/** Converte número com vírgula decimal ("312,5") em number. */
export function parseNumero(entrada: string | null | undefined): number | null {
  if (!entrada) return null;
  const texto = entrada.replace(/\s/g, '');
  const normalizado = texto.includes(',') && texto.includes('.')
    ? texto.replace(/\./g, '').replace(',', '.')
    : texto.replace(',', '.');
  const numero = Number(normalizado);
  return Number.isFinite(numero) ? numero : null;
}

export interface ValorEncontrado {
  valor: string;
  rotulo: string;
}

/** Retorna também qual rótulo casou — útil para explicar a extração. */
export function buscarCampoDetalhado(texto: string, rotulos: string[], captura: string): ValorEncontrado | null {
  for (const rotulo of rotulos) {
    const regex = new RegExp(`(?:${rotuloRegex(rotulo)})\\s*[:.\\-]?\\s*(?:${captura})`, 'iu');
    const match = regex.exec(texto);
    const valor = match?.[1]?.trim();
    if (valor) return { valor, rotulo };
  }
  return null;
}

/**
 * Adiciona um campo somente se houver valor. Campos são persistidos na tabela
 * `extracoes` e reaproveitados no cálculo de confiança.
 */
export function registrarCampo(
  campos: CampoInformado[],
  campo: string,
  valor: string | number | null,
  confianca: number,
): void {
  if (valor === null || valor === undefined) return;
  const texto = String(valor).trim();
  if (texto === '') return;
  campos.push({ campo, valor: texto, confianca: Number(confianca.toFixed(4)) });
}

/** Confiança da extração: média dos campos encontrados, com penalidade por ausência. */
export function calcularConfiancaExtracao(campos: CampoInformado[], obrigatorios: string[], teto = 0.99): number {
  if (campos.length === 0) return 0.1;
  const media = campos.reduce((total, campo) => total + campo.confianca, 0) / campos.length;
  const presentes = new Set(campos.map((campo) => campo.campo));
  const ausentes = obrigatorios.filter((campo) => !presentes.has(campo)).length;
  const confianca = Math.max(0.1, Math.min(teto, media - ausentes * 0.12));
  return Number(confianca.toFixed(4));
}

/** Monta o resultado padronizado a partir dos dados e campos extraídos. */
export function finalizarExtracao(params: {
  tipo: DocumentType;
  origemTexto: TextSource;
  dados: LancamentoDados;
  campos: CampoInformado[];
  obrigatorios: string[];
  avisos?: string[];
  teto?: number;
}): ExtracaoResultado {
  const avisos = [...(params.avisos ?? [])];
  const presentes = new Set(params.campos.map((campo) => campo.campo));
  for (const obrigatorio of params.obrigatorios) {
    if (!presentes.has(obrigatorio)) avisos.push(`Campo obrigatório não encontrado: ${obrigatorio}`);
  }
  return {
    tipo: params.tipo,
    origemTexto: params.origemTexto,
    dados: params.dados,
    campos: params.campos,
    confianca: calcularConfiancaExtracao(params.campos, params.obrigatorios, params.teto),
    avisos,
  };
}

/** Documento vazio (texto indisponível) — nunca preenche dados por suposição. */
export function extracaoVazia(tipo: DocumentType, origemTexto: TextSource, aviso: string): ExtracaoResultado {
  return {
    tipo,
    origemTexto,
    dados: {
      tipo,
      valor_centavos: null,
      data_vencimento: null,
      competencia: null,
      emitente_nome: null,
      emitente_documento: null,
      tomador_nome: null,
      tomador_documento: null,
      numero_documento: null,
      numero_rps: null,
      iss_centavos: null,
      matricula: null,
      consumo_kwh: null,
      consumo_m3: null,
      linha_digitavel: null,
      chave_nfe: null,
      observacoes: null,
    },
    campos: [],
    confianca: 0.1,
    avisos: [aviso],
  };
}
