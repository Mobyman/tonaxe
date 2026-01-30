import { Button, ClipboardIcon } from '@gravity-ui/uikit';

type CopyButtonProps = {
  copied: boolean;
  disabled?: boolean;
  onClick: () => void;
  label: string;
};

export function CopyButton({ copied, disabled, onClick, label }: CopyButtonProps) {
  return (
    <Button
      view="flat"
      size="s"
      className={`icon-button copy-button${copied ? ' is-copied' : ''}`}
      onClick={onClick}
      disabled={disabled}
      aria-label={`Copy ${label}`}
      title={copied ? 'Copied' : `Copy ${label}`}
    >
      <ClipboardIcon className="copy-icon" status={copied ? 'success' : 'pending'} />
    </Button>
  );
}
