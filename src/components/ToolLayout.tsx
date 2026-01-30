import { useEffect, useState, type ReactNode } from 'react';

import { Button, Icon } from '@gravity-ui/uikit';
import { ChevronsLeft, ChevronsRight } from '@gravity-ui/icons';

type ToolLayoutProps = {
  title: string;
  description?: string;
  actions?: ReactNode;
  settings?: ReactNode;
  settingsTitle?: string;
  children: ReactNode;
};

const SETTINGS_STORAGE_KEY = 'tonaxe-tool-settings';

export function ToolLayout({
  title,
  description,
  actions,
  settings,
  settingsTitle = 'Settings',
  children,
}: ToolLayoutProps) {
  const [isSettingsCollapsed, setIsSettingsCollapsed] = useState(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem(SETTINGS_STORAGE_KEY) === 'collapsed';
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(
      SETTINGS_STORAGE_KEY,
      isSettingsCollapsed ? 'collapsed' : 'expanded',
    );
  }, [isSettingsCollapsed]);

  const hasSettings = Boolean(settings);
  const layoutClass = [
    'tool-layout',
    !hasSettings ? 'is-full' : '',
    isSettingsCollapsed ? 'is-collapsed' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <section className="tool">
      <header className="tool-header">
        <div>
          <h2>{title}</h2>
          {description ? <p>{description}</p> : null}
        </div>
        <div className="tool-actions">
          {actions}
          {hasSettings ? (
            <Button
              view="flat"
              size="m"
              className="icon-button tool-settings-toggle"
              onClick={() => setIsSettingsCollapsed((current) => !current)}
              aria-label={isSettingsCollapsed ? 'Show settings' : 'Hide settings'}
              title={isSettingsCollapsed ? 'Show settings' : 'Hide settings'}
            >
              <Icon data={isSettingsCollapsed ? ChevronsLeft : ChevronsRight} size={18} />
            </Button>
          ) : null}
        </div>
      </header>

      <div className={layoutClass}>
        <div className="tool-main">{children}</div>
        {hasSettings && !isSettingsCollapsed ? (
          <aside className="tool-settings">
            <div className="tool-settings-header">
              <div className="tool-settings-title">{settingsTitle}</div>
            </div>
            <div className="tool-settings-content">{settings}</div>
          </aside>
        ) : null}
      </div>
    </section>
  );
}
