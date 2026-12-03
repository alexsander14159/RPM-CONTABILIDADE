import type { CampoInformado } from '../validate/rules.js';
import type { TextSource } from '../types.js';
import {
  CAPTURA_CPF_CNPJ,
  CAPTURA_DATA,
  CAPTURA_DATA_OU_COMPETENCIA,
  CAPTURA_VALOR,
  buscarCampo,
  finalizarExtracao,
  normalizarEspacos,
  parseCompetencia,
  parseDataBr,
  parseNumero,
  parseValorCentavos,
  registrarCampo,
} from './helpers.js';
import type { ExtracaoResultado } from './types.js';

const OBRIGATORIOS = ['valor_centavos', 'data_vencimento', 'matricula'];

/** Conta de energia da Energisa Paraíba. */
export function extrairEnergisa(texto: string, origemTexto: TextSource = 'pdf_text'): ExtracaoResultado {
  const campos: CampoInformado[] = [];
  const corpo = normalizarEspacos(texto);

  const emitenteNome = /energisa/i.test(texto) ? 'Energisa Paraíba' : null;
  registrarCampo(campos, 'emitente_nome', emitenteNome, 0.99);

  const emitenteDocumento = buscarCampo(corpo, ['CNPJ'], CAPTURA_CPF_CNPJ);
  registrarCampo(campos, 'emitente_documento', emitenteDocumento?.replace(/\D/g, '') ?? null, 0.95);

  const matricula = buscarCampo(
    corpo,
    ['Número da Matrícula', 'Matrícula/Conta Contrato', 'Matrícula', 'Conta Contrato'],
    String.raw`(\d[\d./-]{3,})`,
  );
  registrarCampo(campos, 'matricula', matricula, 0.96);

  const consumoTexto = buscarCampo(
    corpo,
    ['Consumo de Energia', 'Consumo (kWh)', 'Consumo kWh', 'Consumo'],
    String.raw`([\d.,]+)\s*kWh`,
  );
  const consumoKwh = parseNumero(consumoTexto);
  registrarCampo(campos, 'consumo_kwh', consumoKwh, 0.93);

  const valorTexto = buscarCampo(
    corpo,
    ['Total a Pagar', 'Valor a Pagar', 'Valor Total da Fatura', 'Valor Total', 'Total'],
    CAPTURA_VALOR,
  );
  const valorCentavos = parseValorCentavos(valorTexto);
  registrarCampo(campos, 'valor_centavos', valorCentavos, 0.96);

  const vencimentoTexto = buscarCampo(corpo, ['Data de Vencimento', 'Vencimento'], CAPTURA_DATA);
  const vencimento = parseDataBr(vencimentoTexto);
  registrarCampo(campos, 'data_vencimento', vencimento, 0.96);

  const competenciaTexto = buscarCampo(
    corpo,
    ['Mês de Referência', 'Competência', 'Período de Apuração'],
    CAPTURA_DATA_OU_COMPETENCIA,
  );
  const competencia = parseCompetencia(competenciaTexto) ?? (vencimento ? vencimento.slice(0, 7) : null);
  registrarCampo(campos, 'competencia', competencia, competenciaTexto ? 0.92 : 0.8);

  const numeroDocumento = buscarCampo(
    corpo,
    ['Número da Nota Fiscal', 'Nº da Nota Fiscal', 'Número do Documento', 'Nota Fiscal'],
    String.raw`(\d[\d./-]*)`,
  );
  registrarCampo(campos, 'numero_documento', numeroDocumento, 0.9);

  const avisos: string[] = [];
  if (emitenteNome === null) avisos.push('Marca Energisa não encontrada no texto');

  return finalizarExtracao({
    tipo: 'energisa',
    origemTexto,
    dados: {
      tipo: 'energisa',
      valor_centavos: valorCentavos,
      data_vencimento: vencimento,
      competencia,
      emitente_nome: emitenteNome,
      emitente_documento: emitenteDocumento?.replace(/\D/g, '') ?? null,
      numero_documento: numeroDocumento,
      matricula,
      consumo_kwh: consumoKwh,
      observacoes: null,
    },
    campos,
    obrigatorios: OBRIGATORIOS,
    avisos,
  });
}
