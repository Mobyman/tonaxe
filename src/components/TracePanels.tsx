import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';

import { InlineLinks, type InlineLink } from './InlineLinks';
import { OpcodeBadge } from './OpcodeBadge';
import { OpcodeChip } from './OpcodeChip';
import { TruncateValue } from './TruncateValue';
import { buildToolUrl } from '../lib/toolLinks';
import { type TraceView } from '../lib/trace';

type SummaryItem = {
  label: string;
  value: string;
  copy?: boolean;
  links?: InlineLink[];
  badge?: boolean;
  opcodeHex?: string | null;
};

type NodeDetailRow = {
  label: string;
  value?: string;
  opcodeHex?: string | null;
  links?: InlineLink[];
};

type NodeDetails = {
  title: string;
  rows: NodeDetailRow[];
  actions?: InlineLink[];
  jump?: InlineLink[];
};

type TracePanelsProps = {
  traceView: TraceView | null;
  idPrefix?: string;
};

export function TracePanels({ traceView, idPrefix = 'trace' }: TracePanelsProps) {
  const [selectedNode, setSelectedNode] = useState<{
    kind: 'tx' | 'in' | 'out';
    index?: number;
  } | null>(null);
  const graphCanvasRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    pointerId: number | null;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
    moved: boolean;
  }>({
    pointerId: null,
    startX: 0,
    startY: 0,
    scrollLeft: 0,
    scrollTop: 0,
    moved: false,
  });
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    if (traceView?.kind === 'tx') {
      setSelectedNode({ kind: 'tx' });
      return;
    }
    setSelectedNode(null);
  }, [traceView]);

  const sectionIds = {
    phases: `${idPrefix}-phases`,
    opcodes: `${idPrefix}-opcodes`,
  };

  const scrollToSection = (id: string) => {
    if (typeof document === 'undefined') return;
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleGraphPointerDown = (
    event: React.PointerEvent<HTMLDivElement>,
  ): boolean => {
    if (event.button !== 0) return false;
    const target = event.target as HTMLElement | null;
    if (target?.closest('button')) return false;
    const canvas = graphCanvasRef.current;
    if (!canvas) return false;
    dragStateRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      scrollLeft: canvas.scrollLeft,
      scrollTop: canvas.scrollTop,
      moved: false,
    };
    canvas.setPointerCapture(event.pointerId);
    setIsDragging(true);
    return true;
  };

  const handleGraphPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const canvas = graphCanvasRef.current;
    const state = dragStateRef.current;
    if (!canvas || state.pointerId !== event.pointerId) return;
    const dx = event.clientX - state.startX;
    const dy = event.clientY - state.startY;
    if (!state.moved && Math.abs(dx) + Math.abs(dy) < 4) {
      return;
    }
    state.moved = true;
    canvas.scrollLeft = state.scrollLeft - dx;
    canvas.scrollTop = state.scrollTop - dy;
  };

  const handleGraphPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const canvas = graphCanvasRef.current;
    const state = dragStateRef.current;
    if (!canvas || state.pointerId !== event.pointerId) return;
    try {
      canvas.releasePointerCapture(event.pointerId);
    } catch {
      // ignore
    }
    dragStateRef.current.pointerId = null;
    setIsDragging(false);
  };

  const summary = useMemo<SummaryItem[]>(() => {
    if (!traceView) return [];
    if (traceView.kind === 'tx') {
      const accountAddress = traceView.txView.accountAddress;
      const txLinks = accountAddress
        ? [
            {
              label: 'Account',
              href: buildToolUrl('account-explorer', {
                address: accountAddress,
                txHash: traceView.txView.hashHex,
                txLt: traceView.txView.lt,
              }),
            },
          ]
        : [];
      return [
        { label: 'Hash', value: traceView.txView.hashHex, copy: true, links: txLinks },
        { label: 'LT', value: traceView.txView.lt, links: txLinks },
        { label: 'Now', value: traceView.txView.now.toString() },
        { label: 'Total fees', value: traceView.txView.totalFees },
        { label: 'Description', value: traceView.txView.descriptionType },
      ];
    }
    const opcode = traceView.opcodes[0];
    const fromLinks = traceView.messageView.from
      ? [
          {
            label: 'Address',
            href: buildToolUrl('address', { address: traceView.messageView.from }),
          },
          {
            label: 'Account',
            href: buildToolUrl('account-explorer', { address: traceView.messageView.from }),
          },
        ]
      : [];
    const toLinks = traceView.messageView.to
      ? [
          {
            label: 'Address',
            href: buildToolUrl('address', { address: traceView.messageView.to }),
          },
          {
            label: 'Account',
            href: buildToolUrl('account-explorer', { address: traceView.messageView.to }),
          },
        ]
      : [];
    return [
      { label: 'Type', value: traceView.messageView.type },
      {
        label: 'From',
        value: traceView.messageView.from ?? '—',
        copy: true,
        links: fromLinks,
      },
      {
        label: 'To',
        value: traceView.messageView.to ?? '—',
        copy: true,
        links: toLinks,
      },
      { label: 'Value', value: traceView.messageView.value ?? '—' },
      {
        label: 'Opcode',
        value: opcode?.opcodeHex ?? '—',
        opcodeHex: opcode?.opcodeHex ?? null,
      },
      {
        label: 'Opcode name',
        value: opcode?.opcodeName ?? opcode?.opcodeHex ?? '—',
        badge: true,
      },
    ];
  }, [traceView]);

  const graphView = traceView?.kind === 'tx' ? traceView.txView : null;
  const graphRows = graphView ? Math.max(graphView.outMessages.length, 1) : 1;
  const graphCenterRow = Math.ceil(graphRows / 2);
  const selectedMessage =
    graphView && selectedNode?.kind === 'in'
      ? graphView.inMessage
      : graphView && selectedNode?.kind === 'out'
        ? graphView.outMessages.find(
            (message) => message.index === selectedNode?.index,
          )
        : null;

  const nodeDetails = useMemo<NodeDetails | null>(() => {
    if (!graphView || !selectedNode) return null;
    if (selectedNode.kind === 'tx') {
      const accountAddress = graphView.accountAddress;
      return {
        title: 'Transaction',
        rows: [
          { label: 'Hash', value: graphView.hashHex },
          { label: 'LT', value: graphView.lt },
          { label: 'Now', value: graphView.now.toString() },
          { label: 'Fees', value: graphView.totalFees },
          { label: 'Description', value: graphView.descriptionType },
          {
            label: 'Messages',
            value: `${graphView.inMessage ? 1 : 0} in / ${graphView.outMessages.length} out`,
          },
        ],
        actions: accountAddress
          ? [
              {
                label: 'Account',
                href: buildToolUrl('account-explorer', {
                  address: accountAddress,
                  txHash: graphView.hashHex,
                  txLt: graphView.lt,
                }),
              },
            ]
          : [],
        jump: [
          { label: 'Phases', onClick: () => scrollToSection(sectionIds.phases) },
          { label: 'Opcodes', onClick: () => scrollToSection(sectionIds.opcodes) },
        ],
      };
    }

    if (selectedMessage) {
      const addressLinks = (value?: string) =>
        value
          ? [
              { label: 'Address', href: buildToolUrl('address', { address: value }) },
              {
                label: 'Account',
                href: buildToolUrl('account-explorer', { address: value }),
              },
            ]
          : [];
      return {
        title:
          selectedNode.kind === 'in'
            ? 'Inbound message'
            : `Outbound #${selectedMessage.index}`,
        rows: [
          { label: 'Type', value: selectedMessage.type },
          {
            label: 'From',
            value: selectedMessage.from ?? '—',
            links: addressLinks(selectedMessage.from),
          },
          {
            label: 'To',
            value: selectedMessage.to ?? '—',
            links: addressLinks(selectedMessage.to),
          },
          { label: 'Value', value: selectedMessage.value ?? '—' },
          { label: 'Opcode', opcodeHex: selectedMessage.opcodeHex ?? null },
          {
            label: 'Body',
            value: `${selectedMessage.bodyBits} bits / ${selectedMessage.bodyRefs} refs`,
          },
        ],
        actions: [
          { label: 'Up to tx', onClick: () => setSelectedNode({ kind: 'tx' }) },
        ],
      };
    }
    return null;
  }, [graphView, selectedNode, selectedMessage, sectionIds.phases, sectionIds.opcodes]);

  return (
    <>
      <section className="panel" id={`${idPrefix}-summary`}>
        <div className="panel-header">
          <div>
            <div className="panel-title">Summary</div>
            <div className="panel-hint">Transaction overview</div>
          </div>
        </div>
        {summary.length ? (
          <div className="summary-grid">
            {summary.map((item) => (
              <div key={item.label} className="summary-item">
                <div className="summary-label">{item.label}</div>
                <div className="summary-value">
                  <div className="value-stack">
                    {item.opcodeHex ? (
                      <OpcodeChip opcodeHex={item.opcodeHex} />
                    ) : item.badge ? (
                      <OpcodeBadge name={item.value} />
                    ) : (
                      <TruncateValue
                        value={item.value}
                        label={item.label}
                        mono
                        withCopy={Boolean(item.copy)}
                      />
                    )}
                    {item.links ? <InlineLinks items={item.links} /> : null}
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="panel-hint">Trace a transaction to see the summary.</div>
        )}
      </section>

      <section className="panel" id={`${idPrefix}-graph`}>
        <div className="panel-header">
          <div>
            <div className="panel-title">Graph view</div>
            <div className="panel-hint">Messages and transaction flow</div>
          </div>
        </div>
        {graphView ? (
          <div className="trace-graph">
            <div
              className={`trace-graph-canvas${isDragging ? ' is-dragging' : ''}`}
              ref={graphCanvasRef}
              onPointerDown={(event) => {
                const started = handleGraphPointerDown(event);
                if (started) {
                  event.preventDefault();
                }
              }}
              onPointerMove={handleGraphPointerMove}
              onPointerUp={handleGraphPointerUp}
              onPointerCancel={handleGraphPointerUp}
            >
              <div
                className="trace-graph-grid"
                style={{ '--graph-rows': graphRows } as CSSProperties}
              >
                {graphView.inMessage ? (
                  <button
                    type="button"
                    className={`trace-graph-node trace-graph-node--message${
                      selectedNode?.kind === 'in' ? ' is-selected' : ''
                    }`}
                    style={{ gridRow: graphCenterRow, gridColumn: 1 }}
                    onClick={() => setSelectedNode({ kind: 'in' })}
                  >
                    <div className="trace-graph-title">IN message</div>
                    <div className="trace-graph-meta">
                      <span>{graphView.inMessage.type}</span>
                      {graphView.inMessage.value ? (
                        <span className="mono">{graphView.inMessage.value}</span>
                      ) : null}
                    </div>
                    <div className="trace-graph-opcode">
                      <OpcodeChip opcodeHex={graphView.inMessage.opcodeHex ?? null} />
                    </div>
                  </button>
                ) : (
                  <div
                    className="trace-graph-node trace-graph-node--empty"
                    style={{ gridRow: graphCenterRow, gridColumn: 1 }}
                  >
                    No inbound message
                  </div>
                )}

                <div
                  className="trace-graph-edge"
                  style={{ gridRow: graphCenterRow, gridColumn: 2 }}
                >
                  →
                </div>

                <button
                  type="button"
                  className={`trace-graph-node trace-graph-node--tx${
                    selectedNode?.kind === 'tx' ? ' is-selected' : ''
                  }`}
                  style={{ gridRow: graphCenterRow, gridColumn: 3 }}
                  onClick={() => setSelectedNode({ kind: 'tx' })}
                >
                  <div className="trace-graph-title">Transaction</div>
                  <div className="trace-graph-meta">
                    <span className="mono">LT {graphView.lt}</span>
                    <span className="mono">{graphView.totalFees} fees</span>
                  </div>
                  <div className="trace-graph-meta">
                    <span>{graphView.descriptionType}</span>
                  </div>
                </button>

                {graphView.outMessages.length ? (
                  graphView.outMessages.flatMap((message, idx) => [
                    <div
                      key={`edge-${message.index ?? idx}`}
                      className="trace-graph-edge"
                      style={{ gridRow: idx + 1, gridColumn: 4 }}
                    >
                      →
                    </div>,
                    <button
                      key={`node-${message.index ?? idx}`}
                      type="button"
                      className={`trace-graph-node trace-graph-node--message${
                        selectedNode?.kind === 'out' && selectedNode.index === message.index
                          ? ' is-selected'
                          : ''
                      }`}
                      style={{ gridRow: idx + 1, gridColumn: 5 }}
                      onClick={() => setSelectedNode({ kind: 'out', index: message.index })}
                    >
                      <div className="trace-graph-title">OUT #{message.index}</div>
                      <div className="trace-graph-meta">
                        <span>{message.type}</span>
                        {message.value ? (
                          <span className="mono">{message.value}</span>
                        ) : null}
                      </div>
                      <div className="trace-graph-opcode">
                        <OpcodeChip opcodeHex={message.opcodeHex ?? null} />
                      </div>
                    </button>,
                  ])
                ) : (
                  <>
                    <div
                      className="trace-graph-edge"
                      style={{ gridRow: graphCenterRow, gridColumn: 4 }}
                    >
                      →
                    </div>
                    <div
                      className="trace-graph-node trace-graph-node--empty"
                      style={{ gridRow: graphCenterRow, gridColumn: 5 }}
                    >
                      No outbound messages
                    </div>
                  </>
                )}
              </div>
            </div>

            {nodeDetails ? (
              <div className="trace-graph-details">
                <div className="trace-graph-details-header">
                  <div className="trace-graph-details-title">{nodeDetails.title}</div>
                  {nodeDetails.jump?.length ? (
                    <InlineLinks items={nodeDetails.jump} />
                  ) : null}
                </div>
                <div className="trace-graph-details-grid">
                  {nodeDetails.rows.map((row) => (
                    <div key={row.label} className="trace-graph-details-row">
                      <div className="trace-graph-details-label">{row.label}</div>
                      <div className="trace-graph-details-value">
                        {'opcodeHex' in row && row.opcodeHex ? (
                          <OpcodeChip opcodeHex={row.opcodeHex} />
                        ) : (
                          <TruncateValue value={row.value} label={row.label} mono />
                        )}
                        {'links' in row && row.links?.length ? (
                          <InlineLinks items={row.links} />
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
                {nodeDetails.actions?.length ? <InlineLinks items={nodeDetails.actions} /> : null}
              </div>
            ) : (
              <div className="panel-hint">Select a node to inspect it.</div>
            )}
          </div>
        ) : (
          <div className="panel-hint">Trace a transaction to render the graph.</div>
        )}
      </section>

      <section className="panel">
        <div className="panel-header">
          <div>
            <div className="panel-title">TVM</div>
            <div className="panel-hint">Compute phase snapshot</div>
          </div>
        </div>
        {traceView?.kind === 'tx' && traceView.tvm ? (
          <div className={`trace-phase trace-phase--${traceView.tvm.status}`}>
            <div className="trace-phase-header">
              <div className="trace-phase-title">{traceView.tvm.title}</div>
              <div className="trace-phase-status">{traceView.tvm.status}</div>
            </div>
            {traceView.tvm.details.length ? (
              <div className="trace-phase-details">
                {traceView.tvm.details.map((detail) => (
                  <div key={`tvm-${detail.label}`} className="trace-phase-detail">
                    <div className="trace-phase-label">{detail.label}</div>
                    <div className="trace-phase-value mono">{detail.value}</div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="panel-hint">No TVM details recorded.</div>
            )}
          </div>
        ) : (
          <div className="panel-hint">
            {traceView?.kind === 'message'
              ? 'TVM details are only available for transactions.'
              : 'Trace a transaction to see TVM details.'}
          </div>
        )}
      </section>

      <section className="panel" id={sectionIds.phases}>
        <div className="panel-header">
          <div>
            <div className="panel-title">Phases</div>
            <div className="panel-hint">Storage, credit, compute, action, bounce</div>
          </div>
        </div>
        {traceView ? (
          <div className="trace-phase-list">
            {traceView.phases.length ? (
              traceView.phases.map((phase) => (
                <div key={phase.id} className={`trace-phase trace-phase--${phase.status}`}>
                  <div className="trace-phase-header">
                    <div className="trace-phase-title">{phase.title}</div>
                    <div className="trace-phase-status">{phase.status}</div>
                  </div>
                  {phase.details.length ? (
                    <div className="trace-phase-details">
                      {phase.details.map((detail) => (
                        <div
                          key={`${phase.id}-${detail.label}`}
                          className="trace-phase-detail"
                        >
                          <div className="trace-phase-label">{detail.label}</div>
                          <div className="trace-phase-value mono">{detail.value}</div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="panel-hint">No details recorded.</div>
                  )}
                </div>
              ))
            ) : (
              <div className="panel-hint">
                {traceView.kind === 'message'
                  ? 'Messages do not have transaction phases.'
                  : 'No phases recorded.'}
              </div>
            )}
          </div>
        ) : (
          <div className="panel-hint">Trace a transaction to see phases.</div>
        )}
      </section>

      <section className="panel" id={sectionIds.opcodes}>
        <div className="panel-header">
          <div>
            <div className="panel-title">Message opcodes</div>
            <div className="panel-hint">Parsed from message bodies (if available)</div>
          </div>
        </div>
        {traceView ? (
          <div className="trace-opcode-list">
            {traceView.opcodes.length ? (
              traceView.opcodes.map((opcode) => (
                <div
                  key={`${opcode.direction}-${opcode.index ?? 'in'}`}
                  className="trace-opcode-card"
                >
                  <div className="trace-opcode-header">
                    <span className="trace-opcode-kind">
                      {opcode.direction === 'in' ? 'IN' : `OUT #${opcode.index}`}
                    </span>
                    <span className="trace-opcode-hex">
                      <OpcodeChip opcodeHex={opcode.opcodeHex ?? null} />
                    </span>
                    <span className="trace-opcode-name">
                      <OpcodeBadge
                        name={opcode.opcodeName ?? opcode.opcodeHex ?? '—'}
                        title={opcode.opcodeHex ?? undefined}
                      />
                    </span>
                  </div>
                  <div className="trace-opcode-meta">
                    <span>{opcode.messageType}</span>
                    {opcode.value ? <span>Value: {opcode.value}</span> : null}
                  </div>
                  {opcode.fields.length ? (
                    <div className="trace-opcode-details">
                      {opcode.fields.map((field) => (
                        <div
                          key={`${opcode.opcodeHex}-${field.label}`}
                          className="trace-opcode-detail"
                        >
                          <div className="trace-opcode-label">{field.label}</div>
                          <div className="trace-opcode-value mono">{field.value}</div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="panel-hint">No opcode fields decoded.</div>
                  )}
                </div>
              ))
            ) : (
              <div className="panel-hint">No messages found in transaction.</div>
            )}
          </div>
        ) : (
          <div className="panel-hint">Trace a transaction to see opcodes.</div>
        )}
      </section>
    </>
  );
}
