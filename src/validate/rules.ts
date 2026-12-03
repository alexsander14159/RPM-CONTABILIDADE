import type { DocumentType, LancamentoDados, TextSource, ValidationIssue, ValidationResult } from '../types.js';

/**
 * Validação determinística de documentos contábeis.
 *
 * Regras de Ouro aplicadas estritamente (AGENTS.md):
 *  1. confiança final < 0.90 → revisão humana;
 *  2. `desconhecido` e `pix_despesa` → revisão humana;
 *  3. PDF escaneado (origem_texto === 'ocr') → revisão humana;
 *  4. campo crítico inválido/ausente → revisão humana.
 *
 * A confiança final é calculada de forma documentada:
 *   - 85% média ponderada das confianças dos campos (crítico peso 1, secundário 0,4);
 *   - 15% confiança da classificação;
 *   - penalidade de 0,12 por campo crítico ausente e 0,03 por secundário ausente;
 *   - teto de 0,89 para OCR/Pix e 0,50 para desconhecido.
 * Nenhum dado é inventado: campo ausente permanece `null` e reduz a confiança.
 */

export const LIMIAR_CONFIANCA_PADRAO = 0.9;
export const VALOR_MAXIMO_CENTAVOS = 1_000_000_000; // R$ 10.000.000,00 — teto de plausibilidade

export type CampoChave = keyof LancamentoDados;

export interface CampoInformado {
  campo: string;
  valor: string | null;
  confianca: number;
}

export interface ValidationInput {
  tipo: DocumentType;
  origemTexto: TextSource;
  dados: LancamentoDados;
  campos?: CampoInformado[];
  confiancaClassificacao?: number;
  limiarConfianca?: number;
  /** Data de referência para plausibilidade (default: agora). */
  referencia?: Date;
}

export interface LinhaDigitavelResultado {
  valido: boolean;
  formato: 'bancario' | 'convenio' | null;
  motivo: string;
  valorCentavos: number | null;
  vencimento: string | null;
}

/* ------------------------------------------------------------------ */
/* Documentos fiscais: CPF / CNPJ                                      */
/* ------------------------------------------------------------------ */

export function somenteDigitos(valor: string | null | undefined): string {
  return (valor ?? '').replace(/\D/g, '');
}

export function validarCpf(cpf: string | null | undefined): boolean {
  const digitos = somenteDigitos(cpf);
  if (digitos.length !== 11) return false;
  if (/^(\d)\1{10}$/.test(digitos)) return false;

  const calcular = (base: string, pesos: number[]): number => {
    const soma = base.split('').reduce((total, digito, indice) => total + Number(digito) * (pesos[indice] ?? 0), 0);
    const resto = soma % 11;
    return resto < 2 ? 0 : 11 - resto;
  };

  const dv1 = calcular(digitos.slice(0, 9), [10, 9, 8, 7, 6, 5, 4, 3, 2]);
  const dv2 = calcular(digitos.slice(0, 10), [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
  return digitos === `${digitos.slice(0, 9)}${dv1}${dv2}`;
}

export function validarCnpj(cnpj: string | null | undefined): boolean {
  const digitos = somenteDigitos(cnpj);
  if (digitos.length !== 14) return false;
  if (/^(\d)\1{13}$/.test(digitos)) return false;

  const calcular = (base: string, pesos: number[]): number => {
    const soma = base.split('').reduce((total, digito, indice) => total + Number(digito) * (pesos[indice] ?? 0), 0);
    const resto = soma % 11;
    return resto < 2 ? 0 : 11 - resto;
  };

  const dv1 = calcular(digitos.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const dv2 = calcular(digitos.slice(0, 13), [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return digitos === `${digitos.slice(0, 12)}${dv1}${dv2}`;
}

export interface DocumentoFiscalResultado {
  valido: boolean;
  tipo: 'cpf' | 'cnpj' | null;
  motivo: string;
}

export function validarDocumentoFiscal(documento: string | null | undefined): DocumentoFiscalResultado {
  const digitos = somenteDigitos(documento);
  if (digitos.length === 0) return { valido: false, tipo: null, motivo: 'Documento fiscal ausente' };
  if (digitos.length === 11) {
    return { valido: validarCpf(digitos), tipo: 'cpf', motivo: validarCpf(digitos) ? 'CPF válido' : 'CPF inválido' };
  }
  if (digitos.length === 14) {
    return { valido: validarCnpj(digitos), tipo: 'cnpj', motivo: validarCnpj(digitos) ? 'CNPJ válido' : 'CNPJ inválido' };
  }
  return { valido: false, tipo: null, motivo: `Documento fiscal com ${digitos.length} dígitos (esperado 11 ou 14)` };
}

/* ------------------------------------------------------------------ */
/* Boleto: módulo 10 / módulo 11                                       */
/* ------------------------------------------------------------------ */

export function modulo10(digitos: string): number {
  let soma = 0;
  let peso = 2;
  for (let i = digitos.length - 1; i >= 0; i -= 1) {
    const produto = Number(digitos[i]) * peso;
    soma += produto >= 10 ? Math.floor(produto / 10) + (produto % 10) : produto;
    peso = peso === 2 ? 1 : 2;
  }
  return (10 - (soma % 10)) % 10;
}

export function modulo11Boleto(digitos: string): number {
  let soma = 0;
  let peso = 2;
  for (let i = digitos.length - 1; i >= 0; i -= 1) {
    soma += Number(digitos[i]) * peso;
    peso = peso === 9 ? 2 : peso + 1;
  }
  const resto = soma % 11;
  const dv = 11 - resto;
  return dv === 0 || dv === 10 || dv === 11 ? 1 : dv;
}

export function modulo11Convenio(digitos: string): number {
  let soma = 0;
  let peso = 2;
  for (let i = digitos.length - 1; i >= 0; i -= 1) {
    soma += Number(digitos[i]) * peso;
    peso = peso === 9 ? 2 : peso + 1;
  }
  const resto = soma % 11;
  const dv = 11 - resto;
  return dv === 0 || dv === 10 || dv === 11 ? 0 : dv;
}

const BASE_FATOR_1997 = Date.UTC(1997, 9, 7); // 07/10/1997
const BASE_FATOR_2025 = Date.UTC(2025, 1, 22); // reinício do fator FEBRABAN
const RESET_FATOR_2025 = Date.UTC(2025, 1, 22);

/**
 * Converte o fator de vencimento (4 dígitos) em data ISO.
 * Em 22/02/2025 a FEBRABAN reiniciou o fator em 1000; usamos a base antiga
 * quando ela resulta em data válida e a nova base para fatores >= 1000
 * posteriores ao reinício.
 */
export function fatorVencimentoParaData(fator: number, referencia: Date = new Date()): string | null {
  if (!Number.isInteger(fator) || fator <= 0) return null;
  const legado = BASE_FATOR_1997 + fator * 86_400_000;
  const novo = BASE_FATOR_2025 + (fator - 1000) * 86_400_000;
  const referenciaMs = Date.UTC(referencia.getUTCFullYear(), referencia.getUTCMonth(), referencia.getUTCDate());
  const escolhido = legado >= RESET_FATOR_2025 ? legado : referenciaMs >= RESET_FATOR_2025 && fator >= 1000 ? novo : legado;
  return new Date(escolhido).toISOString().slice(0, 10);
}

/**
 * Valida linha digitável de boleto:
 *  - 47 dígitos (bancário): 3 campos com DV módulo 10 + DV geral módulo 11;
 *  - 48 dígitos (convênio/arrecadação): 4 blocos de 12, DV por bloco
 *    (módulo 10 para blocos iniciados em 6/7, módulo 11 para 8/9).
 * Para boletos bancários também deriva valor e vencimento do código de barras.
 */
export function validarLinhaDigitavel(linha: string | null | undefined): LinhaDigitavelResultado {
  const digitos = somenteDigitos(linha);
  if (digitos.length === 47) {
    const campo1 = digitos.slice(0, 10);
    const campo2 = digitos.slice(10, 21);
    const campo3 = digitos.slice(21, 32);
    const dvGeral = digitos.slice(32, 33);
    const campo5 = digitos.slice(33, 47);
    const data1 = campo1.slice(0, 9);
    const data2 = campo2.slice(0, 10);
    const data3 = campo3.slice(0, 10);

    const dv1Ok = modulo10(data1) === Number(campo1[9]);
    const dv2Ok = modulo10(data2) === Number(campo2[10]);
    const dv3Ok = modulo10(data3) === Number(campo3[10]);
    if (!dv1Ok || !dv2Ok || !dv3Ok) {
      return {
        valido: false,
        formato: 'bancario',
        motivo: 'Dígito verificador de campo inválido (módulo 10)',
        valorCentavos: null,
        vencimento: null,
      };
    }

    const codigoBarras = `${data1.slice(0, 4)}${dvGeral}${data1.slice(4)}${data2}${data3}${campo5}`;
    const dvGeralOk = modulo11Boleto(codigoBarras.slice(0, 4) + codigoBarras.slice(5)) === Number(dvGeral);
    if (!dvGeralOk) {
      return {
        valido: false,
        formato: 'bancario',
        motivo: 'Dígito verificador geral inválido (módulo 11)',
        valorCentavos: null,
        vencimento: null,
      };
    }

    const fator = Number(campo5.slice(0, 4));
    const valorCentavos = Number(campo5.slice(4, 14));
    return {
      valido: true,
      formato: 'bancario',
      motivo: 'Linha digitável bancária válida',
      valorCentavos: Number.isFinite(valorCentavos) && valorCentavos > 0 ? valorCentavos : null,
      vencimento: fatorVencimentoParaData(fator),
    };
  }

  if (digitos.length === 48) {
    for (let bloco = 0; bloco < 4; bloco += 1) {
      const trecho = digitos.slice(bloco * 12, bloco * 12 + 12);
      const dados = trecho.slice(0, 11);
      const dv = Number(trecho[11]);
      const inicial = dados[0];
      const esperado = inicial === '6' || inicial === '7' ? modulo10(dados) : modulo11Convenio(dados);
      if (dv !== esperado) {
        return {
          valido: false,
          formato: 'convenio',
          motivo: `Dígito verificador inválido no bloco ${bloco + 1} (arrecadação/convênio)`,
          valorCentavos: null,
          vencimento: null,
        };
      }
    }
    return {
      valido: true,
      formato: 'convenio',
      motivo: 'Linha digitável de convênio/arrecadação válida',
      valorCentavos: null,
      vencimento: null,
    };
  }

  return {
    valido: false,
    formato: null,
    motivo: `Linha digitável com ${digitos.length} dígitos (esperado 47 ou 48)`,
    valorCentavos: null,
    vencimento: null,
  };
}

/** Valida a chave de acesso da NF-e (44 dígitos, DV módulo 11). */
export function validarChaveNfe(chave: string | null | undefined): boolean {
  const digitos = somenteDigitos(chave);
  if (digitos.length !== 44) return false;
  let soma = 0;
  let peso = 2;
  for (let i = 42; i >= 0; i -= 1) {
    soma += Number(digitos[i]) * peso;
    peso = peso === 9 ? 2 : peso + 1;
  }
  const resto = soma % 11;
  const dv = resto < 2 ? 0 : 11 - resto;
  return dv === Number(digitos[43]);
}

/* ------------------------------------------------------------------ */
/* Valores, datas e competência                                        */
/* ------------------------------------------------------------------ */

export interface ChecagemSimples {
  valido: boolean;
  motivo: string;
}

export function validarValorCentavos(valor: number | null | undefined): ChecagemSimples {
  if (valor === null || valor === undefined) return { valido: false, motivo: 'Valor ausente' };
  if (!Number.isInteger(valor)) return { valido: false, motivo: 'Valor deve estar em centavos inteiros' };
  if (valor <= 0) return { valido: false, motivo: 'Valor deve ser maior que zero' };
  if (valor > VALOR_MAXIMO_CENTAVOS) return { valido: false, motivo: 'Valor acima do teto de plausibilidade' };
  return { valido: true, motivo: 'Valor válido' };
}

const ANO_MINIMO = 2000;

export function validarDataIso(data: string | null | undefined, referencia: Date = new Date()): ChecagemSimples {
  if (!data) return { valido: false, motivo: 'Data ausente' };
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(data);
  if (!match) return { valido: false, motivo: 'Data fora do formato ISO (AAAA-MM-DD)' };
  const ano = Number(match[1]);
  const mes = Number(match[2]);
  const dia = Number(match[3]);
  const timestamp = Date.UTC(ano, mes - 1, dia);
  const verificacao = new Date(timestamp);
  if (verificacao.getUTCFullYear() !== ano || verificacao.getUTCMonth() !== mes - 1 || verificacao.getUTCDate() !== dia) {
    return { valido: false, motivo: 'Data inexistente no calendário' };
  }
  if (ano < ANO_MINIMO) return { valido: false, motivo: `Data anterior a ${ANO_MINIMO}` };
  const limite = new Date(Date.UTC(referencia.getUTCFullYear() + 2, referencia.getUTCMonth(), referencia.getUTCDate()));
  if (verificacao.getTime() > limite.getTime()) return { valido: false, motivo: 'Data futura além de 2 anos' };
  return { valido: true, motivo: 'Data plausível' };
}

export function validarCompetencia(competencia: string | null | undefined, referencia: Date = new Date()): ChecagemSimples {
  if (!competencia) return { valido: false, motivo: 'Competência ausente' };
  const match = /^(\d{4})-(\d{2})$/.exec(competencia);
  if (!match) return { valido: false, motivo: 'Competência deve estar no formato AAAA-MM' };
  const ano = Number(match[1]);
  const mes = Number(match[2]);
  if (mes < 1 || mes > 12) return { valido: false, motivo: 'Mês de competência inválido' };
  if (ano < ANO_MINIMO) return { valido: false, motivo: `Competência anterior a ${ANO_MINIMO}` };
  if (ano > referencia.getUTCFullYear() + 1) return { valido: false, motivo: 'Competência futura além de 1 ano' };
  return { valido: true, motivo: 'Competência plausível' };
}

export interface IssResultado extends ChecagemSimples {
  taxa: number | null;
}

/**
 * Conferência de ISS: não pode ser negativo nem maior que o valor total.
 * A alíquota efetiva é comparada com a faixa legal usual (0,5% a 20%);
 * fora dela o documento continua válido, mas gera alerta não crítico.
 */
export function validarIss(issCentavos: number | null | undefined, valorCentavos: number | null | undefined): IssResultado {
  if (issCentavos === null || issCentavos === undefined) return { valido: true, motivo: 'ISS não informado', taxa: null };
  if (!Number.isInteger(issCentavos)) return { valido: false, motivo: 'ISS deve estar em centavos inteiros', taxa: null };
  if (issCentavos < 0) return { valido: false, motivo: 'ISS negativo', taxa: null };
  if (valorCentavos === null || valorCentavos === undefined || valorCentavos <= 0) {
    return { valido: true, motivo: 'ISS sem valor total para conferência', taxa: null };
  }
  if (issCentavos > valorCentavos) return { valido: false, motivo: 'ISS maior que o valor total', taxa: null };
  const taxa = issCentavos / valorCentavos;
  if (taxa > 0.2) return { valido: false, motivo: 'Alíquota de ISS acima de 20%', taxa };
  if (taxa > 0 && taxa < 0.005) return { valido: true, motivo: 'Alíquota de ISS abaixo da faixa usual (0,5%–20%)', taxa };
  return { valido: true, motivo: 'ISS consistente', taxa };
}

/* ------------------------------------------------------------------ */
/* Especificação de campos críticos por tipo                           */
/* ------------------------------------------------------------------ */

interface Requisito {
  campos: CampoChave[];
  rotulo: string;
  critico: boolean;
  peso: number;
}

const REQUISITOS: Record<DocumentType, Requisito[]> = {
  nfse_cg: [
    { campos: ['emitente_nome'], rotulo: 'Prestador', critico: true, peso: 1 },
    { campos: ['emitente_documento'], rotulo: 'CNPJ do prestador', critico: true, peso: 1 },
    { campos: ['valor_centavos'], rotulo: 'Valor total', critico: true, peso: 1 },
    { campos: ['competencia'], rotulo: 'Competência', critico: true, peso: 1 },
    { campos: ['numero_documento', 'numero_rps'], rotulo: 'Número da NFS-e/RPS', critico: true, peso: 1 },
    { campos: ['iss_centavos'], rotulo: 'ISS', critico: false, peso: 0.4 },
    { campos: ['tomador_nome'], rotulo: 'Tomador', critico: false, peso: 0.4 },
  ],
  energisa: [
    { campos: ['valor_centavos'], rotulo: 'Valor total', critico: true, peso: 1 },
    { campos: ['data_vencimento'], rotulo: 'Vencimento', critico: true, peso: 1 },
    { campos: ['matricula'], rotulo: 'Matrícula', critico: true, peso: 1 },
    { campos: ['consumo_kwh'], rotulo: 'Consumo kWh', critico: false, peso: 0.4 },
    { campos: ['emitente_nome'], rotulo: 'Emitente', critico: false, peso: 0.4 },
  ],
  cagepa: [
    { campos: ['valor_centavos'], rotulo: 'Valor total', critico: true, peso: 1 },
    { campos: ['data_vencimento'], rotulo: 'Vencimento', critico: true, peso: 1 },
    { campos: ['matricula'], rotulo: 'Matrícula', critico: true, peso: 1 },
    { campos: ['consumo_m3'], rotulo: 'Consumo m³', critico: false, peso: 0.4 },
    { campos: ['emitente_nome'], rotulo: 'Emitente', critico: false, peso: 0.4 },
  ],
  boleto: [
    { campos: ['linha_digitavel'], rotulo: 'Linha digitável', critico: true, peso: 1 },
    { campos: ['valor_centavos'], rotulo: 'Valor', critico: true, peso: 1 },
    { campos: ['data_vencimento'], rotulo: 'Vencimento', critico: true, peso: 1 },
    { campos: ['emitente_nome'], rotulo: 'Cedente', critico: false, peso: 0.4 },
    { campos: ['numero_documento'], rotulo: 'Nosso número', critico: false, peso: 0.4 },
  ],
  nfe_xml: [
    { campos: ['chave_nfe'], rotulo: 'Chave de acesso', critico: true, peso: 1 },
    { campos: ['emitente_nome'], rotulo: 'Emitente', critico: true, peso: 1 },
    { campos: ['emitente_documento'], rotulo: 'CNPJ do emitente', critico: true, peso: 1 },
    { campos: ['valor_centavos'], rotulo: 'Valor total', critico: true, peso: 1 },
    { campos: ['data_vencimento'], rotulo: 'Vencimento', critico: false, peso: 0.4 },
    { campos: ['numero_documento'], rotulo: 'Número da NF-e', critico: false, peso: 0.4 },
  ],
  pix_despesa: [
    { campos: ['valor_centavos'], rotulo: 'Valor', critico: true, peso: 1 },
    { campos: ['data_vencimento'], rotulo: 'Data do Pix', critico: true, peso: 1 },
    { campos: ['emitente_nome'], rotulo: 'Favorecido', critico: false, peso: 0.4 },
  ],
  desconhecido: [],
};

function valorDoCampo(dados: LancamentoDados, campo: CampoChave): string | null {
  const valor = dados[campo];
  if (valor === undefined || valor === null) return null;
  return String(valor);
}

function campoPreenchido(valor: string | null): boolean {
  return valor !== null && valor.trim() !== '';
}

export interface ConfiancaDetalhada {
  confiancaFinal: number;
  confiancaCampos: number;
  confiancaClassificacao: number;
  penalidades: number;
  tetoAplicado: number | null;
  detalhes: string[];
}

/**
 * Cálculo da confiança documentado no topo do arquivo. Exposto separadamente
 * para permitir auditoria/testes sem depender das regras de revisão.
 */
export function calcularConfianca(
  input: Pick<ValidationInput, 'tipo' | 'origemTexto' | 'dados' | 'campos' | 'confiancaClassificacao'>,
): ConfiancaDetalhada {
  const requisitos = REQUISITOS[input.tipo];
  const confiancasInformadas = new Map<string, number>();
  for (const campo of input.campos ?? []) {
    if (campo.valor !== null && campo.valor.trim() !== '' && Number.isFinite(campo.confianca)) {
      confiancasInformadas.set(campo.campo, Math.min(1, Math.max(0, campo.confianca)));
    }
  }

  let somaPesos = 0;
  let somaPonderada = 0;
  let penalidades = 0;
  const detalhes: string[] = [];

  for (const requisito of requisitos) {
    const preenchidos = requisito.campos
      .map((campo) => ({ campo, valor: valorDoCampo(input.dados, campo) }))
      .filter((item) => campoPreenchido(item.valor));
    const confiancaBase = preenchidos.length > 0 ? 0.95 : 0;
    const confiancaInformada = preenchidos
      .map((item) => confiancasInformadas.get(item.campo))
      .filter((valor): valor is number => valor !== undefined);
    const confianca = confiancaInformada.length > 0 ? Math.min(...confiancaInformada) : confiancaBase;

    somaPesos += requisito.peso;
    somaPonderada += confianca * requisito.peso;

    if (preenchidos.length === 0) {
      const valorPenalidade = requisito.critico ? 0.12 : 0.03;
      penalidades += valorPenalidade;
      detalhes.push(`Campo ${requisito.rotulo} ausente (-${valorPenalidade.toFixed(2)})`);
    }
  }

  const confiancaCampos = somaPesos > 0 ? somaPonderada / somaPesos : 0.5;
  const confiancaClassificacao = Math.min(1, Math.max(0, input.confiancaClassificacao ?? 0.8));
  let confiancaFinal = 0.85 * confiancaCampos + 0.15 * confiancaClassificacao - penalidades;

  let tetoAplicado: number | null = null;
  if (input.origemTexto === 'ocr') tetoAplicado = 0.89;
  if (input.tipo === 'pix_despesa') tetoAplicado = Math.min(tetoAplicado ?? 1, 0.89);
  if (input.tipo === 'desconhecido') tetoAplicado = Math.min(tetoAplicado ?? 1, 0.5);
  if (tetoAplicado !== null && confiancaFinal > tetoAplicado) {
    detalhes.push(`Confiança limitada a ${tetoAplicado.toFixed(2)} por regra de segurança`);
    confiancaFinal = tetoAplicado;
  }

  confiancaFinal = Number(Math.min(1, Math.max(0, confiancaFinal)).toFixed(4));
  return {
    confiancaFinal,
    confiancaCampos: Number(confiancaCampos.toFixed(4)),
    confiancaClassificacao: Number(confiancaClassificacao.toFixed(4)),
    penalidades: Number(penalidades.toFixed(4)),
    tetoAplicado,
    detalhes,
  };
}

/* ------------------------------------------------------------------ */
/* Validação integrada                                                 */
/* ------------------------------------------------------------------ */

export function validateDocumento(input: ValidationInput): ValidationResult {
  const referencia = input.referencia ?? new Date();
  const limiar = input.limiarConfianca ?? LIMIAR_CONFIANCA_PADRAO;
  const issues: ValidationIssue[] = [];
  const motivos: string[] = [];
  const dados = input.dados;

  // Campos obrigatórios por tipo (regra de ouro #3).
  for (const requisito of REQUISITOS[input.tipo]) {
    if (!requisito.critico) continue;
    const preenchido = requisito.campos.some((campo) => campoPreenchido(valorDoCampo(dados, campo)));
    if (!preenchido) {
      issues.push({
        campo: requisito.campos[0] ?? 'desconhecido',
        codigo: 'campo_obrigatorio_ausente',
        mensagem: `${requisito.rotulo} é obrigatório e não foi extraído`,
        critico: true,
      });
    }
  }

  if (input.tipo === 'nfse_cg') {
    const competencia = dados.competencia;
    if (competencia !== null && competencia !== undefined) {
      const checagem = validarCompetencia(competencia, referencia);
      if (!checagem.valido) {
        issues.push({ campo: 'competencia', codigo: 'competencia_invalida', mensagem: checagem.motivo, critico: true });
      }
    }
  }

  // Valores monetários sempre em centavos inteiros (> 0).
  if (dados.valor_centavos !== null && dados.valor_centavos !== undefined) {
    for (const campo of ['valor_centavos', 'iss_centavos'] as const) {
      const valor = dados[campo];
      if (valor === null || valor === undefined) continue;
      const checagem = validarValorCentavos(valor);
      if (!checagem.valido) {
        issues.push({
          campo,
          codigo: campo === 'valor_centavos' ? 'valor_invalido' : 'iss_invalido',
          mensagem: checagem.motivo,
          critico: campo === 'valor_centavos',
        });
      }
    }
  }

  // Datas plausíveis.
  if (dados.data_vencimento !== null && dados.data_vencimento !== undefined) {
    const checagem = validarDataIso(dados.data_vencimento, referencia);
    if (!checagem.valido) {
      issues.push({ campo: 'data_vencimento', codigo: 'data_invalida', mensagem: checagem.motivo, critico: true });
    }
  }

  // CPF/CNPJ com dígito verificador.
  for (const campo of ['emitente_documento', 'tomador_documento'] as const) {
    const documento = dados[campo];
    if (documento === null || documento === undefined || documento.trim() === '') continue;
    const checagem = validarDocumentoFiscal(documento);
    if (!checagem.valido) {
      issues.push({ campo, codigo: 'documento_fiscal_invalido', mensagem: `${campo}: ${checagem.motivo}`, critico: true });
    }
  }

  // Linha digitável e chave NF-e.
  if (dados.linha_digitavel !== null && dados.linha_digitavel !== undefined && dados.linha_digitavel.trim() !== '') {
    const checagem = validarLinhaDigitavel(dados.linha_digitavel);
    if (!checagem.valido) {
      issues.push({ campo: 'linha_digitavel', codigo: 'linha_digitavel_invalida', mensagem: checagem.motivo, critico: true });
    }
  }
  if (dados.chave_nfe !== null && dados.chave_nfe !== undefined && dados.chave_nfe.trim() !== '') {
    if (!validarChaveNfe(dados.chave_nfe)) {
      issues.push({ campo: 'chave_nfe', codigo: 'chave_nfe_invalida', mensagem: 'Chave de acesso NF-e inválida (44 dígitos/DV)', critico: true });
    }
  }

  // Conferência de ISS.
  if (dados.iss_centavos !== null && dados.iss_centavos !== undefined) {
    const iss = validarIss(dados.iss_centavos, dados.valor_centavos);
    if (!iss.valido) {
      issues.push({ campo: 'iss_centavos', codigo: 'iss_invalido', mensagem: iss.motivo, critico: true });
    } else if (iss.taxa !== null && iss.taxa > 0 && iss.taxa < 0.005) {
      issues.push({ campo: 'iss_centavos', codigo: 'iss_fora_da_faixa', mensagem: iss.motivo, critico: false });
    }
  }

  // Consumos/medidas não podem ser negativos.
  for (const campo of ['consumo_kwh', 'consumo_m3'] as const) {
    const valor = dados[campo];
    if (valor !== null && valor !== undefined && (!Number.isFinite(valor) || valor < 0)) {
      issues.push({ campo, codigo: 'consumo_invalido', mensagem: 'Consumo não pode ser negativo', critico: true });
    }
  }

  const confianca = calcularConfianca(input);

  // Regra de ouro #1
  if (confianca.confiancaFinal < limiar) {
    motivos.push(`Confiança ${(confianca.confiancaFinal * 100).toFixed(1)}% abaixo do limiar de ${(limiar * 100).toFixed(0)}%`);
  }
  // Regra de ouro #2
  if (input.tipo === 'desconhecido') motivos.push('Tipo de documento desconhecido');
  if (input.tipo === 'pix_despesa') motivos.push('Comprovante Pix exige revisão humana obrigatória');
  // Regra de ouro #3
  if (input.origemTexto === 'ocr') motivos.push('Documento lido por OCR (PDF escaneado)');
  // Regra de ouro #4
  const criticos = issues.filter((issue) => issue.critico);
  for (const issue of criticos) motivos.push(`${issue.campo}: ${issue.mensagem}`);

  const exige_revisao =
    input.tipo === 'desconhecido' ||
    input.tipo === 'pix_despesa' ||
    input.origemTexto === 'ocr' ||
    confianca.confiancaFinal < limiar ||
    criticos.length > 0;

  return {
    valido: criticos.length === 0,
    confianca_final: confianca.confiancaFinal,
    exige_revisao,
    motivos: Array.from(new Set(motivos)),
    issues,
  };
}
