import type { CampoInformado } from '../validate/rules.js';
import type { TextSource } from '../types.js';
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

const OBRIGATORIOS = ['valor_centavos', 'data_vencimento'];

/**
 * Comprovante Pix / despesa avulsa (OCR + heurística).
 * Sempre exige revisão humana, independentemente da confiança (regra de ouro).
 */
export function extrairPix(texto: string, origemTexto: TextSource = 'ocr'): ExtracaoResultado {
  const campos: CampoInformado[] = [];
  const corpo = normalizarEspacos(texto);

  const valorTexto = buscarCampo(
    corpo,
    ['Valor da Transferência', 'Valor Pago', 'Valor do Pix', 'Valor'],
    CAPTURA_VALOR,
  );
  const valorCentavos = parseValorCentavos(valorTexto);
  registrarCampo(campos, 'valor_centavos', valorCentavos, 0.8);

  const dataTexto = buscarCampo(
    corpo,
    ['Data do Pagamento', 'Data da Transferência', 'Data do Pix', 'Data'],
    CAPTURA_DATA,
  );
  const data = parseDataBr(dataTexto);
  registrarCampo(campos, 'data_vencimento', data, 0.8);

  const destinatario = limparNome(
    buscarCampo(corpo, ['Destinatário', 'Recebedor', 'Favorecido', 'Para'], CAPTURA_NOME),
  );
  registrarCampo(campos, 'emitente_nome', destinatario, 0.75);

  const destinatarioDocumento = buscarCampo(
    corpo,
    ['CPF/CNPJ do Destinatário', 'CNPJ do Destinatário', 'CPF do Destinatário', 'Chave Pix'],
    CAPTURA_CPF_CNPJ,
  );
  registrarCampo(campos, 'emitente_documento', destinatarioDocumento?.replace(/\D/g, '') ?? null, 0.72);

  const pagador = limparNome(buscarCampo(corpo, ['Pagador', 'Ordenante', 'De'], CAPTURA_NOME));
  registrarCampo(campos, 'tomador_nome', pagador, 0.73);

  const identificador = buscarCampo(
    corpo,
    ['End-to-End ID', 'End to End ID', 'ID da Transação', 'Identificador'],
    String.raw`([A-Za-z0-9.-]{8,})`,
  );
  registrarCampo(campos, 'numero_documento', identificador, 0.85);

  const competencia = data ? data.slice(0, 7) : null;
  registrarCampo(campos, 'competencia', competencia, 0.75);

  return finalizarExtracao({
    tipo: 'pix_despesa',
    origemTexto,
    dados: {
      tipo: 'pix_despesa',
      valor_centavos: valorCentavos,
      data_vencimento: data,
      competencia,
      emitente_nome: destinatario,
      emitente_documento: destinatarioDocumento?.replace(/\D/g, '') ?? null,
      tomador_nome: pagador,
      numero_documento: identificador,
      observacoes: 'Comprovante Pix — revisão humana obrigatória',
    },
    campos,
    obrigatorios: OBRIGATORIOS,
    // Teto conservador: Pix nunca é aprovado automaticamente.
    teto: 0.75,
  });
}
