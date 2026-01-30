import { useState } from 'react';

import { Button, ClipboardIcon } from '@gravity-ui/uikit';

import { getOpcodeName } from '../lib/opcodes';
import { OpcodeBadge } from './OpcodeBadge';

type OpcodeChipProps = {
  opcodeHex?: string | null;
  opcodeName?: string | null;
  className?: string;
};

export function OpcodeChip({ opcodeHex, opcodeName, className }: OpcodeChipProps) {
  const [copied, setCopied] = useState(false);
  const resolvedName = opcodeName ?? getOpcodeName(opcodeHex ?? undefined);
  const label = resolvedName ?? opcodeHex ?? '—';
  const tooltip = opcodeHex ? `Opcode ${opcodeHex}` : label;

  const handleCopy = async () => {
    if (!opcodeHex) return;
    try {
      await navigator.clipboard.writeText(opcodeHex);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      setCopied(false);
    }
  };

  if (label === '—') {
    return <span className="opcode-empty">—</span>;
  }

  return (
    <span className={`opcode-chip${className ? ` ${className}` : ''}`}>
      <OpcodeBadge name={label} title={tooltip} />
      {opcodeHex ? (
        <Button
          view="flat"
          size="s"
          className={`icon-button inline-copy${copied ? ' is-copied' : ''}`}
          onClick={handleCopy}
          aria-label="Copy opcode"
          title={copied ? 'Copied' : `Copy ${opcodeHex}`}
        >
          <ClipboardIcon className="copy-icon" status={copied ? 'success' : 'pending'} />
        </Button>
      ) : null}
    </span>
  );
}
