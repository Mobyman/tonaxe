import { useEffect, useMemo, useState, type ComponentType } from 'react';

import { Button, Icon, ThemeProvider, type IconData } from '@gravity-ui/uikit';
import {
  AbbrApi,
  Archive,
  ChevronsLeft,
  ChevronsRight,
  CircleLink,
  Cube,
  FolderTree,
  Gear,
  Globe,
  Layers,
  LayoutCells,
  PersonMagnifier,
  Server,
  Terminal,
  Timeline,
} from '@gravity-ui/icons';

import { AddressTool } from './tools/AddressTool';
import { TonApiTool, ToncenterTool } from './tools/ApiExplorerTool';
import { BocTool } from './tools/BocTool';
import { AccountExplorerTool } from './tools/AccountExplorerTool';
import { JettonNftInspectorTool } from './tools/JettonNftInspectorTool';
import { CellBuilderTool } from './tools/CellBuilderTool';
import { BlockProofTool } from './tools/BlockProofTool';
import { DnsTool } from './tools/DnsTool';
import { LiteConfigTool } from './tools/LiteConfigTool';
import { LiteNodeTool } from './tools/LiteNodeTool';
import { StackTool } from './tools/StackTool';
import { StateInitTool } from './tools/StateInitTool';
import { TraceTool } from './tools/TraceTool';
import { TonStorageTool } from './tools/TonStorageTool';
import { getPackedState, setToolStateUrl } from './lib/urlState';

type Tool = {
  id: string;
  name: string;
  description: string;
  component: ComponentType;
  icon: IconData;
};

const tools: Tool[] = [
  {
    id: 'lite-config',
    name: 'Lite config',
    description: 'Convert liteserver config',
    component: LiteConfigTool,
    icon: Gear,
  },
  {
    id: 'boc-inspector',
    name: 'BOC inspector',
    description: 'Decode TL-B + cells',
    component: BocTool,
    icon: Archive,
  },
  {
    id: 'cell-builder',
    name: 'Cell builder',
    description: 'Bits + refs -> BOC',
    component: CellBuilderTool,
    icon: LayoutCells,
  },
  {
    id: 'address',
    name: 'Address tools',
    description: 'Convert address formats',
    component: AddressTool,
    icon: CircleLink,
  },
  {
    id: 'block-proofs',
    name: 'Blocks / Proofs',
    description: 'Decode block data & proofs',
    component: BlockProofTool,
    icon: Layers,
  },
  {
    id: 'ton-dns',
    name: 'TON DNS',
    description: 'Resolve DNS records',
    component: DnsTool,
    icon: Globe,
  },
  {
    id: 'ton-storage',
    name: 'TON Storage',
    description: 'Debug storage bags',
    component: TonStorageTool,
    icon: FolderTree,
  },
  {
    id: 'account-explorer',
    name: 'Account explorer',
    description: 'Inspect state and transactions',
    component: AccountExplorerTool,
    icon: PersonMagnifier,
  },
  {
    id: 'jetton-nft',
    name: 'Jetton / NFT',
    description: 'Inspect jetton & NFT contracts',
    component: JettonNftInspectorTool,
    icon: Cube,
  },
  {
    id: 'state-init',
    name: 'StateInit',
    description: 'Build StateInit + address',
    component: StateInitTool,
    icon: Cube,
  },
  {
    id: 'tvm-stack',
    name: 'TVM stack',
    description: 'runMethod helper',
    component: StackTool,
    icon: Terminal,
  },
  {
    id: 'tx-trace',
    name: 'Tx trace',
    description: 'Transaction phases',
    component: TraceTool,
    icon: Timeline,
  },
  {
    id: 'lite-node',
    name: 'Lite node',
    description: 'Direct lite queries',
    component: LiteNodeTool,
    icon: Server,
  },
  {
    id: 'tonapi',
    name: 'TONAPI',
    description: 'OpenAPI client',
    component: TonApiTool,
    icon: AbbrApi,
  },
  {
    id: 'toncenter',
    name: 'TON Center',
    description: 'Indexer API v3',
    component: ToncenterTool,
    icon: AbbrApi,
  },
];

export default function App() {
  const readThemeCookie = () => {
    if (typeof document === 'undefined') return undefined;
    const cookie = document.cookie
      .split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith('tonaxe-theme='));
    if (!cookie) return undefined;
    const value = cookie.split('=')[1];
    return value === 'dark' || value === 'light' ? value : undefined;
  };

  const [activeToolId, setActiveToolId] = useState(() => {
    if (typeof window === 'undefined') return tools[0].id;
    const params = new URLSearchParams(window.location.search);
    const packed = getPackedState();
    const toolId = packed?.tool ?? params.get('tool');
    if (toolId === 'tx-explorer') return 'tx-trace';
    return tools.find((tool) => tool.id === toolId)?.id ?? tools[0].id;
  });
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem('tonaxe-sidebar') === 'collapsed';
  });
  const [theme, setTheme] = useState<'light' | 'dark'>(
    () => readThemeCookie() ?? 'light',
  );

  const activeTool = useMemo(
    () => tools.find((tool) => tool.id === activeToolId) ?? tools[0],
    [activeToolId],
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    const hasState = url.searchParams.has('state');
    const packed = getPackedState();
    if (hasState) {
      if (packed && packed.tool === activeToolId) return;
      setToolStateUrl(activeToolId, {});
      return;
    }
    const hasLegacyParams = Array.from(url.searchParams.keys()).some(
      (key) => key !== 'tool',
    );
    if (hasLegacyParams) return;
    setToolStateUrl(activeToolId, {});
  }, [activeToolId]);

  const isExplorerTool =
    activeTool.id === 'tonapi' ||
    activeTool.id === 'toncenter' ||
    activeTool.id === 'lite-node';
  const isWideTool =
    isExplorerTool ||
    new Set([
      'boc-inspector',
      'cell-builder',
      'state-init',
      'tvm-stack',
      'tx-trace',
      'account-explorer',
      'jetton-nft',
      'address',
      'ton-dns',
      'ton-storage',
      'block-proofs',
    ]).has(activeTool.id);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(
      'tonaxe-sidebar',
      isSidebarCollapsed ? 'collapsed' : 'expanded',
    );
  }, [isSidebarCollapsed]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.cookie = `tonaxe-theme=${theme}; Path=/; Max-Age=31536000; SameSite=Lax`;
  }, [theme]);

  return (
    <ThemeProvider theme={theme}>
      <div className={`app-shell${isSidebarCollapsed ? ' is-collapsed' : ''}`}>
        <aside className={`sidebar${isSidebarCollapsed ? ' is-collapsed' : ''}`}>
          <div className="sidebar-content">
            <div className="brand">
              <h1>Tonaxe</h1>
              <p>Minimal TON utilities.</p>
            </div>

            <div className="sidebar-section">
              <div className="tool-list">
                {tools.map((tool) => (
                  <Button
                    key={tool.id}
                    view="flat"
                    size="l"
                    width="max"
                    pin="brick-brick"
                    selected={tool.id === activeToolId}
                    className="tool-nav-button"
                    onClick={() => setActiveToolId(tool.id)}
                    title={`${tool.name} - ${tool.description}`}
                    aria-label={tool.name}
                  >
                    <span className="tool-nav-icon">
                      <Icon data={tool.icon} size={18} />
                    </span>
                    <span className="tool-nav-text">
                      <span className="tool-nav-title">{tool.name}</span>
                    </span>
                  </Button>
                ))}
              </div>
            </div>
          </div>

          <div className="sidebar-footer">
            <Button
              view="flat"
              size="m"
              className="icon-button sidebar-toggle"
              onClick={() => setIsSidebarCollapsed((current) => !current)}
              aria-label={isSidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              title={isSidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              <Icon data={isSidebarCollapsed ? ChevronsRight : ChevronsLeft} size={18} />
            </Button>
            <Button
              view="flat"
              size="m"
              className="icon-button theme-toggle"
              onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
              aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}
              title={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}
            >
              {theme === 'light' ? (
                <svg
                  className="theme-icon"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path d="M21 12.79A9 9 0 1 1 11.21 3a7 7 0 0 0 9.79 9.79z" />
                </svg>
              ) : (
                <svg
                  className="theme-icon"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="12" r="4" />
                  <line x1="12" y1="2" x2="12" y2="5" />
                  <line x1="12" y1="19" x2="12" y2="22" />
                  <line x1="2" y1="12" x2="5" y2="12" />
                  <line x1="19" y1="12" x2="22" y2="12" />
                  <line x1="4.2" y1="4.2" x2="6.4" y2="6.4" />
                  <line x1="17.6" y1="17.6" x2="19.8" y2="19.8" />
                  <line x1="4.2" y1="19.8" x2="6.4" y2="17.6" />
                  <line x1="17.6" y1="6.4" x2="19.8" y2="4.2" />
                </svg>
              )}
            </Button>
          </div>
        </aside>

        <main className={`main${isExplorerTool ? ' is-locked' : ''}`}>
          <div className={`tool-card${isWideTool ? ' is-wide' : ''}`}>
            <activeTool.component key={activeTool.id} />
          </div>
        </main>
      </div>
    </ThemeProvider>
  );
}
