import { createHash, randomUUID } from 'node:crypto';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { classificarDocumento, extensaoDe } from './classify/classifier.js';
import type { AppConfig } from './config.js';
import { DuplicateDocumentoError, type DbClient } from './db/client.js';
import { reconhecerPdfEscaneado } from './extract/pdf-ocr.js';
import {
  extrairBoleto, extrairCagepa, extrairEnergisa, extrairNfeXml, extrairNfseCg,
  extrairPix, extrairTextoPdf, extracaoVazia,
} from './extract/index.js';
import type { DocumentOrigin, DocumentType, LancamentoDados } from './types.js';
import { validateDocumento } from './validate/rules.js';

interface Entrada {
  buffer: Buffer;
  nomeArquivo: string;
  clienteId: string;
  origem: DocumentOrigin;
}

const extratores = {
  boleto: extrairBoleto,
  cagepa: extrairCagepa,
  energisa: extrairEnergisa,
  nfse_cg: extrairNfseCg,
  pix_despesa: extrairPix,
} satisfies Partial<Record<DocumentType, typeof extrairNfseCg>>;

function chaveLogica(dados: LancamentoDados) {
  const emitente = dados.emitente_documento?.replace(/\D/g, '');
  const numero = dados.numero_documento ?? dados.numero_rps;
  if (!emitente || !numero || !dados.valor_centavos) return null;
  return JSON.stringify([emitente, numero, dados.valor_centavos]);
}

export function createPipeline({ db, config, reconhecerPdf = reconhecerPdfEscaneado }: {
  db: DbClient; config: AppConfig; reconhecerPdf?: typeof reconhecerPdfEscaneado;
}) {
  let fila = Promise.resolve();

  async function processar(entrada: Entrada) {
    const { buffer, clienteId, origem } = entrada;
    const nomeArquivo = path.win32.basename(entrada.nomeArquivo);
    const extensao = extensaoDe(nomeArquivo);
    if (buffer.length === 0 || buffer.length > config.maxFileSizeBytes || !['pdf', 'xml'].includes(extensao)) {
      throw new Error('Arquivo inválido');
    }
    const hash = createHash('sha256').update(buffer).digest('hex');
    const existente = await db.documentos.findByHash(clienteId, hash);
    if (existente) return { duplicado: true, documento: existente, status: existente.status };

    if (extensao === 'xml' && /<!DOCTYPE|<!ENTITY/i.test(buffer.toString('utf8'))) {
      throw new Error('Declarações externas não são aceitas em XML');
    }
    const pdf = extensao === 'pdf' ? await extrairTextoPdf(buffer) : null;
    const escaneado = pdf !== null && !pdf.erro && !pdf.texto?.trim();
    const ocr = escaneado ? await reconhecerPdf(buffer) : null;
    const texto = pdf ? pdf.texto?.trim() || ocr?.texto || '' : buffer.toString('utf8');
    const classe = classificarDocumento({ nomeArquivo, texto });
    const tipo = classe.tipo;
    const origemTexto = pdf ? (pdf.erro ? 'none' : escaneado ? 'ocr' : 'pdf_text') : 'xml';
    const extracao = tipo === 'nfe_xml' && !pdf
      ? extrairNfeXml(texto)
      : tipo in extratores && pdf && texto.trim()
        ? extratores[tipo as keyof typeof extratores](texto, origemTexto)
        : extracaoVazia(tipo, origemTexto, 'Sem campos extraídos');
    const validacao = validateDocumento({
      tipo, origemTexto, dados: extracao.dados, campos: extracao.campos,
      confiancaClassificacao: ocr ? Math.min(classe.confianca, ocr.confianca) : classe.confianca,
      limiarConfianca: Math.max(0.9, config.confidenceThreshold || 0.9),
    });

    const chave = chaveLogica(extracao.dados);
    const motivos = [...validacao.motivos, ...(ocr?.erro ? [ocr.erro] : [])];
    if (chave) {
      for (let offset = 0; ; offset += 100) {
        const documentos = await db.documentos.list({ clienteId, limit: 100, offset });
        for (const doc of documentos) {
          const lancamento = await db.lancamentos.findByDocumento(doc.id, clienteId);
          if (lancamento && chaveLogica(lancamento.dados) === chave) {
            return { duplicado: true, documento: doc, status: doc.status };
          }
        }
        if (documentos.length < 100) break;
      }
    }

    const id = randomUUID();
    const arquivoPath = path.join(config.storageDir, `${id}.${extensao}`);
    await mkdir(config.storageDir, { recursive: true });
    await writeFile(arquivoPath, buffer, { flag: 'wx' });
    try {
      await db.documentos.create({
        id, clienteId, tipo, origem, origemTexto, nomeArquivo, arquivoPath, hash,
      });
    } catch (error) {
      await rm(arquivoPath, { force: true });
      if (error instanceof DuplicateDocumentoError) {
        const duplicado = await db.documentos.findByHash(clienteId, hash);
        if (duplicado) return { duplicado: true, documento: duplicado, status: duplicado.status };
      }
      throw error;
    }

    try {
      await db.auditLogs.create({ clienteId, documentoId: id, acao: 'documento_ingerido', ator: 'robô' });
      if (pdf?.erro) throw new Error('PDF inválido ou corrompido');
      await db.extracoes.save(id, extracao.campos, clienteId);
      const status = validacao.exige_revisao ? 'aguardando_revisao' : 'aprovado_auto';
      await db.lancamentos.create({
        documentoId: id, clienteId, dados: extracao.dados,
        ...(status === 'aprovado_auto' ? { aprovadoPor: 'robô', aprovadoEm: new Date().toISOString() } : {}),
      });
      const atualizado = await db.documentos.update(id, {
        status, confiancaGeral: validacao.confianca_final,
        motivoRevisao: motivos.join('; ') || null,
      }, clienteId);
      if (!atualizado) throw new Error('Documento indisponível');
      return { duplicado: false, documento: atualizado, status };
    } catch {
      const atualizado = await db.documentos.update(id, {
        status: 'erro', erroMensagem: pdf?.erro ? 'PDF inválido ou corrompido' : 'Falha no processamento',
      }, clienteId);
      if (!atualizado) throw new Error('Falha ao atualizar documento');
      return { duplicado: false, documento: atualizado, status: atualizado.status };
    }
  }

  return {
    processar(entrada: Entrada) {
      const resultado = fila.then(() => processar(entrada));
      fila = resultado.then(() => undefined, () => undefined);
      return resultado;
    },
  };
}

export type Pipeline = ReturnType<typeof createPipeline>;
