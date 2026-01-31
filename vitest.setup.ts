import '@testing-library/jest-dom/vitest';
import { webcrypto } from 'node:crypto';
import React from 'react';
import { vi } from 'vitest';

if (typeof globalThis.crypto === 'undefined') {
  // @ts-expect-error - assign webcrypto for tests.
  globalThis.crypto = webcrypto;
}

const SimpleInput = ({
  value,
  onUpdate,
  size,
  ...rest
}: {
  value?: string;
  onUpdate?: (value: string) => void;
  size?: string;
} & React.InputHTMLAttributes<HTMLInputElement>) =>
  React.createElement('input', {
    ...rest,
    value: value ?? '',
    onChange: (event: React.ChangeEvent<HTMLInputElement>) =>
      onUpdate?.(event.currentTarget.value),
  });

const SimpleTextArea = ({
  value,
  onUpdate,
  minRows,
  controlProps,
  ...rest
}: {
  value?: string;
  onUpdate?: (value: string) => void;
  minRows?: number;
  controlProps?: Record<string, unknown>;
} & React.TextareaHTMLAttributes<HTMLTextAreaElement>) =>
  React.createElement('textarea', {
    ...rest,
    value: value ?? '',
    onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) =>
      onUpdate?.(event.currentTarget.value),
  });

const Select = ({
  options = [],
  value = [],
  onUpdate,
  ...rest
}: {
  options?: Array<{ value: string; content: string }>;
  value?: string[];
  onUpdate?: (value: string[]) => void;
} & React.SelectHTMLAttributes<HTMLSelectElement>) =>
  React.createElement(
    'select',
    {
      ...rest,
      value: value[0] ?? '',
      onChange: (event: React.ChangeEvent<HTMLSelectElement>) =>
        onUpdate?.([event.currentTarget.value]),
    },
    options.map((option) =>
      React.createElement('option', { key: option.value, value: option.value }, option.content),
    ),
  );

const SegmentedRadioGroup = ({
  value,
  onUpdate,
  children,
}: {
  value?: string;
  onUpdate?: (value: string) => void;
  children?: React.ReactNode;
}) =>
  React.createElement(
    'div',
    null,
    React.Children.map(children, (child) =>
      React.isValidElement(child)
        ? React.cloneElement(child, { current: value, onUpdate } as Record<string, unknown>)
        : child,
    ),
  );

SegmentedRadioGroup.Option = ({
  value,
  current,
  onUpdate,
  children,
}: {
  value: string;
  current?: string;
  onUpdate?: (value: string) => void;
  children?: React.ReactNode;
}) =>
  React.createElement(
    'button',
    {
      type: 'button',
      'aria-pressed': current === value,
      onClick: () => onUpdate?.(value),
    },
    children,
  );

const Checkbox = ({
  checked,
  onUpdate,
  ...rest
}: {
  checked?: boolean;
  onUpdate?: (checked: boolean) => void;
} & React.InputHTMLAttributes<HTMLInputElement>) =>
  React.createElement('input', {
    ...rest,
    type: 'checkbox',
    checked: Boolean(checked),
    onChange: (event: React.ChangeEvent<HTMLInputElement>) =>
      onUpdate?.(event.currentTarget.checked),
  });

const Button = ({
  children,
  loading,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { loading?: boolean }) =>
  React.createElement('button', { type: 'button', ...rest }, children);

const Alert = ({ title, message }: { title?: string; message?: string }) =>
  React.createElement(
    'div',
    null,
    title ? React.createElement('strong', null, title) : null,
    message ?? null,
  );

const Icon = () => React.createElement('span', null);

const Fallback = ({ children, ...rest }: React.HTMLAttributes<HTMLDivElement>) =>
  React.createElement('div', { ...rest }, children);

const ThemeProvider = ({ children }: { children?: React.ReactNode }) =>
  React.createElement(React.Fragment, null, children);

const uikit = new Proxy(
  {
    Button,
    Icon: ({ children }: { children?: React.ReactNode }) => React.createElement('span', null, children),
    TextInput: SimpleInput,
    TextArea: SimpleTextArea,
    Select,
    SegmentedRadioGroup,
    Checkbox,
    Alert,
    ThemeProvider,
    ClipboardIcon: Icon,
    GlobeIcon: Icon,
    FolderTreeIcon: Icon,
    CubeIcon: Icon,
    BracesIcon: Icon,
    BoltIcon: Icon,
    CodeIcon: Icon,
    SignalIcon: Icon,
    ShapesIcon: Icon,
    LinkIcon: Icon,
    FilesIcon: Icon,
    DatabaseMagnifierIcon: Icon,
    LockIcon: Icon,
    CheckIcon: Icon,
    XmarkIcon: Icon,
  },
  {
    get(target, prop: string) {
      if (prop === 'then') return undefined;
      return prop in target ? (target as Record<string, unknown>)[prop] : Fallback;
    },
  },
);

vi.mock('@gravity-ui/uikit', () => uikit);

vi.mock('./src/lib/tlbSamples', () => ({
  blockTlbSchema: 'transaction$0111 account_addr:bits256 lt:uint64 = Transaction;',
  blockTlbRoot: 'Block',
}));

vi.mock('@gravity-ui/icons', () => ({
  ChevronsLeft: {},
  ChevronsRight: {},
  Code: {},
  Magnifier: {},
  PersonMagnifier: {},
  Timeline: {},
  Play: {},
  AbbrApi: {},
  Archive: {},
  CircleLink: {},
  Cube: {},
  FolderTree: {},
  Gear: {},
  Globe: {},
  Layers: {},
  LayoutCells: {},
  Server: {},
  Terminal: {},
}));
