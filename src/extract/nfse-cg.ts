import type { CampoInformado } from '../validate/rules.js';
import type { TextSource } from '../types.js';
import {
  CAPTURA_CPF_CNPJ,
  CAPTURA_DATA,
  CAPTURA_DATA_OU_COMPETENCIA,
  CAPTURA_NOME,
  CAPTURA_VALOR,
  buscarCampo,
  finalizarExtracao,
  limparNome,
  normalizarEspacos,
  parseCompetencia,
  parseDataBr,
  parseValorCentavos,
  registrarCampo,
} from './helpers.js';
import type { ExtracaoResultado } from './types.js';

const OBRIGATORIOS = ['emitente_nome', 'emitente_documento', 'valor_centavos', 'competencia'];

/**
 * NFS-e da Prefeitura de Campina Grande/PB.
 * Todos os campos usam rótulos explícitos do documento; sem rótulo, `null`.
 */
export function extrairNfseCg(texto: string, origemTexto: TextSource = 'pdf_text'): ExtracaoResultado {
  const campos: CampoInformado[] = [];
  const corpo = normalizarEspacos(texto);

  const emitenteNome = limparNome(
    buscarCampo(corpo, ['Razão Social do Prestador', 'Nome/Razão Social do Prestador', 'Prestador de Serviços', 'Prestador'], CAPTURA_NOME),
  );
  registrarCampo(campos, 'emitente_nome', emitenteNome, 0.95);

  const emitenteDocumento = buscarCampo(
    corpo,
    ['CNPJ do Prestador', 'CNPJ/CPF do Prestador', 'CPF/CNPJ do Prestador', 'CNPJ do Emitente', 'CNPJ'],
    CAPTURA_CPF_CNPJ,
  );
  const emitenteDigitos = emitenteDocumento?.replace(/\D/g, '') ?? null;
  registrarCampo(campos, 'emitente_documento', emitenteDigitos, 0.96);

  const tomadorNome = limparNome(
    buscarCampo(corpo, ['Razão Social do Tomador', 'Nome/Razão Social do Tomador', 'Tomador de Serviços', 'Tomador'], CAPTURA_NOME),
  );
  registrarCampo(campos, 'tomador_nome', tomadorNome, 0.93);

  const tomadorDocumento = buscarCampo(
    corpo,
    ['CNPJ/CPF do Tomador', 'CPF/CNPJ do Tomador', 'CNPJ do Tomador', 'CPF do Tomador'],
    CAPTURA_CPF_CNPJ,
  );
  registrarCampo(campos, 'tomador_documento', tomadorDocumento?.replace(/\D/g, '') ?? null, 0.93);

  const valorTexto = buscarCampo(
    corpo,
    ['Valor Total da NFS-e', 'Valor Total do Serviço', 'Valor dos Serviços', 'Valor do Serviço', 'Valor Líquido', 'Valor Total'],
    CAPTURA_VALOR,
  );
  registrarCampo(campos, 'valor_centavos', parseValorCentavos(valorTexto), 0.97);

  const issTexto = buscarCampo(corpo, ['Valor do ISS Retido', 'Valor do ISS', 'ISSQN Retido', 'ISSQN', 'ISS'], CAPTURA_VALOR);
  registrarCampo(campos, 'iss_centavos', parseValorCentavos(issTexto), 0.94);

  const competenciaTexto = buscarCampo(
    corpo,
    ['Competência', 'Mês de Competência', 'Período de Competência', 'Competência do Serviço'],
    CAPTURA_DATA_OU_COMPETENCIA,
  );
  registrarCampo(campos, 'competencia', parseCompetencia(competenciaTexto), 0.95);

  const numero = buscarCampo(
    corpo,
    ['Número da NFS-e', 'Nº da NFS-e', 'Número da Nota', 'Nº da Nota', 'Nota Fiscal nº', 'Nota Fiscal'],
    String.raw`(\d[\d./-]*)`,
  );
  registrarCampo(campos, 'numero_documento', numero, 0.94);

  const rps = buscarCampo(corpo, ['Número do RPS', 'Nº do RPS', 'RPS'], String.raw`(\d[\d./-]*)`);
  registrarCampo(campos, 'numero_rps', rps, 0.92);

  const vencimentoTexto = buscarCampo(corpo, ['Data de Vencimento', 'Vencimento'], CAPTURA_DATA);
  registrarCampo(campos, 'data_vencimento', parseDataBr(vencimentoTexto), 0.92);

  return finalizarExtracao({
    tipo: 'nfse_cg',
    origemTexto,
    dados: {
      tipo: 'nfse_cg',
      valor_centavos: parseValorCentavos(valorTexto),
      data_vencimento: parseDataBr(vencimentoTexto),
      competencia: parseCompetencia(competenciaTexto),
      emitente_nome: emitenteNome,
      emitente_documento: emitenteDigitos,
      tomador_nome: tomadorNome,
      tomador_documento: tomadorDocumento?.replace(/\D/g, '') ?? null,
      numero_documento: numero,
      numero_rps: rps,
      iss_centavos: parseValorCentavos(issTexto),
      observacoes: null,
    },
    campos,
    obrigatorios: OBRIGATORIOS,
  });
}
