export const PAGE_KEYS = [
  'dashboard',
  'review',
  'documents',
  'clientes',
  'jobs',
  'settings',
] as const;

export type PageKey = (typeof PAGE_KEYS)[number];

export interface PageMeta {
  label: string;
  title: string;
  description: string;
}

export const PAGE_META: Record<PageKey, PageMeta> = {
  dashboard: {
    label: 'Visão geral',
    title: 'Visão geral',
    description: 'Indicadores reais da operação, volume por tipo e evolução diária.',
  },
  review: {
    label: 'Fila de revisão',
    title: 'Fila de revisão',
    description: 'Documentos que exigem conferência humana antes do lançamento.',
  },
  documents: {
    label: 'Documentos',
    title: 'Documentos e histórico',
    description: 'Consulte todos os arquivos processados, com filtros e status.',
  },
  clientes: {
    label: 'Clientes',
    title: 'Clientes',
    description: 'Escritórios atendidos, contatos e ativação do isolamento por cliente.',
  },
  jobs: {
    label: 'Logs e jobs',
    title: 'Logs e jobs',
    description: 'Execuções do robô, heartbeat e trilha de auditoria.',
  },
  settings: {
    label: 'Configurações',
    title: 'Configurações',
    description: 'Status das integrações locais, privacidade e ambiente.',
  },
};

export function isPageKey(value: string): value is PageKey {
  return (PAGE_KEYS as readonly string[]).includes(value);
}
