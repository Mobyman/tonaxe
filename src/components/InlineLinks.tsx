import type { ReactNode } from 'react';

export type InlineLink = {
  label: string;
  href?: string;
  onClick?: () => void;
  title?: string;
  disabled?: boolean;
  icon?: ReactNode;
  iconOnly?: boolean;
};

type InlineLinksProps = {
  items: InlineLink[];
  className?: string;
};

export function InlineLinks({ items, className }: InlineLinksProps) {
  const visible = items.filter((item) => item.label);
  if (!visible.length) return null;
  return (
    <div className={`inline-links${className ? ` ${className}` : ''}`}>
      {visible.map((item) => {
        const title = item.title ?? item.label;
        const content = (
          <>
            {item.icon ? <span className="inline-link-icon">{item.icon}</span> : null}
            <span className="inline-link-label">{item.label}</span>
          </>
        );
        const linkClass = `inline-link${item.disabled ? ' is-disabled' : ''}${
          item.iconOnly ? ' is-icon-only' : ''
        }`;

        if (item.href) {
          return (
            <a
              key={item.label}
              className={linkClass}
              href={item.href}
              target="_blank"
              rel="noreferrer"
              title={title}
              aria-label={item.iconOnly ? title : undefined}
              aria-disabled={item.disabled ? 'true' : undefined}
            >
              {content}
            </a>
          );
        }

        return (
          <button
            key={item.label}
            type="button"
            className={linkClass}
            onClick={item.disabled ? undefined : item.onClick}
            title={title}
            aria-label={item.iconOnly ? title : undefined}
            disabled={item.disabled}
          >
            {content}
          </button>
        );
      })}
    </div>
  );
}
