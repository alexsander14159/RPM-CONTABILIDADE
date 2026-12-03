import { XMLParser } from 'fast-xml-parser';
import type { CampoInformado } from '../validate/rules.js';
import { validarChaveNfe } from '../validate/rules.js';
import type { LancamentoDados } from '../types.js';
import { extracaoVazia, finalizarExtracao, parseValorCentavos, registrarCampo } from './helpers.js';
import type { ExtracaoResultado } from './types.js';

const OBRIGATORIOS = ['chave_nfe', 'emitente_nome', 'emitente_documento', 'valor_centavos'];

type Objeto = Record<string, unknown>;

function objeto(valor: unknown): Objeto | null {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor) ? (valor as Objeto) : null;
}

function texto(valor: unknown): string | null {
  if (valor === null || valor === undefined) return null;
  if (typeof valor === 'string') return valor.trim() || null;
  if (typeof valor === 'number') return String(valor);
  const obj = objeto(valor);
  if (obj && '#text' in obj) return texto(obj['#text']);
  return null;
}

function lista(valor: unknown): unknown[] {
  if (valor === undefined || valor === null) return [];
  return Array.isArray(valor) ? valor : [valor];
}

function dataDe(valor: string | null): string | null {
  if (!valor) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(valor);
  return match ? `${match[1]}-${match[2]}-${match[3]}` : null;
}

/**
 * NF-e XML (modelo 55). Usa `fast-xml-parser` localmente; arquivos inválidos
 * retornam extração vazia, nunca dados inventados.
 */
export function extrairNfeXml(xml: string): ExtracaoResultado {
  const parser = new XMLParser({
    processEntities: false,
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    parseTagValue: false,
    trimValues: true,
  });

  let documento: Objeto;
  try {
    const parsed: unknown = parser.parse(xml);
    const raiz = objeto(parsed);
    if (!raiz) return extracaoVazia('nfe_xml', 'xml', 'XML sem objeto raiz');
    documento = raiz;
  } catch {
    return extracaoVazia('nfe_xml', 'xml', 'XML inválido ou truncado');
  }

  const nfeProc = objeto(documento['nfeProc']);
  const nfe = objeto((nfeProc ?? documento)['NFe']) ?? objeto(documento['NFe']);
  const infNFe = nfe ? objeto(nfe['infNFe']) : null;
  if (!infNFe) return extracaoVazia('nfe_xml', 'xml', 'XML não contém infNFe (NF-e modelo 55)');

  const ide = objeto(infNFe['ide']);
  const emit = objeto(infNFe['emit']);
  const dest = objeto(infNFe['dest']);
  const total = objeto(infNFe['total']);
  const icmsTot = total ? objeto(total['ICMSTot']) : null;

  const idAttr = texto(infNFe['@_Id']);
  const chaveBruta = idAttr ?? texto(infNFe['chave']) ?? '';
  const chave = chaveBruta.replace(/\D/g, '') || null;

  const emitenteNome = emit ? texto(emit['xNome']) : null;
  const emitenteDocumento = emit ? (texto(emit['CNPJ']) ?? texto(emit['CPF']))?.replace(/\D/g, '') ?? null : null;
  const tomadorNome = dest ? texto(dest['xNome']) : null;
  const tomadorDocumento = dest ? (texto(dest['CNPJ']) ?? texto(dest['CPF']))?.replace(/\D/g, '') ?? null : null;

  const valorTexto = icmsTot ? texto(icmsTot['vNF']) : null;
  const valorCentavos = parseValorCentavos(valorTexto);
  const dataEmissao = dataDe(ide ? texto(ide['dhEmi']) : null);
  const numeroDocumento = ide ? texto(ide['nNF']) : null;

  const duplicatas = objeto(infNFe['cobr']) ? lista(objeto(infNFe['cobr'])?.['dup']) : [];
  const primeiraDup = objeto(duplicatas[0]);
  const vencimento = primeiraDup ? dataDe(texto(primeiraDup['dVenc'])) : null;

  const itens = lista(infNFe['det']).length;
  const campos: CampoInformado[] = [];
  registrarCampo(campos, 'chave_nfe', chave, chave && validarChaveNfe(chave) ? 0.99 : 0.6);
  registrarCampo(campos, 'emitente_nome', emitenteNome, 0.99);
  registrarCampo(campos, 'emitente_documento', emitenteDocumento, 0.99);
  registrarCampo(campos, 'tomador_nome', tomadorNome, 0.97);
  registrarCampo(campos, 'tomador_documento', tomadorDocumento, 0.97);
  registrarCampo(campos, 'valor_centavos', valorCentavos, 0.99);
  registrarCampo(campos, 'numero_documento', numeroDocumento, 0.98);
  registrarCampo(campos, 'data_vencimento', vencimento, 0.95);
  registrarCampo(campos, 'competencia', dataEmissao?.slice(0, 7) ?? null, 0.95);

  const avisos: string[] = [];
  if (chave && !validarChaveNfe(chave)) avisos.push('Chave de acesso com dígito verificador inválido');
  if (itens > 0) avisos.push(`Itens na NF-e: ${itens}`);

  const dados: LancamentoDados = {
    tipo: 'nfe_xml',
    valor_centavos: valorCentavos,
    data_vencimento: vencimento,
    competencia: dataEmissao?.slice(0, 7) ?? null,
    emitente_nome: emitenteNome,
    emitente_documento: emitenteDocumento,
    tomador_nome: tomadorNome,
    tomador_documento: tomadorDocumento,
    numero_documento: numeroDocumento,
    chave_nfe: chave,
    observacoes: dataEmissao ? `Emissão: ${dataEmissao}` : null,
  };

  return finalizarExtracao({
    tipo: 'nfe_xml',
    origemTexto: 'xml',
    dados,
    campos,
    obrigatorios: OBRIGATORIOS,
    avisos,
  });
}
