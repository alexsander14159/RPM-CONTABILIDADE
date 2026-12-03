import type { DocumentType } from '../types.js';
import { CLASSIFICATION_RULES, PONTUACAO_MINIMA, type ClassificationRule } from './rules.js';

export interface ClassificationInput {
  nomeArquivo: string;
  texto?: string | null;
  /** Extensão sem ponto (ex.: `pdf`, `xml`). Inferida do nome quando omitida. */
  extensao?: string | null;
}

export interface ClassificationResult {
  tipo: DocumentType;
  /** 0 a 1 — confiança da classificação (não substitui a confiança da extração). */
  confianca: number;
  motivo: string;
  pontuacao: number;
  /** Palavras-chave que efetivamente casaram, para auditoria. */
  evidencias: string[];
}

/** Remove acentos e normaliza caixa para comparação determinística. */
export function normalizarTexto(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function extensaoDe(nomeArquivo: string): string {
  const base = nomeArquivo.split(/[\\/]/).pop() ?? nomeArquivo;
  const partes = base.split('.');
  if (partes.length < 2) return '';
  return (partes[partes.length - 1] ?? '').toLowerCase();
}

interface ScoredRule {
  regra: ClassificationRule;
  pontuacao: number;
  evidencias: string[];
}

function pontuarRegra(regra: ClassificationRule, textoNormalizado: string, extensao: string): ScoredRule {
  let pontuacao = 0;
  const evidencias: string[] = [];

  if (regra.extensoes && extensao && regra.extensoes.includes(extensao)) {
    pontuacao += 2;
    evidencias.push(`extensão .${extensao}`);
  }

  for (const keyword of regra.keywords) {
    if (textoNormalizado.includes(keyword.termo)) {
      pontuacao += keyword.peso;
      evidencias.push(keyword.termo);
    }
  }

  return { regra, pontuacao, evidencias };
}

/**
 * Classificação determinística: maior pontuação vence; empate resolvido pela
 * prioridade da regra. Nunca usa LLM ou serviço externo.
 */
export function classificarDocumento(input: ClassificationInput): ClassificationResult {
  const extensao = (input.extensao ?? extensaoDe(input.nomeArquivo)).replace(/^\./, '').toLowerCase();
  const nomeNormalizado = normalizarTexto(input.nomeArquivo);
  const textoNormalizado = normalizarTexto(input.texto ?? '');
  // O nome do arquivo é um sinal válido (ex.: `boleto-fornecedor.pdf`).
  const candidatos: ScoredRule[] = CLASSIFICATION_RULES.map((regra) => {
    const noTexto = pontuarRegra(regra, textoNormalizado, extensao);
    const noNome = pontuarRegra(regra, nomeNormalizado, '');
    const pontuacao = noTexto.pontuacao + noNome.pontuacao;
    const evidencias = Array.from(new Set([...noTexto.evidencias, ...noNome.evidencias]));
    return { regra, pontuacao: Number(pontuacao.toFixed(2)), evidencias };
  });

  candidatos.sort((a, b) => b.pontuacao - a.pontuacao || b.regra.prioridade - a.regra.prioridade);
  const melhor = candidatos[0];

  if (!melhor || melhor.pontuacao < PONTUACAO_MINIMA) {
    return {
      tipo: 'desconhecido',
      confianca: 0.2,
      motivo: 'Nenhuma regra de classificação atingiu a pontuação mínima',
      pontuacao: melhor?.pontuacao ?? 0,
      evidencias: [],
    };
  }

  const confianca = Math.min(0.99, Number((0.55 + 0.1 * melhor.pontuacao).toFixed(2)));
  return {
    tipo: melhor.regra.tipo,
    confianca,
    motivo: `Regra ${melhor.regra.tipo} (pontuação ${melhor.pontuacao}): ${melhor.evidencias.join(', ') || 'sem evidências textuais'}`,
    pontuacao: melhor.pontuacao,
    evidencias: melhor.evidencias,
  };
}
