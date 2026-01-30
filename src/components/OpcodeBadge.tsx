import type { CSSProperties } from 'react';

type OpcodeBadgeProps = {
  name: string;
  className?: string;
  title?: string;
};

function hashToHue(value: string) {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash * 31 + value.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % 360;
}

export function OpcodeBadge({ name, className, title }: OpcodeBadgeProps) {
  const hue = hashToHue(name);
  return (
    <span
      className={`opcode-badge${className ? ` ${className}` : ''}`}
      style={{ '--badge-h': hue } as CSSProperties}
      title={title ?? name}
    >
      {name}
    </span>
  );
}
