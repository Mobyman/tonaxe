import { useState } from 'react';

import { Button, ClipboardIcon } from '@gravity-ui/uikit';

type TruncateValueProps = {
  value?: string | number | null;
  label: string;
  className?: string;
  mono?: boolean;
  withCopy?: boolean;
  placeholder?: string;
};

export function TruncateValue({
  value,
  label,
  className,
  mono = false,
  withCopy = false,
  placeholder = '—',
}: TruncateValueProps) {
  const [copied, setCopied] = useState(false);
  const text = value === undefined || value === null ? '' : String(value);
  const display = text || placeholder;

  const handleCopy = async () => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      setCopied(false);
    }
  };

  return (
    <span className={`truncate-wrap${className ? ` ${className}` : ''}`}>
      <span
        className={`truncate-text${mono ? ' mono' : ''}`}
        title={text || undefined}
      >
        {display}
      </span>
      {withCopy && text ? (
        <Button
          view="flat"
          size="s"
          className={`icon-button inline-copy${copied ? ' is-copied' : ''}`}
          onClick={handleCopy}
          aria-label={`Copy ${label}`}
          title={copied ? 'Copied' : `Copy ${label}`}
        >
          <ClipboardIcon className="copy-icon" status={copied ? 'success' : 'pending'} />
        </Button>
      ) : null}
    </span>
  );
}
