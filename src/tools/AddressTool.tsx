import { useEffect, useMemo, useState } from 'react';

import { Alert, Button, Icon, TextArea } from '@gravity-ui/uikit';
import { Play } from '@gravity-ui/icons';
import { Address } from '@ton/core';

import { CopyButton } from '../components/CopyButton';
import { ToolLayout } from '../components/ToolLayout';
import { sampleAddress } from '../lib/samples';
import { readToolParam } from '../lib/urlState';

type AddressOutput = {
  raw: string;
  bounceable: string;
  unbounceable: string;
};

type CopyField = 'input' | 'raw' | 'bounceable' | 'unbounceable';

function normalizeInput(input: string): string {
  const trimmed = input.trim();

  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return `0:${trimmed}`;
  }

  return trimmed;
}

function convertSingleAddress(input: string): AddressOutput {
  const normalized = normalizeInput(input);

  if (!normalized) {
    throw new Error('Enter an address to convert.');
  }

  const address = Address.parse(normalized);

  return {
    raw: address.toRawString(),
    bounceable: address.toString({ bounceable: true, urlSafe: true }),
    unbounceable: address.toString({ bounceable: false, urlSafe: true }),
  };
}

function convertAddressLines(input: string): AddressOutput {
  const lines = input.split(/\r?\n/);
  const raw: string[] = [];
  const bounceable: string[] = [];
  const unbounceable: string[] = [];

  lines.forEach((line, index) => {
    const trimmed = line.trim();
    if (!trimmed) {
      raw.push('');
      bounceable.push('');
      unbounceable.push('');
      return;
    }

    try {
      const converted = convertSingleAddress(trimmed);
      raw.push(converted.raw);
      bounceable.push(converted.bounceable);
      unbounceable.push(converted.unbounceable);
    } catch {
      throw new Error(`Invalid address on line ${index + 1}.`);
    }
  });

  return {
    raw: raw.join('\n'),
    bounceable: bounceable.join('\n'),
    unbounceable: unbounceable.join('\n'),
  };
}

export function AddressTool() {
  const [inputText, setInputText] = useState(sampleAddress.bounceable);
  const [output, setOutput] = useState<AddressOutput>(() =>
    convertAddressLines(sampleAddress.bounceable),
  );
  const [error, setError] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<CopyField | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const addressParam = readToolParam('address', 'address');
    if (addressParam) {
      setInputText(addressParam);
      try {
        setOutput(convertAddressLines(addressParam));
        setError(null);
      } catch {
        setError('Invalid address.');
      }
    }
  }, []);

  const hasOutput = useMemo(() => Boolean(output.raw.trim()), [output]);

  const handleConvert = () => {
    try {
      const next = convertAddressLines(inputText);
      setOutput(next);
      setError(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Invalid address.';
      setError(message);
    }
  };

  const handleCopy = async (field: CopyField) => {
    const textMap: Record<CopyField, string> = {
      input: inputText,
      raw: output?.raw ?? '',
      bounceable: output?.bounceable ?? '',
      unbounceable: output?.unbounceable ?? '',
    };
    const text = textMap[field];
    if (!text) return;

    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      setTimeout(() => setCopiedField(null), 1500);
    } catch {
      setCopiedField(null);
    }
  };

  const loadSample = () => {
    setInputText(sampleAddress.bounceable);
    setOutput(convertAddressLines(sampleAddress.bounceable));
    setError(null);
  };

  return (
    <ToolLayout
      title="Address converter"
      description="Convert between raw hex and friendly formats (multi-line supported)."
      actions={
        <>
          <Button view="outlined" size="m" onClick={loadSample}>
            Load sample
          </Button>
          <Button view="action" size="m" onClick={handleConvert}>
            <Icon data={Play} size={16} />
            Convert
          </Button>
        </>
      }
    >
      <div className="panel-grid wide-output">
        <section className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">Input</div>
              <div className="panel-hint">One address per line</div>
            </div>
          </div>
          <div className="field-row">
            <TextArea
              value={inputText}
              minRows={10}
              className="code-area"
              controlProps={{ spellCheck: false }}
              onUpdate={setInputText}
            />
            <CopyButton
              copied={copiedField === 'input'}
              onClick={() => handleCopy('input')}
              disabled={!inputText}
              label="input"
            />
          </div>
        </section>

        <section className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">Output</div>
              <div className="panel-hint">Same order as input</div>
            </div>
          </div>
          <div className="output-stack">
            <div className="output-item">
              <div className="panel-header compact">
                <div>
                  <div className="panel-title">Raw</div>
                  <div className="panel-hint">wc:hex format</div>
                </div>
              </div>
              <div className="field-row">
                <TextArea
                  value={output?.raw ?? ''}
                  minRows={3}
                  className="code-area"
                  controlProps={{ spellCheck: false }}
                  readOnly
                />
                <CopyButton
                  copied={copiedField === 'raw'}
                  onClick={() => handleCopy('raw')}
                  disabled={!hasOutput}
                  label="raw"
                />
              </div>
            </div>

            <div className="output-item">
              <div className="panel-header compact">
                <div>
                  <div className="panel-title">Bounceable</div>
                  <div className="panel-hint">Friendly (bounceable)</div>
                </div>
              </div>
              <div className="field-row">
                <TextArea
                  value={output?.bounceable ?? ''}
                  minRows={3}
                  className="code-area"
                  controlProps={{ spellCheck: false }}
                  readOnly
                />
                <CopyButton
                  copied={copiedField === 'bounceable'}
                  onClick={() => handleCopy('bounceable')}
                  disabled={!hasOutput}
                  label="bounceable"
                />
              </div>
            </div>

            <div className="output-item">
              <div className="panel-header compact">
                <div>
                  <div className="panel-title">Unbounceable</div>
                  <div className="panel-hint">Friendly (unbounceable)</div>
                </div>
              </div>
              <div className="field-row">
                <TextArea
                  value={output?.unbounceable ?? ''}
                  minRows={3}
                  className="code-area"
                  controlProps={{ spellCheck: false }}
                  readOnly
                />
                <CopyButton
                  copied={copiedField === 'unbounceable'}
                  onClick={() => handleCopy('unbounceable')}
                  disabled={!hasOutput}
                  label="unbounceable"
                />
              </div>
            </div>
          </div>
        </section>
      </div>

      {error ? (
        <Alert
          theme="danger"
          view="outlined"
          corners="square"
          title="Conversion error"
          message={error}
        />
      ) : null}
      <footer className="tool-footer">
        Accepts raw <code>wc:hex</code>, a 64-char hex hash, or friendly addresses.
      </footer>
    </ToolLayout>
  );
}
