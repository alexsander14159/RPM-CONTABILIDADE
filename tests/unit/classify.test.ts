import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { classificarDocumento, extensaoDe, normalizarTexto } from '../../src/classify/classifier';

function fixture(nome: string): string {
  return readFileSync(new URL(`../fixtures/${nome}`, import.meta.url), 'utf8');
}

describe('classificarDocumento', () => {
  it('classifica NFS-e de Campina Grande', () => {
    const resultado = classificarDocumento({ nomeArquivo: 'nota.pdf', texto: fixture('nfse-cg.txt') });
    expect(resultado.tipo).toBe('nfse_cg');
    expect(resultado.confianca).toBeGreaterThan(0.9);
  });

  it('classifica conta de energia Energisa', () => {
    const resultado = classificarDocumento({ nomeArquivo: 'conta.pdf', texto: fixture('energisa.txt') });
    expect(resultado.tipo).toBe('energisa');
  });

  it('classifica conta de água CAGEPA', () => {
    const resultado = classificarDocumento({ nomeArquivo: 'conta.pdf', texto: fixture('cagepa.txt') });
    expect(resultado.tipo).toBe('cagepa');
  });

  it('classifica boleto bancário', () => {
    const resultado = classificarDocumento({ nomeArquivo: 'documento.pdf', texto: fixture('boleto.txt') });
    expect(resultado.tipo).toBe('boleto');
    expect(resultado.evidencias).toContain('linha digitavel');
  });

  it('classifica comprovante Pix', () => {
    const resultado = classificarDocumento({ nomeArquivo: 'comprovante.pdf', texto: fixture('pix.txt') });
    expect(resultado.tipo).toBe('pix_despesa');
  });

  it('classifica NF-e pela extensão XML mesmo sem texto extraído', () => {
    const resultado = classificarDocumento({ nomeArquivo: 'nfe-123.xml', texto: null });
    expect(resultado.tipo).toBe('nfe_xml');
    expect(resultado.confianca).toBeGreaterThan(0.5);
  });

  it('dá prioridade à NF-e quando o conteúdo XML é reconhecido', () => {
    const resultado = classificarDocumento({ nomeArquivo: 'nota.xml', texto: fixture('nfe.xml') });
    expect(resultado.tipo).toBe('nfe_xml');
  });

  it('classifica pelo nome do arquivo quando o texto é vazio', () => {
    expect(classificarDocumento({ nomeArquivo: 'boleto-fornecedor.pdf', texto: '' }).tipo).toBe('boleto');
    expect(classificarDocumento({ nomeArquivo: 'nfse-2026-05.pdf', texto: null }).tipo).toBe('nfse_cg');
    expect(classificarDocumento({ nomeArquivo: 'conta-energisa.pdf', texto: null }).tipo).toBe('energisa');
  });

  it('retorna desconhecido quando nenhuma regra atinge a pontuação mínima', () => {
    const resultado = classificarDocumento({ nomeArquivo: 'documento.pdf', texto: 'Texto genérico sem palavras-chave.' });
    expect(resultado.tipo).toBe('desconhecido');
    expect(resultado.confianca).toBeLessThanOrEqual(0.2);
    expect(resultado.motivo).toContain('pontuação mínima');
  });

  it('retorna desconhecido para entrada vazia', () => {
    expect(classificarDocumento({ nomeArquivo: '', texto: '' }).tipo).toBe('desconhecido');
  });

  it('é determinístico: mesma entrada, mesmo resultado', () => {
    const texto = fixture('nfse-cg.txt');
    const primeiro = classificarDocumento({ nomeArquivo: 'nota.pdf', texto });
    const segundo = classificarDocumento({ nomeArquivo: 'nota.pdf', texto });
    expect(segundo).toEqual(primeiro);
  });
});

describe('helpers de classificação', () => {
  it('remove acentos e normaliza caixa', () => {
    expect(normalizarTexto('Nota Fiscal de Serviços — CAGEPA')).toBe('nota fiscal de servicos — cagepa');
  });

  it('extrai a extensão do nome do arquivo', () => {
    expect(extensaoDe('C:\\docs\\boleto.PDF')).toBe('pdf');
    expect(extensaoDe('nfe.xml')).toBe('xml');
    expect(extensaoDe('sem-extensao')).toBe('');
  });
});
