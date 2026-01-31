import { type HumanRow } from '../lib/humanize';
import { TruncateValue } from './TruncateValue';

type HumanRowsProps = {
  rows: HumanRow[];
  emptyHint?: string;
  compact?: boolean;
  withCopy?: boolean;
};

export function HumanRows({
  rows,
  emptyHint = 'No human-readable fields detected.',
  compact = false,
  withCopy = false,
}: HumanRowsProps) {
  if (!rows.length) {
    return <div className="panel-hint">{emptyHint}</div>;
  }

  return (
    <div className={`human-grid${compact ? ' is-compact' : ''}`}>
      {rows.map((row) => (
        <div key={row.path} className="human-row">
          <div className="human-key mono">{row.path}</div>
          <div className="human-value">
            <TruncateValue value={row.value} label={row.path} mono withCopy={withCopy} />
          </div>
          <div className="human-hint">{row.hint ?? '—'}</div>
        </div>
      ))}
    </div>
  );
}
