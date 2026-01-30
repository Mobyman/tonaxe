import type { ReactNode } from 'react';

export type InlineLink = {
  label: string;
  href?: string;
  onClick?: () => void;
  title?: string;
  disabled?: boolean;
  icon?: ReactNode;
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
        const content = (
          <>
            {item.icon ? <span className="inline-link-icon">{item.icon}</span> : null}
            <span>{item.label}</span>
          </>
        );

        if (item.href) {
          return (
            <a
              key={item.label}
              className={`inline-link${item.disabled ? ' is-disabled' : ''}`}
              href={item.href}
              target="_blank"
              rel="noreferrer"
              title={item.title ?? item.label}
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
            className={`inline-link${item.disabled ? ' is-disabled' : ''}`}
            onClick={item.disabled ? undefined : item.onClick}
            title={item.title ?? item.label}
            disabled={item.disabled}
          >
            {content}
          </button>
        );
      })}
    </div>
  );
}
