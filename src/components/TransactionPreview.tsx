import type { TxMessageView, TxView } from '../lib/tx';

import { InlineLinks } from './InlineLinks';
import { OpcodeBadge } from './OpcodeBadge';
import { OpcodeChip } from './OpcodeChip';
import { TruncateValue } from './TruncateValue';
import { buildAccountExplorerLink, buildAddressLinks } from './inlineActions';

type TransactionPreviewProps = {
  txView: TxView;
};

export function TransactionPreview({ txView }: TransactionPreviewProps) {
  const buildTxLinks = () => {
    if (!txView.accountAddress) return [];
    return [
      buildAccountExplorerLink(txView.accountAddress, {
        txHash: txView.hashHex,
        txLt: txView.lt,
      }),
    ];
  };

  return (
    <>
      <section className="panel">
        <div className="panel-header">
          <div>
            <div className="panel-title">Transaction graph</div>
            <div className="panel-hint">Messages, opcodes, and flow</div>
          </div>
        </div>
        <div className="tx-graph-wrap">
          <div className="tx-graph">
            <div className="tx-node">
              <div className="tx-node-title">Inbound</div>
              {txView.inMessage ? (
                <div className="tx-node-body">
                  <div className="tx-row">
                    <span>Type</span>
                    <span>{txView.inMessage.type}</span>
                  </div>
                  {txView.inMessage.from ? (
                    <div className="tx-row">
                      <span>From</span>
                      <div className="tx-row-value">
                        <TruncateValue
                          value={txView.inMessage.from}
                          label="from address"
                          mono
                          withCopy
                        />
                        <InlineLinks items={buildAddressLinks(txView.inMessage.from)} />
                      </div>
                    </div>
                  ) : null}
                  {txView.inMessage.to ? (
                    <div className="tx-row">
                      <span>To</span>
                      <div className="tx-row-value">
                        <TruncateValue
                          value={txView.inMessage.to}
                          label="to address"
                          mono
                          withCopy
                        />
                        <InlineLinks items={buildAddressLinks(txView.inMessage.to)} />
                      </div>
                    </div>
                  ) : null}
                  {txView.inMessage.value ? (
                    <div className="tx-row">
                      <span>Value</span>
                      <span className="mono">{txView.inMessage.value}</span>
                    </div>
                  ) : null}
                  {txView.inMessage.opcodeHex ? (
                    <div className="tx-row">
                      <span>Opcode</span>
                      <div className="tx-row-value">
                        <OpcodeChip opcodeHex={txView.inMessage.opcodeHex} />
                      </div>
                    </div>
                  ) : null}
                  <div className="tx-row">
                    <span>Body</span>
                    <span className="mono">
                      {txView.inMessage.bodyBits} bits / {txView.inMessage.bodyRefs} refs
                    </span>
                  </div>
                </div>
              ) : (
                <div className="tx-node-empty">No inbound message</div>
              )}
            </div>

            <div className="tx-connector">→</div>

            <div className="tx-node tx-node--main">
              <div className="tx-node-title">Transaction</div>
              <div className="tx-node-body">
                <div className="tx-row">
                  <span>Hash</span>
                  <div className="tx-row-value">
                    <TruncateValue value={txView.hashHex} label="transaction hash" mono withCopy />
                    <InlineLinks items={buildTxLinks()} />
                  </div>
                </div>
                <div className="tx-row">
                  <span>LT</span>
                  <div className="tx-row-value">
                    <span className="mono">{txView.lt}</span>
                    <InlineLinks items={buildTxLinks()} />
                  </div>
                </div>
                <div className="tx-row">
                  <span>Now</span>
                  <span className="mono">{txView.now}</span>
                </div>
                <div className="tx-row">
                  <span>Fees</span>
                  <span className="mono">{txView.totalFees}</span>
                </div>
                <div className="tx-row">
                  <span>Type</span>
                  <span className="mono">{txView.descriptionType}</span>
                </div>
              </div>
            </div>

            <div className="tx-connector">→</div>

            <div className="tx-node">
              <div className="tx-node-title">Outbound</div>
              {txView.outMessages.length ? (
                <div className="tx-node-list">
                  {txView.outMessages.map((message) => (
                    <div key={message.index} className="tx-node-sub">
                      <div className="tx-row">
                        <span>Index</span>
                        <span className="mono">#{message.index}</span>
                      </div>
                      <div className="tx-row">
                        <span>Type</span>
                        <span>{message.type}</span>
                      </div>
                      {message.from ? (
                        <div className="tx-row">
                          <span>From</span>
                          <div className="tx-row-value">
                            <TruncateValue
                              value={message.from}
                              label="from address"
                              mono
                              withCopy
                            />
                            <InlineLinks items={buildAddressLinks(message.from)} />
                          </div>
                        </div>
                      ) : null}
                      {message.to ? (
                        <div className="tx-row">
                          <span>To</span>
                          <div className="tx-row-value">
                            <TruncateValue value={message.to} label="to address" mono withCopy />
                            <InlineLinks items={buildAddressLinks(message.to)} />
                          </div>
                        </div>
                      ) : null}
                      {message.value ? (
                        <div className="tx-row">
                          <span>Value</span>
                          <span className="mono">{message.value}</span>
                        </div>
                      ) : null}
                      {message.opcodeHex ? (
                        <div className="tx-row">
                          <span>Opcode</span>
                          <div className="tx-row-value">
                            <OpcodeChip opcodeHex={message.opcodeHex} />
                          </div>
                        </div>
                      ) : null}
                      <div className="tx-row">
                        <span>Body</span>
                        <span className="mono">
                          {message.bodyBits} bits / {message.bodyRefs} refs
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="tx-node-empty">No outbound messages</div>
              )}
            </div>
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-header">
          <div>
            <div className="panel-title">Opcodes</div>
            <div className="panel-hint">First 32 bits of message body (if present)</div>
          </div>
        </div>
        <div className="tx-opcodes">
          {[txView.inMessage, ...txView.outMessages].filter(Boolean).length ? (
            <div className="tx-opcodes-list">
              {[txView.inMessage, ...txView.outMessages]
                .filter(Boolean)
                .map((message) => {
                  const item = message as TxMessageView;
                  return (
                    <div
                      key={`${item.direction}-${item.index ?? 'in'}`}
                      className="tx-opcode-row"
                    >
                      <span className="tx-opcode-kind">
                        {item.direction === 'in' ? 'IN' : `OUT #${item.index}`}
                      </span>
                      <span className="tx-opcode-value">
                        <OpcodeChip opcodeHex={item.opcodeHex ?? null} />
                      </span>
                      <span className="tx-opcode-meta">
                        <span>{item.type}</span>
                      </span>
                    </div>
                  );
                })}
            </div>
          ) : (
            <div className="panel-hint">No messages found in transaction.</div>
          )}
        </div>
      </section>
    </>
  );
}
