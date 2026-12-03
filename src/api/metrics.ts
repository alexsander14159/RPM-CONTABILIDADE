import type { DashboardMetrics, Documento } from '../types.js';

export function calcularMetricas(documentos: Documento[], minutosPorDocumento: number): DashboardMetrics {
  const tipos = new Map<Documento['tipo'], DashboardMetrics['por_tipo'][number]>();
  const dias = new Map<string, DashboardMetrics['historico_diario'][number]>();
  let automaticos = 0;
  let manuais = 0;
  let revisao = 0;
  let rejeitados = 0;
  let erros = 0;
  for (const doc of documentos) {
    const data = doc.recebido_em.slice(0, 10);
    const dia = dias.get(data) ?? { data, aprovados: 0, revisao: 0, erro: 0 };
    const tipo = tipos.get(doc.tipo) ?? {
      tipo: doc.tipo, total: 0, aprovados_auto: 0, aguardando_revisao: 0, erro: 0, confianca_media_pct: 0,
    };
    tipo.total++;
    tipo.confianca_media_pct += doc.confianca_geral * 100;
    switch (doc.status) {
      case 'aprovado_auto': automaticos++; tipo.aprovados_auto++; dia.aprovados++; break;
      case 'aprovado_humano': manuais++; dia.aprovados++; break;
      case 'aguardando_revisao': revisao++; tipo.aguardando_revisao++; dia.revisao++; break;
      case 'rejeitado': rejeitados++; break;
      case 'erro': erros++; tipo.erro++; dia.erro++; break;
    }
    tipos.set(doc.tipo, tipo);
    dias.set(data, dia);
  }
  const total = documentos.length;
  return {
    total_processados: total, aprovados_auto: automaticos, aprovados_humano: manuais,
    aguardando_revisao: revisao, rejeitados, com_erro: erros,
    taxa_automacao_pct: total ? automaticos / total * 100 : 0,
    horas_economizadas_estimadas: automaticos * minutosPorDocumento / 60,
    minutos_por_doc_estimado: minutosPorDocumento,
    por_tipo: [...tipos.values()].map((tipo) => ({
      ...tipo, confianca_media_pct: tipo.confianca_media_pct / tipo.total,
    })).sort((a, b) => b.total - a.total),
    historico_diario: [...dias.values()].sort((a, b) => a.data.localeCompare(b.data)).slice(-14),
  };
}
