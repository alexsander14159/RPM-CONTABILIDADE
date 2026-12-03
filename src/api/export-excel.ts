import ExcelJS from 'exceljs';
import type { Documento, DocumentType, Lancamento } from '../types.js';

type Item = { documento: Documento; lancamento: Lancamento };

const moeda = '"R$" #,##0.00';
const data = 'dd/mm/yyyy';
const tipos: Record<DocumentType, string> = {
  nfse_cg: 'NFS-e', nfe_xml: 'NF-e', energisa: 'Conta de energia', cagepa: 'Conta de água',
  boleto: 'Boleto', pix_despesa: 'Pix / despesa', desconhecido: 'Outros',
};

function dataExcel(iso: string | null | undefined) {
  const dia = iso?.slice(0, 10);
  if (!dia || !/^\d{4}-\d{2}-\d{2}$/.test(dia)) return null;
  const valor = new Date(`${dia}T00:00:00.000Z`);
  return Number.isNaN(valor.valueOf()) || valor.toISOString().slice(0, 10) !== dia ? null : valor;
}

function identificacao(documento: string | null) {
  const digitos = documento?.replace(/\D/g, '');
  if (digitos?.length === 11) return `***.***.***-${digitos.slice(-2)}`;
  if (digitos?.length === 14) return digitos.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  return null;
}

function estiloCabecalho(planilha: ExcelJS.Worksheet) {
  const linha = planilha.getRow(1);
  linha.height = 24;
  linha.eachCell((celula) => {
    celula.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF233B50' } };
    celula.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    celula.alignment = { vertical: 'middle' };
  });
}

export function criarPlanilhaLancamentos(itens: Item[], mes?: string) {
  const workbook = new ExcelJS.Workbook();
  const resumo = workbook.addWorksheet('Resumo', { views: [{ showGridLines: false }] });
  resumo.columns = [{ header: 'Exportação contábil', width: 29 }, { header: 'Resultado', width: 20 }];
  resumo.addRow(['Lançamentos aprovados', itens.length]);
  const totalCentavos = itens.reduce((total, item) => total + (item.lancamento.dados.valor_centavos ?? 0), 0);
  resumo.addRow(['Total exportado', totalCentavos / 100]).getCell(2).numFmt = moeda;
  resumo.getRow(3).font = { bold: true, color: { argb: 'FF233B50' } };
  resumo.addRow(['Mês de referência', mes ? `${mes.slice(5)}/${mes.slice(0, 4)}` : 'Todos os meses']);
  estiloCabecalho(resumo);

  const planilha = workbook.addWorksheet('Lançamentos', { views: [{ state: 'frozen', ySplit: 1, showGridLines: false }] });
  planilha.columns = [
    { header: 'Cliente', width: 30 },
    { header: 'Tipo', width: 22 },
    { header: 'Emitente', width: 36 },
    { header: 'CPF/CNPJ do emitente', width: 23 },
    { header: 'Número / referência', width: 24 },
    { header: 'Competência', width: 16 },
    { header: 'Vencimento', width: 16, style: { numFmt: data } },
    { header: 'Valor (R$)', width: 17, style: { numFmt: moeda } },
    { header: 'Aprovação', width: 17 },
    { header: 'Data da aprovação', width: 22, style: { numFmt: data } },
    { header: 'Arquivo original', width: 40 },
    { header: 'ID do registro', width: 40 },
  ];
  for (const { documento, lancamento } of itens) {
    const dados = lancamento.dados;
    const competencia = dados.competencia?.match(/^(\d{4})-(\d{2})/);
    const linha = planilha.addRow([
      documento.cliente_nome ?? documento.cliente_id,
      tipos[documento.tipo], dados.emitente_nome, identificacao(dados.emitente_documento),
      dados.numero_documento ?? dados.numero_rps ?? dados.matricula,
      competencia ? `${competencia[2]}/${competencia[1]}` : dados.competencia,
      dataExcel(dados.data_vencimento), dados.valor_centavos === null ? null : dados.valor_centavos / 100,
      documento.status === 'aprovado_auto' ? 'Automática' : 'Manual',
      dataExcel(lancamento.aprovado_em), documento.nome_arquivo, documento.id,
    ]);
    if (linha.number % 2 === 0) linha.eachCell((celula) => {
      celula.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF0F5F9' } };
    });
  }
  planilha.autoFilter = `A1:L${Math.max(planilha.rowCount, 1)}`;
  estiloCabecalho(planilha);
  return workbook;
}
