import type { CampoInformado } from '../validate/rules.js';
import type { TextSource } from '../types.js';
import { validarLinhaDigitavel } from '../validate/rules.js';
import {
  CAPTURA_CPF_CNPJ,
  CAPTURA_DATA,
  CAPTURA_NOME,
  CAPTURA_VALOR,
  buscarCampo,
  finalizarExtracao,
  limparNome,
  normalizarEspacos,
  parseDataBr,
  parseValorCentavos,
  registrarCampo,
} from './helpers.js';
import type { ExtracaoResultado } from './types.js';

const OBRIGATORIOS = ['linha_digitavel', 'valor_centavos', 'data_vencimento'];

interface LinhaEncontrada {
  linha: string;
  valida: boolean;
}

/**
 * Localiza a linha digitável (47 ou 48 dígitos) em qualquer formatação.
 * Prioriza candidatos com DV válido; se nenhum validar, retorna o primeiro
 * candidato para que a validação o marque como crítico (revisão humana).
 */
export function encontrarLinhaDigitavel(texto: string): LinhaEncontrada | null {
  const candidatos = new Set<string>();
  const continuas = texto.matchAll(/(?<!\d)(\d{47}|\d{48})(?!\d)/g);
  for (const match of continuas) {
    if (match[1]) candidatos.add(match[1]);
  }
  const grupos = texto.match(/[\d][\d.\s-]{40,90}[\d]/g) ?? [];
  for (const grupo of grupos) {
    const digitos = grupo.replace(/\D/g, '');
    if (digitos.length === 47 || digitos.length === 48) candidatos.add(digitos);
  }

  let primeiro: string | null = null;
  for (const candidato of candidatos) {
    if (primeiro === null) primeiro = candidato;
    if (validarLinhaDigitavel(candidato).valido) return { linha: candidato, valida: true };
  }
  return primeiro === null ? null : { linha: primeiro, valida: false };
}

/** Boleto bancário: linha digitável, valor, vencimento e cedente. */
export function extrairBoleto(texto: string, origemTexto: TextSource = 'pdf_text'): ExtracaoResultado {
  const campos: CampoInformado[] = [];
  const corpo = normalizarEspacos(texto);
  const avisos: string[] = [];

  const encontrada = encontrarLinhaDigitavel(corpo);
  const linha = encontrada?.linha ?? null;
  registrarCampo(campos, 'linha_digitavel', linha, encontrada?.valida ? 0.98 : 0.6);
  if (encontrada && !encontrada.valida) avisos.push('Linha digitável encontrada com dígito verificador inválido');
  if (!encontrada) avisos.push('Linha digitável não encontrada');

  const leitura = linha ? validarLinhaDigitavel(linha) : null;
  const valorTexto = buscarCampo(corpo, ['Valor do Documento', 'Valor Cobrado', 'Valor'], CAPTURA_VALOR);
  const valorLabel = parseValorCentavos(valorTexto);
  const valorCentavos = valorLabel ?? (leitura?.valido ? leitura.valorCentavos : null);
  if (valorLabel !== null && leitura?.valorCentavos !== null && leitura?.valorCentavos !== undefined && valorLabel !== leitura.valorCentavos) {
    avisos.push('Valor impresso diverge do código de barras');
  }
  registrarCampo(campos, 'valor_centavos', valorCentavos, valorLabel !== null ? 0.96 : 0.94);

  const vencimentoTexto = buscarCampo(corpo, ['Data de Vencimento', 'Vencimento'], CAPTURA_DATA);
  const vencimentoLabel = parseDataBr(vencimentoTexto);
  const vencimento = vencimentoLabel ?? (leitura?.valido ? leitura.vencimento : null);
  registrarCampo(campos, 'data_vencimento', vencimento, vencimentoLabel !== null ? 0.96 : 0.92);

  const cedente = limparNome(buscarCampo(corpo, ['Beneficiário', 'Cedente', 'Beneficiário/Cedente'], CAPTURA_NOME));
  registrarCampo(campos, 'emitente_nome', cedente, 0.93);

  const cedenteDocumento = buscarCampo(corpo, ['CNPJ do Beneficiário', 'CNPJ do Cedente', 'CNPJ'], CAPTURA_CPF_CNPJ);
  registrarCampo(campos, 'emitente_documento', cedenteDocumento?.replace(/\D/g, '') ?? null, 0.92);

  const numeroDocumento = buscarCampo(
    corpo,
    ['Nosso Número', 'Nº do Documento', 'Número do Documento', 'Documento'],
    String.raw`(\d[\d./-]*)`,
  );
  registrarCampo(campos, 'numero_documento', numeroDocumento, 0.9);

  const competencia = vencimento ? vencimento.slice(0, 7) : null;
  registrarCampo(campos, 'competencia', competencia, 0.85);

  return finalizarExtracao({
    tipo: 'boleto',
    origemTexto,
    dados: {
      tipo: 'boleto',
      valor_centavos: valorCentavos,
      data_vencimento: vencimento,
      competencia,
      emitente_nome: cedente,
      emitente_documento: cedenteDocumento?.replace(/\D/g, '') ?? null,
      numero_documento: numeroDocumento,
      linha_digitavel: linha,
      observacoes: leitura ? leitura.motivo : null,
    },
    campos,
    obrigatorios: OBRIGATORIOS,
    avisos,
  });
}
