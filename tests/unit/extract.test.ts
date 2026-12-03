import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { classificarDocumento } from '../../src/classify/classifier';
import { extrairCagepa } from '../../src/extract/cagepa';
import { extrairEnergisa } from '../../src/extract/energisa';
import { extrairNfeXml } from '../../src/extract/nfe-xml';
import { extrairNfseCg } from '../../src/extract/nfse-cg';
import { extrairBoleto } from '../../src/extract/boleto';
import { extrairTextoPdf } from '../../src/extract/pdf';
import { extrairPix } from '../../src/extract/pix';
import { createOcr } from '../../src/extract/ocr';
import {
  parseCompetencia,
  parseDataBr,
  parseNumero,
  parseValorCentavos,
} from '../../src/extract/helpers';

function fixture(nome: string): string {
  return readFileSync(new URL(`../fixtures/${nome}`, import.meta.url), 'utf8');
}

async function gerarPdfNfse(): Promise<Buffer> {
  // updateMetadata:false evita metadados UTF-16 que o pdf.js legado do
  // pdf-parse não consegue ler; o stream comprimido padrão é suportado.
  const pdf = await PDFDocument.create({ updateMetadata: false });
  const fonte = await pdf.embedFont(StandardFonts.Helvetica);
  const pagina = pdf.addPage([595, 842]);
  const linhas = fixture('nfse-cg.txt').split(/\r?\n/);
  let y = 800;
  for (const linha of linhas) {
    if (linha.trim().length > 0) {
      pagina.drawText(linha, { x: 40, y, size: 10, font: fonte });
    }
    y -= 16;
  }
  const bytes = await pdf.save({ useObjectStreams: false });
  return Buffer.from(bytes);
}

describe('helpers de extração', () => {
  it('converte valores monetários brasileiros em centavos', () => {
    expect(parseValorCentavos('R$ 1.500,00')).toBe(150000);
    expect(parseValorCentavos('432,18')).toBe(43218);
    // Número sem separadores é interpretado como reais inteiros.
    expect(parseValorCentavos('43218')).toBe(4321800);
    expect(parseValorCentavos('1,234.56')).toBe(123456);
    expect(parseValorCentavos('1.234')).toBe(123400);
    expect(parseValorCentavos('')).toBeNull();
    expect(parseValorCentavos('sem valor')).toBeNull();
  });

  it('converte datas e competências', () => {
    expect(parseDataBr('09/06/2026')).toBe('2026-06-09');
    expect(parseDataBr('09/06/26')).toBe('2026-06-09');
    expect(parseDataBr('2026-06-09')).toBe('2026-06-09');
    expect(parseDataBr('09 de junho de 2026')).toBe('2026-06-09');
    expect(parseDataBr('31/02/2026')).toBeNull();
    expect(parseCompetencia('05/2026')).toBe('2026-05');
    expect(parseCompetencia('maio/2026')).toBe('2026-05');
    expect(parseCompetencia('2026-05')).toBe('2026-05');
    expect(parseCompetencia('13/2026')).toBeNull();
  });

  it('converte números com vírgula decimal', () => {
    expect(parseNumero('312')).toBe(312);
    expect(parseNumero('18,5')).toBe(18.5);
    expect(parseNumero('1.234,5')).toBe(1234.5);
    expect(parseNumero('abc')).toBeNull();
  });
});

describe('extratores de contas e notas', () => {
  it('extrai NFS-e de Campina Grande', () => {
    const resultado = extrairNfseCg(fixture('nfse-cg.txt'));
    expect(resultado.tipo).toBe('nfse_cg');
    expect(resultado.dados.valor_centavos).toBe(150000);
    expect(resultado.dados.emitente_documento).toBe('11222333000181');
    expect(resultado.dados.tomador_documento).toBe('04252011000110');
    expect(resultado.dados.emitente_nome).toContain('Contabilidade Serra Azul');
    expect(resultado.dados.numero_documento).toBe('2026000123');
    expect(resultado.dados.numero_rps).toBe('4412');
    expect(resultado.dados.competencia).toBe('2026-05');
    expect(resultado.dados.iss_centavos).toBe(7500);
    expect(resultado.dados.data_vencimento).toBe('2026-06-09');
    expect(resultado.confianca).toBeGreaterThanOrEqual(0.9);
    expect(resultado.avisos).toHaveLength(0);
  });

  it('extrai conta de energia Energisa', () => {
    const resultado = extrairEnergisa(fixture('energisa.txt'));
    expect(resultado.dados.valor_centavos).toBe(43218);
    expect(resultado.dados.matricula).toBe('0012345678');
    expect(resultado.dados.consumo_kwh).toBe(312);
    expect(resultado.dados.data_vencimento).toBe('2026-06-10');
    expect(resultado.dados.competencia).toBe('2026-05');
    expect(resultado.dados.emitente_nome).toBe('Energisa Paraíba');
    expect(resultado.avisos).toHaveLength(0);
  });

  it('extrai conta de água CAGEPA', () => {
    const resultado = extrairCagepa(fixture('cagepa.txt'));
    expect(resultado.dados.valor_centavos).toBe(12890);
    expect(resultado.dados.matricula).toBe('987654321');
    expect(resultado.dados.consumo_m3).toBe(18);
    expect(resultado.dados.data_vencimento).toBe('2026-06-12');
    expect(resultado.dados.emitente_nome).toBe('CAGEPA');
  });

  it('extrai boleto com linha digitável, valor, vencimento e cedente', () => {
    const resultado = extrairBoleto(fixture('boleto.txt'));
    expect(resultado.dados.linha_digitavel).toBe('34191790010104351004791020150008184410000026000');
    expect(resultado.dados.valor_centavos).toBe(26000);
    expect(resultado.dados.data_vencimento).toBe('2026-06-09');
    expect(resultado.dados.emitente_nome).toContain('Embalagens Borborema');
    expect(resultado.dados.numero_documento).toBe('00012345');
    expect(resultado.dados.competencia).toBe('2026-06');
    expect(resultado.avisos).toHaveLength(0);
  });

  it('extrai comprovante Pix e mantém confiança no teto de revisão', () => {
    const resultado = extrairPix(fixture('pix.txt'));
    expect(resultado.dados.valor_centavos).toBe(8950);
    expect(resultado.dados.data_vencimento).toBe('2026-06-01');
    expect(resultado.dados.emitente_nome).toBe('Distribuidora Borborema');
    expect(resultado.dados.tomador_nome).toBe('Mercadinho São José Ltda');
    expect(resultado.dados.numero_documento).toBe('E00000000202606011234567890');
    expect(resultado.dados.competencia).toBe('2026-06');
    expect(resultado.confianca).toBeLessThanOrEqual(0.75);
  });
});

describe('extrator de NF-e XML', () => {
  it('extrai chave, emitente, destinatário, valor, vencimento e número', () => {
    const resultado = extrairNfeXml(fixture('nfe.xml'));
    expect(resultado.dados.chave_nfe).toBe('25260511222333000181550010000001231123456782');
    expect(resultado.dados.emitente_nome).toBe('Distribuidora Borborema Ltda');
    expect(resultado.dados.emitente_documento).toBe('11222333000181');
    expect(resultado.dados.tomador_nome).toBe('Mercadinho São José Ltda');
    expect(resultado.dados.tomador_documento).toBe('04252011000110');
    expect(resultado.dados.valor_centavos).toBe(15000);
    expect(resultado.dados.numero_documento).toBe('123');
    expect(resultado.dados.data_vencimento).toBe('2026-06-11');
    expect(resultado.dados.competencia).toBe('2026-05');
    expect(resultado.confianca).toBeGreaterThanOrEqual(0.9);
  });

  it('não inventa dados para XML inválido ou sem infNFe', () => {
    const invalido = extrairNfeXml('<xml>truncado');
    expect(invalido.dados.valor_centavos).toBeNull();
    expect(invalido.dados.emitente_nome).toBeNull();
    expect(invalido.dados.chave_nfe).toBeNull();
    expect(invalido.confianca).toBeLessThanOrEqual(0.1);
    expect(invalido.avisos.length).toBeGreaterThan(0);

    const semInf = extrairNfeXml('<?xml version="1.0"?><raiz><outro>1</outro></raiz>');
    expect(semInf.dados.valor_centavos).toBeNull();
    expect(semInf.avisos[0]).toContain('infNFe');
  });
});

describe('PDF', () => {
  it('extrai texto de PDF válido gerado com pdf-lib e classifica/extrai NFS-e', async () => {
    const pdf = await gerarPdfNfse();
    const texto = await extrairTextoPdf(pdf);
    expect(texto.erro).toBeNull();
    expect(texto.paginas).toBe(1);
    expect(texto.texto).toContain('Contabilidade Serra Azul');
    expect(texto.texto).toContain('1.500,00');

    const classificacao = classificarDocumento({ nomeArquivo: 'nfse.pdf', texto: texto.texto });
    expect(classificacao.tipo).toBe('nfse_cg');

    const extracao = extrairNfseCg(texto.texto ?? '');
    expect(extracao.dados.valor_centavos).toBe(150000);
    expect(extracao.dados.emitente_documento).toBe('11222333000181');
  });

  it('trata PDF corrompido sem lançar exceção e sem inventar dados', async () => {
    const corrompido = await extrairTextoPdf(Buffer.from('isto não é um PDF'));
    expect(corrompido.texto).toBeNull();
    expect(corrompido.erro).toBe('Arquivo não é um PDF válido');

    const assinaturaValida = await extrairTextoPdf(Buffer.from('%PDF-1.7\nconteúdo inválido'));
    expect(assinaturaValida.texto).toBeNull();
    expect(assinaturaValida.erro).not.toBeNull();

    const extracao = extrairNfseCg('');
    expect(extracao.dados.valor_centavos).toBeNull();
    expect(extracao.dados.emitente_documento).toBeNull();
    expect(extracao.confianca).toBeLessThanOrEqual(0.1);
  });

  it('retorna erro para buffer vazio', async () => {
    const resultado = await extrairTextoPdf(Buffer.alloc(0));
    expect(resultado.texto).toBeNull();
    expect(resultado.erro).toBe('Arquivo vazio');
  });
});

describe('campos ausentes', () => {
  it('retorna null para todo campo não encontrado', () => {
    const resultado = extrairBoleto(fixture('campos-ausentes.txt'));
    expect(resultado.dados.linha_digitavel).toBeNull();
    expect(resultado.dados.valor_centavos).toBeNull();
    expect(resultado.dados.data_vencimento).toBeNull();
    expect(resultado.dados.emitente_nome).toBeNull();
    expect(resultado.confianca).toBeLessThanOrEqual(0.1);
    expect(resultado.avisos.some((aviso) => aviso.includes('não encontrada'))).toBe(true);
  });
});

describe('OCR', () => {
  it('usa engine injetada e normaliza a confiança', async () => {
    const ocr = createOcr({
      engine: async () => ({ texto: '  Valor: R$ 10,00  ', confianca: 1.7 }),
    });
    const resultado = await ocr.recognize(Buffer.from('imagem'));
    expect(resultado.texto).toBe('Valor: R$ 10,00');
    expect(resultado.confianca).toBe(1);
    expect(resultado.erro).toBeNull();
  });

  it('retorna fallback limpo quando o OCR falha', async () => {
    const ocr = createOcr({
      engine: async () => {
        throw new Error('modelo de idioma indisponível');
      },
    });
    const resultado = await ocr.recognize(Buffer.from('imagem'));
    expect(resultado.texto).toBeNull();
    expect(resultado.confianca).toBe(0);
    expect(resultado.erro).toContain('OCR indisponível');
  });

  it('retorna erro para imagem vazia', async () => {
    const ocr = createOcr({ engine: async () => ({ texto: '', confianca: 0 }) });
    const resultado = await ocr.recognize(Buffer.alloc(0));
    expect(resultado.texto).toBeNull();
    expect(resultado.erro).toBe('Imagem vazia para OCR');
  });
});
