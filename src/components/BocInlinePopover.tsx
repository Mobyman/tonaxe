import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';

import { Button } from '@gravity-ui/uikit';

import { parseBoc } from '../lib/boc';
import { getCellSemantics } from '../lib/bocSemantics';
import { tokenizeBocBuffer, type BocTokenLayout } from '../lib/bocTokens';
import { OpcodeChip } from './OpcodeChip';

type BocInlinePopoverProps = {
  boc: string;
  anchorRect: DOMRect;
  onClose: () => void;
  onOpenInspector?: () => void;
};

export function BocInlinePopover({
  boc,
  anchorRect,
  onClose,
  onOpenInspector,
}: BocInlinePopoverProps) {
  const [layout, setLayout] = useState<BocTokenLayout | null>(null);
  const [cells, setCells] = useState<ReturnType<typeof parseBoc>['cells']>([]);
  const [error, setError] = useState<string | null>(null);
  const [selectedTokenId, setSelectedTokenId] = useState<string | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try {
      const { buffer, cells: parsedCells } = parseBoc(boc, 'auto');
      const nextLayout = tokenizeBocBuffer(buffer);
      setLayout(nextLayout);
      setCells(parsedCells);
      setError(null);
      const firstData = nextLayout.tokens.find((token) => token.kind === 'cell-data');
      setSelectedTokenId(firstData?.id ?? nextLayout.tokens[0]?.id ?? null);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to parse BOC.';
      setError(message);
      setLayout(null);
      setCells([]);
    }
  }, [boc]);

  const selectedToken = useMemo(() => {
    if (!layout) return null;
    if (!selectedTokenId) return layout.tokens[0] ?? null;
    return layout.tokens.find((token) => token.id === selectedTokenId) ?? layout.tokens[0] ?? null;
  }, [layout, selectedTokenId]);

  const selectedCell = useMemo(() => {
    if (!selectedToken || selectedToken.cell === undefined) return null;
    return cells[selectedToken.cell] ?? null;
  }, [cells, selectedToken]);

  const semantic = useMemo(() => {
    if (!selectedCell) return null;
    return getCellSemantics(selectedCell);
  }, [selectedCell]);

  const style = useMemo(() => {
    const padding = 12;
    const maxWidth = 540;
    const minWidth = 360;
    const viewportWidth = typeof window === 'undefined' ? 1200 : window.innerWidth;
    const viewportHeight = typeof window === 'undefined' ? 800 : window.innerHeight;
    const left = Math.min(
      Math.max(anchorRect.left, padding),
      viewportWidth - maxWidth - padding,
    );
    const top = Math.min(
      anchorRect.bottom + 8,
      viewportHeight - 220,
    );
    return {
      top,
      left,
      minWidth,
      maxWidth,
    } as CSSProperties;
  }, [anchorRect]);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    const handleClick = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (popoverRef.current && popoverRef.current.contains(target)) return;
      onClose();
    };
    const handleScroll = () => onClose();
    window.addEventListener('keydown', handleKey);
    window.addEventListener('mousedown', handleClick);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', handleScroll);
    return () => {
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('mousedown', handleClick);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', handleScroll);
    };
  }, [onClose]);

  return (
    <div className="boc-popover" style={style} ref={popoverRef}>
      <div className="boc-popover-header">
        <div>
          <div className="boc-popover-title">BOC inline inspector</div>
          <div className="boc-popover-hint">Click segments to see semantic hints</div>
        </div>
        <div className="boc-popover-actions">
          {onOpenInspector ? (
            <Button view="flat" size="s" onClick={onOpenInspector}>
              Open full inspector
            </Button>
          ) : null}
          <Button view="flat" size="s" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>

      {error ? (
        <div className="panel-hint">{error}</div>
      ) : layout ? (
        <div className="boc-layout">
          <div className="boc-meta">
            <span className="boc-meta-chip">Format: {layout.format}</span>
            <span className="boc-meta-chip">Cells: {layout.cellCount}</span>
            <span className="boc-meta-chip">Roots: {layout.rootCount}</span>
            <span className="boc-meta-chip">Bytes: {layout.totalBytes}</span>
          </div>
          <div className="boc-token-grid" role="list">
            {layout.items.map((item) =>
              item.type === 'label' ? (
                <div key={item.id} className="boc-token-section">
                  {item.text}
                </div>
              ) : (
                <button
                  key={item.token.id}
                  type="button"
                  className={`boc-token boc-token--${item.token.kind}${selectedToken?.id === item.token.id ? ' is-selected' : ''}`}
                  onClick={() => setSelectedTokenId(item.token.id)}
                  title={item.token.hint ?? item.token.label}
                >
                  <span className="boc-token-label">{item.token.label}</span>
                  <span className="boc-token-hex mono">{item.token.hex}</span>
                </button>
              ),
            )}
          </div>
          {selectedToken ? (
            <div className="boc-token-details">
              <div className="boc-token-title">{selectedToken.label}</div>
              <div className="boc-token-meta">
                <span>Offset: {selectedToken.offset}</span>
                <span>Length: {selectedToken.length}</span>
                {selectedToken.cell !== undefined ? <span>Cell: {selectedToken.cell}</span> : null}
                <span>Kind: {selectedToken.kind}</span>
              </div>
              <div className="boc-token-hex mono">{selectedToken.hex}</div>
              {selectedToken.details.length ? (
                <div className="boc-token-kv">
                  {selectedToken.details.map((detail) => (
                    <div key={`${selectedToken.id}-${detail.label}`} className="boc-token-kv-item">
                      <div className="boc-token-kv-label">{detail.label}</div>
                      <div className="boc-token-kv-value mono">{detail.value}</div>
                    </div>
                  ))}
                </div>
              ) : null}
              {semantic ? (
                <div className="boc-semantic">
                  <div className="boc-semantic-title">Semantic: {semantic.title}</div>
                  {semantic.details.length ? (
                    <div className="boc-semantic-kv">
                      {semantic.details.map((detail) => (
                        <div key={`${selectedToken.id}-${detail.label}`} className="boc-semantic-kv-item">
                          <div className="boc-semantic-kv-label">{detail.label}</div>
                          <div className="boc-semantic-kv-value mono">{detail.value}</div>
                        </div>
                      ))}
                    </div>
                  ) : null}
                  {semantic.kind === 'transaction' ? (
                    <div className="boc-semantic-hint">
                      In opcode:{' '}
                      <OpcodeChip opcodeHex={semantic.txView.inMessage?.opcodeHex ?? null} />
                    </div>
                  ) : null}
                  {semantic.kind === 'message' ? (
                    <div className="boc-semantic-hint">
                      Opcode:{' '}
                      <OpcodeChip opcodeHex={semantic.message.opcodeHex ?? null} />
                    </div>
                  ) : null}
                  {semantic.kind === 'other' ? (
                    <pre className="json-view">{semantic.payload}</pre>
                  ) : null}
                </div>
              ) : (
                <div className="boc-semantic-hint">No semantic decoder matched.</div>
              )}
            </div>
          ) : (
            <div className="panel-hint">Click a token to inspect its meaning.</div>
          )}
        </div>
      ) : (
        <div className="panel-hint">Paste a BOC to inspect.</div>
      )}
    </div>
  );
}
