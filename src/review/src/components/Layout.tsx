import { useEffect, useRef, type ReactNode } from 'react';
import {
  Activity,
  Building2,
  ChevronDown,
  FileText,
  Inbox,
  LayoutDashboard,
  LogOut,
  Menu,
  RefreshCw,
  ScanLine,
  Settings,
  ShieldCheck,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import type { Cliente } from '../../../types';
import type { HealthSnapshot } from '../api';
import { PAGE_META, type PageKey } from '../routes';
import { Button } from './ui';

interface NavItem {
  key: PageKey;
  icon: LucideIcon;
}

const NAV_GROUPS: Array<{ label: string; items: NavItem[] }> = [
  {
    label: 'Operação',
    items: [
      { key: 'dashboard', icon: LayoutDashboard },
      { key: 'review', icon: Inbox },
      { key: 'documents', icon: FileText },
    ],
  },
  {
    label: 'Gestão',
    items: [{ key: 'clientes', icon: Users }],
  },
  {
    label: 'Sistema',
    items: [
      { key: 'jobs', icon: Activity },
      { key: 'settings', icon: Settings },
    ],
  },
];

interface AppShellProps {
  children: ReactNode;
  page: PageKey;
  clientes: Cliente[];
  clientId: string;
  onClientChange: (id: string) => void;
  health: HealthSnapshot | null;
  healthLoading: boolean;
  onRefresh: () => void;
  onNavigate: (page: PageKey) => void;
  mobileOpen: boolean;
  onToggleMobile: () => void;
  onCloseMobile: () => void;
  onSignOut: () => void;
}

function HealthPill({ health, loading }: { health: HealthSnapshot | null; loading: boolean }) {
  const state = health?.state ?? 'unknown';
  const label = loading && !health
    ? 'Verificando API'
    : state === 'ok'
      ? 'API operacional'
      : state === 'degraded'
        ? 'API com alertas'
        : state === 'offline'
          ? 'API offline'
          : 'Status desconhecido';

    return (
    <span className={`health-pill health-${state}`} title={health?.message} data-testid="health-pill">
      <span className="health-dot" aria-hidden />
      {label}
    </span>
  );
}

export function AppShell({
  children,
  page,
  clientes,
  clientId,
  onClientChange,
  health,
  healthLoading,
  onRefresh,
  onNavigate,
  mobileOpen,
  onToggleMobile,
  onCloseMobile,
  onSignOut,
}: AppShellProps) {
  const selectedCliente = clientes.find((cliente) => cliente.id === clientId) ?? null;

  const navigate = (key: PageKey) => {
    onNavigate(key);
    onCloseMobile();
  };

    const content = useRef<HTMLElement>(null);
  const menu = useRef<HTMLButtonElement>(null);
  const closeMenu = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!mobileOpen) return;
    closeMenu.current?.focus();
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      onCloseMobile();
      menu.current?.focus();
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [mobileOpen, onCloseMobile]);

  return (
    <div className="app-shell">
      <a className="skip-link" href="#conteudo" onClick={(event) => { event.preventDefault(); content.current?.focus(); }}>
        Pular para o conteúdo
      </a>

      {mobileOpen ? (
        <button
          type="button"
          className="sidebar-scrim"
          aria-label="Fechar menu de navegação"
          onClick={onCloseMobile}
        />
      ) : null}

      <aside id="sidebar" className={`sidebar${mobileOpen ? ' is-open' : ''}`} aria-label="Navegação principal">
        <div className="brand">
          <span className="brand-mark" aria-hidden>
            <ScanLine size={21} />
          </span>
          <span className="brand-copy">
            <strong>Triagem Contábil</strong>
            <small>Campina Grande · PB</small>
          </span>
          <button type="button" className="sidebar-close" ref={closeMenu} onClick={() => { onCloseMobile(); menu.current?.focus(); }} aria-label="Fechar menu">
            <X size={18} aria-hidden />
          </button>
        </div>

        <div className="client-switcher">
          <div className="client-switcher-head">
            <span>Cliente ativo</span>
            <Building2 size={14} aria-hidden />
          </div>
          <div className="select-wrap">
            <select
              className="client-select"
              value={clientId}
              onChange={(event) => onClientChange(event.target.value)}
              disabled={clientes.length === 0}
              aria-label="Selecionar cliente"
              data-testid="client-select"
            >
              <option value="">{clientes.length > 0 ? 'Todos os clientes' : 'Nenhum cliente cadastrado'}</option>
              {clientes.map((cliente) => (
                <option key={cliente.id} value={cliente.id}>
                  {cliente.nome}
                  {cliente.ativo ? '' : ' (inativo)'}
                </option>
              ))}
            </select>
            <ChevronDown size={15} aria-hidden className="select-chevron" />
          </div>
          <p className="client-email" title={selectedCliente?.email_padrao}>
            {selectedCliente ? selectedCliente.email_padrao : 'Visão consolidada da operação'}
          </p>
        </div>

        <nav className="sidebar-nav" aria-label="Seções do painel">
          {NAV_GROUPS.map((group) => (
            <div className="nav-group" key={group.label}>
              <p className="nav-label">{group.label}</p>
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = page === item.key;
                  return (
                  <button
                    type="button"
                    className={`nav-item${active ? ' is-active' : ''}`}
                    key={item.key}
                    onClick={() => navigate(item.key)}
                    aria-current={active ? 'page' : undefined}
                    data-testid={`nav-${item.key}`}
                  >
                    <Icon size={18} aria-hidden />
                    <span>{PAGE_META[item.key].label}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="sidebar-foot">
          <div className="local-note">
            <ShieldCheck size={15} aria-hidden />
            <span>Processamento 100% local</span>
          </div>
          <Button variant="ghost" size="sm" icon={LogOut} onClick={onSignOut}>Sair</Button>
        </div>
      </aside>

      <div className="app-main">
        <header className="topbar">
          <button
            type="button"
            className="btn btn-ghost btn-sm topbar-menu"
            ref={menu}
            onClick={onToggleMobile}
            aria-label="Abrir menu de navegação"
            aria-expanded={mobileOpen}
            aria-controls="sidebar"
          >
            <Menu size={19} aria-hidden />
          </button>
          <div className="topbar-context">
            <span className="topbar-env">
              <span className="topbar-env-dot" aria-hidden />
              Ambiente local
            </span>
            <span className="topbar-divider" aria-hidden />
            <span className="topbar-client">{selectedCliente?.nome ?? 'Todos os clientes'}</span>
          </div>
          <div className="topbar-actions">
            <HealthPill health={health} loading={healthLoading} />
            <Button
              variant="ghost"
              size="sm"
              icon={RefreshCw}
              className={healthLoading ? 'is-refreshing' : ''}
              onClick={onRefresh}
              aria-label="Atualizar dados"
              title="Atualizar dados"
            />
          </div>
        </header>

        <main id="conteudo" className="page" tabIndex={-1} ref={content}>
          {children}
        </main>
      </div>
    </div>
  );
}
