import type { DocumentType } from '../types.js';

/**
 * Regras determinísticas de classificação documental.
 *
 * Cada palavra-chave possui um peso. O classificador soma os pesos das
 * ocorrências no texto normalizado (sem acentos/caixa) e no nome do arquivo.
 * Empates são resolvidos pela `prioridade` (maior vence). Documentos que não
 * atingem `PONTUACAO_MINIMA` são classificados como `desconhecido`.
 *
 * Termos já devem estar normalizados (minúsculos e sem acentos). `m³` não é
 * removido por NFD, por isso aparece explicitamente.
 */

export interface RuleKeyword {
  termo: string;
  peso: number;
}

export interface ClassificationRule {
  tipo: Exclude<DocumentType, 'desconhecido'>;
  prioridade: number;
  extensoes?: string[];
  keywords: RuleKeyword[];
}

export const PONTUACAO_MINIMA = 1.5;

export const CLASSIFICATION_RULES: readonly ClassificationRule[] = [
  {
    tipo: 'nfe_xml',
    prioridade: 100,
    extensoes: ['xml'],
    keywords: [
      { termo: 'infnfe', peso: 3 },
      { termo: 'nfeproc', peso: 2.5 },
      { termo: '<nfe', peso: 2 },
      { termo: 'chave de acesso', peso: 1.5 },
      { termo: 'nota fiscal eletronica', peso: 1.5 },
    ],
  },
  {
    tipo: 'nfse_cg',
    prioridade: 90,
    keywords: [
      { termo: 'nota fiscal de servico', peso: 2.5 },
      { termo: 'nota fiscal de servicos', peso: 2.5 },
      { termo: 'nfse', peso: 2 },
      { termo: 'prefeitura de campina grande', peso: 2.5 },
      { termo: 'campina grande', peso: 1 },
      { termo: 'issqn', peso: 1.5 },
      { termo: 'imposto sobre servicos', peso: 1.5 },
      { termo: 'numero do rps', peso: 1.5 },
      { termo: 'rps', peso: 0.75 },
    ],
  },
  {
    tipo: 'energisa',
    prioridade: 80,
    keywords: [
      { termo: 'energisa', peso: 3 },
      { termo: 'conta de energia', peso: 2.5 },
      { termo: 'energia eletrica', peso: 1.5 },
      { termo: 'consumo de energia', peso: 1.5 },
      { termo: 'kwh', peso: 1 },
      { termo: 'leitura anterior', peso: 1 },
    ],
  },
  {
    tipo: 'cagepa',
    prioridade: 80,
    keywords: [
      { termo: 'cagepa', peso: 3 },
      { termo: 'conta de agua', peso: 2.5 },
      { termo: 'consumo de agua', peso: 1.5 },
      { termo: 'hidrometro', peso: 1.5 },
      { termo: 'm3', peso: 0.5 },
      { termo: 'm³', peso: 0.5 },
    ],
  },
  {
    tipo: 'pix_despesa',
    prioridade: 70,
    keywords: [
      { termo: 'comprovante de transferencia', peso: 2.5 },
      { termo: 'chave pix', peso: 2.5 },
      { termo: 'end to end', peso: 2 },
      { termo: 'comprovante pix', peso: 2.5 },
      { termo: 'pix', peso: 1.5 },
      { termo: 'transferencia realizada', peso: 1.5 },
      { termo: 'pagamento realizado', peso: 1 },
    ],
  },
  {
    tipo: 'boleto',
    prioridade: 40,
    keywords: [
      { termo: 'boleto', peso: 2 },
      { termo: 'linha digitavel', peso: 2 },
      { termo: 'codigo de barras', peso: 1.5 },
      { termo: 'beneficiario', peso: 1 },
      { termo: 'cedente', peso: 1 },
      { termo: 'nosso numero', peso: 1 },
    ],
  },
];
