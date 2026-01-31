import { useMemo, useState } from 'react';

import { Alert, Button, Icon, TextArea } from '@gravity-ui/uikit';
import { Play } from '@gravity-ui/icons';

import { CopyButton } from '../components/CopyButton';
import { ToolLayout } from '../components/ToolLayout';
import {
  convertLiteServerToLiteClient,
  type LiteServerConfig,
} from '../lib/liteConfig';
import {
  sampleLiteClientText,
  sampleLiteServerText,
} from '../lib/samples';

export function LiteConfigTool() {
  const [inputText, setInputText] = useState(sampleLiteServerText);
  const [outputText, setOutputText] = useState(sampleLiteClientText);
  const [error, setError] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<'input' | 'output' | null>(null);

  const isEmpty = useMemo(() => inputText.trim().length === 0, [inputText]);

  const handleConvert = () => {
    if (isEmpty) {
      setOutputText('');
      setError('Paste a liteserver config to convert.');
      return;
    }

    try {
      const parsed = JSON.parse(inputText) as LiteServerConfig;
      const output = convertLiteServerToLiteClient(parsed);
      setOutputText(JSON.stringify(output, null, 2));
      setError(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Invalid JSON.';
      setError(message);
      setOutputText('');
    }
  };

  const handleCopy = async (field: 'input' | 'output') => {
    const text = field === 'input' ? inputText : outputText;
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
    setInputText(sampleLiteServerText);
    setOutputText(sampleLiteClientText);
    setError(null);
  };

  return (
    <ToolLayout
      title="Lite config converter"
      description="Convert liteserver JSON into a liteclient config."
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
              <div className="panel-hint">liteserver JSON</div>
            </div>
          </div>
          <div className="field-row">
            <TextArea
              value={inputText}
              minRows={12}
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
              <div className="panel-hint">liteclient JSON</div>
            </div>
          </div>
          <div className="field-row">
            <TextArea
              value={outputText}
              minRows={12}
              className="code-area"
              controlProps={{ spellCheck: false }}
              readOnly
            />
            <CopyButton
              copied={copiedField === 'output'}
              onClick={() => handleCopy('output')}
              disabled={!outputText}
              label="output"
            />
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
        Requires <code>lite_server.address</code> and
        <code>lite_server.server_key.pvt_key</code>.
      </footer>
    </ToolLayout>
  );
}
