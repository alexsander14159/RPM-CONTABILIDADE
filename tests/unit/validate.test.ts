import { describe, expect, it } from 'vitest';
import type { LancamentoDados } from '../../src/types';
import {
  calcularConfianca,
  modulo10,
  modulo11Convenio,
  validarChaveNfe,
  validarCnpj,
  validarCpf,
  validarCompetencia,
  validarDataIso,
  validarDocumentoFiscal,
  validarIss,
  validarLinhaDigitavel,
  validarValorCentavos,
  validateDocumento,
} from '../../src/validate/rules';

const LINHA_VALIDA = '34191790010104351004791020150008184410000026000';
const CHAVE_NFE = '25260511222333000181550010000001231123456782';
const CPF_VALIDO = '529.982.247-25';
const CNPJ_VALIDO = '11.222.333/0001-81';
const CNPJ_VALIDO_2 = '04.252.011/0001-10';

function dadosNfse(): LancamentoDados {
  return {
    tipo: 'nfse_cg',
    valor_centavos: 150000,
    data_vencimento: '2026-06-09',
    competencia: '2026-05',
    emitente_nome: 'Contabilidade Serra Azul Ltda',
    emitente_documento: CNPJ_VALIDO,
    tomador_nome: 'Mercadinho São José Ltda',
    tomador_documento: CNPJ_VALIDO_2,
    numero_documento: '2026000123',
    numero_rps: '4412',
    iss_centavos: 7500,
  };
}

function camposConfiaveis(dados: LancamentoDados, confianca = 0.97) {
  return [
    { campo: 'emitente_nome', valor: dados.emitente_nome ?? null, confianca },
    { campo: 'emitente_documento', valor: dados.emitente_documento ?? null, confianca },
    { campo: 'valor_centavos', valor: String(dados.valor_centavos ?? ''), confianca },
    { campo: 'competencia', valor: dados.competencia ?? null, confianca },
    { campo: 'numero_documento', valor: dados.numero_documento ?? null, confianca },
    { campo: 'iss_centavos', valor: String(dados.iss_centavos ?? ''), confianca },
  ];
}

describe('CPF e CNPJ', () => {
  it('aceita CPF com dígito verificador correto (com e sem máscara)', () => {
    expect(validarCpf(CPF_VALIDO)).toBe(true);
    expect(validarCpf('52998224725')).toBe(true);
  });

  it('rejeita CPF inválido, repetido ou com tamanho errado', () => {
    expect(validarCpf('529.982.247-24')).toBe(false);
    expect(validarCpf('111.111.111-11')).toBe(false);
    expect(validarCpf('123')).toBe(false);
    expect(validarCpf(null)).toBe(false);
  });

  it('aceita CNPJ com dígito verificador correto', () => {
    expect(validarCnpj(CNPJ_VALIDO)).toBe(true);
    expect(validarCnpj(CNPJ_VALIDO_2)).toBe(true);
    expect(validarCnpj('11222333000181')).toBe(true);
  });

  it('rejeita CNPJ inválido, repetido ou com tamanho errado', () => {
    expect(validarCnpj('11.222.333/0001-80')).toBe(false);
    expect(validarCnpj('00.000.000/0000-00')).toBe(false);
    expect(validarCnpj('1122233300018')).toBe(false);
  });

  it('classifica o tipo do documento fiscal', () => {
    expect(validarDocumentoFiscal(CPF_VALIDO)).toEqual({ valido: true, tipo: 'cpf', motivo: 'CPF válido' });
    expect(validarDocumentoFiscal(CNPJ_VALIDO).tipo).toBe('cnpj');
    expect(validarDocumentoFiscal('123').valido).toBe(false);
    expect(validarDocumentoFiscal(null).valido).toBe(false);
  });
});

describe('linha digitável de boleto', () => {
  it('valida linha bancária de 47 dígitos e deriva valor/vencimento', () => {
    const resultado = validarLinhaDigitavel(LINHA_VALIDA);
    expect(resultado.valido).toBe(true);
    expect(resultado.formato).toBe('bancario');
    expect(resultado.valorCentavos).toBe(26000);
    expect(resultado.vencimento).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('aceita linha formatada com pontos e espaços', () => {
    const formatada = '34191.79001 01043.510047 91020.150008 1 84410000026000';
    expect(validarLinhaDigitavel(formatada).valido).toBe(true);
  });

  it('rejeita dígito verificador alterado', () => {
    const invalida = `${LINHA_VALIDA.slice(0, 9)}0${LINHA_VALIDA.slice(10)}`;
    expect(validarLinhaDigitavel(invalida).valido).toBe(false);
  });

  it('rejeita tamanho diferente de 47/48', () => {
    expect(validarLinhaDigitavel('123456789').valido).toBe(false);
    expect(validarLinhaDigitavel(null).valido).toBe(false);
  });

  it('valida linha de convênio de 48 dígitos (módulo 10 e 11)', () => {
    const bloco = (dados: string, inicio: string): string => {
      const conteudo = inicio + dados.slice(1);
      const dv = inicio === '6' || inicio === '7' ? modulo10(conteudo) : modulo11Convenio(conteudo);
      return `${conteudo}${dv}`;
    };
    const linha =
      bloco('61234567890', '6') + bloco('71234567890', '7') + bloco('81234567890', '8') + bloco('91234567890', '9');
    expect(linha).toHaveLength(48);
    const resultado = validarLinhaDigitavel(linha);
    expect(resultado.valido).toBe(true);
    expect(resultado.formato).toBe('convenio');
  });
});

describe('chave de acesso NF-e', () => {
  it('valida chave de 44 dígitos com DV correto', () => {
    expect(validarChaveNfe(CHAVE_NFE)).toBe(true);
  });

  it('rejeita chave com DV errado ou tamanho inválido', () => {
    expect(validarChaveNfe(`${CHAVE_NFE.slice(0, 43)}0`)).toBe(false);
    expect(validarChaveNfe('123')).toBe(false);
  });
});

describe('valores, datas e competência', () => {
  it('valida centavos inteiros positivos', () => {
    expect(validarValorCentavos(1).valido).toBe(true);
    expect(validarValorCentavos(150000).valido).toBe(true);
    expect(validarValorCentavos(0).valido).toBe(false);
    expect(validarValorCentavos(-10).valido).toBe(false);
    expect(validarValorCentavos(10.5).valido).toBe(false);
    expect(validarValorCentavos(null).valido).toBe(false);
  });

  it('valida datas plausíveis e rejeita datas impossíveis/futuras', () => {
    const referencia = new Date('2026-06-01T00:00:00Z');
    expect(validarDataIso('2026-05-10', referencia).valido).toBe(true);
    expect(validarDataIso('2026-02-30', referencia).valido).toBe(false);
    expect(validarDataIso('1999-12-31', referencia).valido).toBe(false);
    expect(validarDataIso('2030-01-01', referencia).valido).toBe(false);
    expect(validarDataIso('10/05/2026', referencia).valido).toBe(false);
  });

  it('valida competência AAAA-MM', () => {
    const referencia = new Date('2026-06-01T00:00:00Z');
    expect(validarCompetencia('2026-05', referencia).valido).toBe(true);
    expect(validarCompetencia('2026-13', referencia).valido).toBe(false);
    expect(validarCompetencia('2026-5', referencia).valido).toBe(false);
    expect(validarCompetencia(null, referencia).valido).toBe(false);
  });

  it('confere ISS contra o valor total', () => {
    expect(validarIss(7500, 150000).valido).toBe(true);
    expect(validarIss(7500, 150000).taxa).toBeCloseTo(0.05);
    expect(validarIss(200000, 150000).valido).toBe(false);
    expect(validarIss(-1, 150000).valido).toBe(false);
    expect(validarIss(100, 150000).valido).toBe(true);
    expect(validarIss(100, 150000).motivo).toContain('abaixo da faixa usual');
    expect(validarIss(null, 150000).valido).toBe(true);
  });
});

describe('cálculo de confiança', () => {
  it('mantém confiança alta quando todos os campos críticos são confiáveis', () => {
    const dados = dadosNfse();
    const confianca = calcularConfianca({
      tipo: 'nfse_cg',
      origemTexto: 'pdf_text',
      dados,
      campos: camposConfiaveis(dados),
      confiancaClassificacao: 0.99,
    });
    expect(confianca.confiancaFinal).toBeGreaterThanOrEqual(0.9);
    expect(confianca.tetoAplicado).toBeNull();
    expect(confianca.penalidades).toBe(0);
  });

  it('aplica teto de 0,89 para OCR e Pix', () => {
    const dados = dadosNfse();
    const ocr = calcularConfianca({
      tipo: 'nfse_cg',
      origemTexto: 'ocr',
      dados,
      campos: camposConfiaveis(dados),
      confiancaClassificacao: 0.99,
    });
    expect(ocr.confiancaFinal).toBeLessThanOrEqual(0.89);
    expect(ocr.tetoAplicado).toBe(0.89);

    const pix = calcularConfianca({
      tipo: 'pix_despesa',
      origemTexto: 'ocr',
      dados: { ...dados, tipo: 'pix_despesa' },
      campos: camposConfiaveis(dados),
    });
    expect(pix.confiancaFinal).toBeLessThanOrEqual(0.89);
  });

  it('penaliza campos críticos ausentes', () => {
    const dados = { ...dadosNfse(), emitente_documento: null, valor_centavos: null };
    const confianca = calcularConfianca({
      tipo: 'nfse_cg',
      origemTexto: 'pdf_text',
      dados,
      campos: [],
    });
    expect(confianca.penalidades).toBeGreaterThanOrEqual(0.24);
    expect(confianca.confiancaFinal).toBeLessThan(0.9);
  });
});

describe('validateDocumento — Regras de Ouro', () => {
  it('aprova automaticamente NFS-e completa com confiança >= 90%', () => {
    const dados = dadosNfse();
    const resultado = validateDocumento({
      tipo: 'nfse_cg',
      origemTexto: 'pdf_text',
      dados,
      campos: camposConfiaveis(dados),
      confiancaClassificacao: 0.99,
      referencia: new Date('2026-06-01T00:00:00Z'),
    });
    expect(resultado.exige_revisao).toBe(false);
    expect(resultado.valido).toBe(true);
    expect(resultado.confianca_final).toBeGreaterThanOrEqual(0.9);
    expect(resultado.issues).toHaveLength(0);
  });

  it('exige revisão quando confiança fica abaixo de 0,90', () => {
    const dados = dadosNfse();
    const resultado = validateDocumento({
      tipo: 'nfse_cg',
      origemTexto: 'pdf_text',
      dados,
      campos: camposConfiaveis(dados, 0.6),
      confiancaClassificacao: 0.7,
      referencia: new Date('2026-06-01T00:00:00Z'),
    });
    expect(resultado.confianca_final).toBeLessThan(0.9);
    expect(resultado.exige_revisao).toBe(true);
    expect(resultado.motivos.some((motivo) => motivo.includes('abaixo do limiar'))).toBe(true);
  });

  it('exige revisão para desconhecido, pix_despesa e OCR', () => {
    const desconhecido = validateDocumento({
      tipo: 'desconhecido',
      origemTexto: 'pdf_text',
      dados: { ...dadosNfse(), tipo: 'desconhecido' },
    });
    expect(desconhecido.exige_revisao).toBe(true);
    expect(desconhecido.confianca_final).toBeLessThanOrEqual(0.5);

    const pix = validateDocumento({
      tipo: 'pix_despesa',
      origemTexto: 'pdf_text',
      dados: { ...dadosNfse(), tipo: 'pix_despesa' },
      campos: camposConfiaveis(dadosNfse()),
    });
    expect(pix.exige_revisao).toBe(true);
    expect(pix.motivos).toContain('Comprovante Pix exige revisão humana obrigatória');

    const nfseOcr = validateDocumento({
      tipo: 'nfse_cg',
      origemTexto: 'ocr',
      dados: dadosNfse(),
      campos: camposConfiaveis(dadosNfse()),
      confiancaClassificacao: 0.99,
    });
    expect(nfseOcr.exige_revisao).toBe(true);
    expect(nfseOcr.motivos).toContain('Documento lido por OCR (PDF escaneado)');
  });

  it('exige revisão quando campo crítico está ausente', () => {
    const dados = { ...dadosNfse(), emitente_documento: null };
    const resultado = validateDocumento({
      tipo: 'nfse_cg',
      origemTexto: 'pdf_text',
      dados,
      campos: camposConfiaveis(dadosNfse()),
      confiancaClassificacao: 0.99,
    });
    expect(resultado.exige_revisao).toBe(true);
    expect(resultado.valido).toBe(false);
    expect(resultado.issues.some((issue) => issue.codigo === 'campo_obrigatorio_ausente' && issue.critico)).toBe(true);
  });

  it('exige revisão quando CNPJ/CPF tem dígito verificador inválido', () => {
    const dados = { ...dadosNfse(), emitente_documento: '11.222.333/0001-80' };
    const resultado = validateDocumento({
      tipo: 'nfse_cg',
      origemTexto: 'pdf_text',
      dados,
      campos: camposConfiaveis(dadosNfse()),
      confiancaClassificacao: 0.99,
    });
    expect(resultado.exige_revisao).toBe(true);
    expect(resultado.issues.some((issue) => issue.codigo === 'documento_fiscal_invalido' && issue.critico)).toBe(true);
  });

  it('exige revisão para valor inválido, data inválida e ISS inconsistente', () => {
    const valor = validateDocumento({
      tipo: 'nfse_cg',
      origemTexto: 'pdf_text',
      dados: { ...dadosNfse(), valor_centavos: 0 },
      campos: camposConfiaveis(dadosNfse()),
    });
    expect(valor.issues.some((issue) => issue.codigo === 'valor_invalido')).toBe(true);
    expect(valor.exige_revisao).toBe(true);

    const data = validateDocumento({
      tipo: 'nfse_cg',
      origemTexto: 'pdf_text',
      dados: { ...dadosNfse(), data_vencimento: '2026-02-30' },
      campos: camposConfiaveis(dadosNfse()),
      referencia: new Date('2026-06-01T00:00:00Z'),
    });
    expect(data.issues.some((issue) => issue.codigo === 'data_invalida')).toBe(true);

    const iss = validateDocumento({
      tipo: 'nfse_cg',
      origemTexto: 'pdf_text',
      dados: { ...dadosNfse(), iss_centavos: 200000 },
      campos: camposConfiaveis(dadosNfse()),
    });
    expect(iss.issues.some((issue) => issue.codigo === 'iss_invalido')).toBe(true);
  });

  it('exige revisão quando a linha digitável do boleto é inválida', () => {
    const resultado = validateDocumento({
      tipo: 'boleto',
      origemTexto: 'pdf_text',
      dados: {
        tipo: 'boleto',
        valor_centavos: 10000,
        data_vencimento: '2026-06-10',
        competencia: '2026-06',
        emitente_nome: 'Fornecedor',
        emitente_documento: null,
        linha_digitavel: '12345678901234567890123456789012345678901234567',
      },
      referencia: new Date('2026-06-01T00:00:00Z'),
    });
    expect(resultado.exige_revisao).toBe(true);
    expect(resultado.issues.some((issue) => issue.codigo === 'linha_digitavel_invalida' && issue.critico)).toBe(true);
  });
});
