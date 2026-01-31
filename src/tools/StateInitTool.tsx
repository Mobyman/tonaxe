import { useMemo, useState } from 'react';

import { Alert, Button, Checkbox, Icon, Select, TextArea, TextInput } from '@gravity-ui/uikit';
import { Play } from '@gravity-ui/icons';
import {
  beginCell,
  contractAddress,
  Dictionary,
  loadSimpleLibrary,
  storeSimpleLibrary,
  storeStateInit,
  type DictionaryValue,
  type SimpleLibrary,
} from '@ton/core';
import { Buffer } from 'buffer';

import { CopyButton } from '../components/CopyButton';
import { ToolLayout } from '../components/ToolLayout';
import { parseBoc, type BocFormatPreference } from '../lib/boc';
import { sampleStateInitCodeBoc, sampleStateInitDataBoc } from '../lib/samples';

type CopyField =
  | 'code'
  | 'data'
  | 'base64'
  | 'hex'
  | 'raw'
  | 'bounceable'
  | 'unbounceable'
  | 'hashHex'
  | 'hashBase64';

const FORMAT_OPTIONS = [
  { value: 'auto', content: 'Auto' },
  { value: 'base64', content: 'Base64' },
  { value: 'hex', content: 'Hex' },
];

export function StateInitTool() {
  const [workchain, setWorkchain] = useState('0');
  const [codeText, setCodeText] = useState(sampleStateInitCodeBoc);
  const [dataText, setDataText] = useState(sampleStateInitDataBoc);
  const [splitDepthText, setSplitDepthText] = useState('');
  const [enableTickTock, setEnableTickTock] = useState(false);
  const [tickEnabled, setTickEnabled] = useState(false);
  const [tockEnabled, setTockEnabled] = useState(false);
  const [librariesText, setLibrariesText] = useState('');
  const [codeFormat, setCodeFormat] = useState<BocFormatPreference>('auto');
  const [dataFormat, setDataFormat] = useState<BocFormatPreference>('auto');
  const [stateBocBase64, setStateBocBase64] = useState('');
  const [stateBocHex, setStateBocHex] = useState('');
  const [addressRaw, setAddressRaw] = useState('');
  const [addressBounceable, setAddressBounceable] = useState('');
  const [addressUnbounceable, setAddressUnbounceable] = useState('');
  const [hashHex, setHashHex] = useState('');
  const [hashBase64, setHashBase64] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<CopyField | null>(null);

  const hasOutput = useMemo(() => Boolean(stateBocBase64.trim()), [stateBocBase64]);

  const handleCopy = async (field: CopyField) => {
    const textMap: Record<CopyField, string> = {
      code: codeText,
      data: dataText,
      base64: stateBocBase64,
      hex: stateBocHex,
      raw: addressRaw,
      bounceable: addressBounceable,
      unbounceable: addressUnbounceable,
      hashHex,
      hashBase64,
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

  const handleBuild = () => {
    try {
      const workchainId = Number(workchain.trim());
      if (!Number.isInteger(workchainId)) {
        throw new Error('Workchain must be an integer.');
      }

      let splitDepth: number | undefined;
      if (splitDepthText.trim()) {
        const parsed = Number(splitDepthText.trim());
        if (!Number.isInteger(parsed) || parsed < 0 || parsed > 31) {
          throw new Error('splitDepth must be an integer between 0 and 31.');
        }
        splitDepth = parsed;
      }

      const code =
        codeText.trim().length > 0 ? parseBoc(codeText, codeFormat).cells[0] : undefined;
      const data =
        dataText.trim().length > 0 ? parseBoc(dataText, dataFormat).cells[0] : undefined;

      if (!code && !data) {
        throw new Error('Provide at least code or data BOC.');
      }

      let libraries;
      if (librariesText.trim()) {
        let parsedLibraries: unknown;
        try {
          parsedLibraries = JSON.parse(librariesText);
        } catch {
          throw new Error('Libraries must be valid JSON.');
        }
        if (!Array.isArray(parsedLibraries)) {
          throw new Error('Libraries JSON must be an array.');
        }
        const simpleLibraryValue: DictionaryValue<SimpleLibrary> = {
          serialize(src, builder) {
            storeSimpleLibrary(src)(builder);
          },
          parse(slice) {
            return loadSimpleLibrary(slice);
          },
        };
        const dict = Dictionary.empty(Dictionary.Keys.BigUint(256), simpleLibraryValue);
        for (const [index, entry] of parsedLibraries.entries()) {
          if (!entry || typeof entry !== 'object') {
            throw new Error(`Library entry ${index + 1} must be an object.`);
          }
          const hashValue = (entry as { hash?: string }).hash;
          const isPublic = Boolean((entry as { public?: boolean }).public);
          const boc = (entry as { boc?: string }).boc;
          const format = (entry as { format?: BocFormatPreference }).format ?? 'auto';
          if (!hashValue || typeof hashValue !== 'string') {
            throw new Error(`Library entry ${index + 1} requires a hash.`);
          }
          if (!boc || typeof boc !== 'string') {
            throw new Error(`Library entry ${index + 1} requires a boc.`);
          }
          const hashTrimmed = hashValue.trim();
          let hashBigInt: bigint;
          if (/^0x[0-9a-fA-F]+$/.test(hashTrimmed) || /^[0-9a-fA-F]+$/.test(hashTrimmed)) {
            const hex = hashTrimmed.startsWith('0x') || hashTrimmed.startsWith('0X')
              ? hashTrimmed.slice(2)
              : hashTrimmed;
            hashBigInt = BigInt(`0x${hex}`);
          } else {
            const buffer = Buffer.from(hashTrimmed, 'base64');
            if (buffer.length !== 32) {
              throw new Error(`Library entry ${index + 1} hash must be 32 bytes.`);
            }
            hashBigInt = BigInt(`0x${buffer.toString('hex')}`);
          }
          const libraryRoot = parseBoc(boc, format).cells[0];
          dict.set(hashBigInt, {
            public: isPublic,
            root: libraryRoot,
          });
        }
        if (dict.size > 0) {
          libraries = dict;
        }
      }

      const special = enableTickTock ? { tick: tickEnabled, tock: tockEnabled } : undefined;

      const stateInit = { splitDepth, special, code, data, libraries };
      const stateInitCell = beginCell().store(storeStateInit(stateInit)).endCell();
      const boc = stateInitCell.toBoc();
      const address = contractAddress(workchainId, stateInit);

      setStateBocBase64(boc.toString('base64'));
      setStateBocHex(boc.toString('hex'));
      setHashHex(stateInitCell.hash().toString('hex'));
      setHashBase64(stateInitCell.hash().toString('base64'));
      setAddressRaw(address.toRawString());
      setAddressBounceable(address.toString({ bounceable: true, urlSafe: true }));
      setAddressUnbounceable(address.toString({ bounceable: false, urlSafe: true }));
      setError(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Build failed.';
      setError(message);
      setStateBocBase64('');
      setStateBocHex('');
      setHashHex('');
      setHashBase64('');
      setAddressRaw('');
      setAddressBounceable('');
      setAddressUnbounceable('');
    }
  };

  const loadSample = () => {
    setWorkchain('0');
    setCodeText(sampleStateInitCodeBoc);
    setDataText(sampleStateInitDataBoc);
    setSplitDepthText('');
    setEnableTickTock(false);
    setTickEnabled(false);
    setTockEnabled(false);
    setLibrariesText('');
    setCodeFormat('auto');
    setDataFormat('auto');
    setError(null);
  };

  const settings = (
    <>
      <div className="control-row triple">
        <div className="control-group">
          <div className="control-label">Workchain</div>
          <TextInput value={workchain} size="m" onUpdate={setWorkchain} />
        </div>
        <div className="control-group">
          <div className="control-label">Split depth</div>
          <TextInput
            value={splitDepthText}
            size="m"
            placeholder="Optional"
            onUpdate={setSplitDepthText}
          />
        </div>
        <div className="control-group">
          <div className="control-label">Code BOC format</div>
          <Select
            options={FORMAT_OPTIONS}
            value={[codeFormat]}
            onUpdate={(value) => setCodeFormat(value[0] as BocFormatPreference)}
            width="max"
          />
        </div>
        <div className="control-group">
          <div className="control-label">Data BOC format</div>
          <Select
            options={FORMAT_OPTIONS}
            value={[dataFormat]}
            onUpdate={(value) => setDataFormat(value[0] as BocFormatPreference)}
            width="max"
          />
        </div>
      </div>

      <div className="control-row triple">
        <div className="control-group">
          <Checkbox
            checked={enableTickTock}
            onUpdate={setEnableTickTock}
            content="Enable TickTock"
            size="m"
          />
          <div className="control-hint">Adds TickTock flags to StateInit</div>
        </div>
        <div className="control-group">
          <Checkbox
            checked={tickEnabled}
            onUpdate={setTickEnabled}
            content="Tick"
            size="m"
            disabled={!enableTickTock}
          />
        </div>
        <div className="control-group">
          <Checkbox
            checked={tockEnabled}
            onUpdate={setTockEnabled}
            content="Tock"
            size="m"
            disabled={!enableTickTock}
          />
        </div>
      </div>
    </>
  );

  return (
    <ToolLayout
      title="StateInit + address"
      description="Build StateInit from code/data BOCs and calculate the contract address."
      actions={
        <>
          <Button view="outlined" size="m" onClick={loadSample}>
            Load sample
          </Button>
          <Button view="action" size="m" onClick={handleBuild}>
            <Icon data={Play} size={16} />
            Build
          </Button>
        </>
      }
      settings={settings}
      settingsTitle="StateInit settings"
    >
      <div className="panel-grid wide-output boc-grid">
        <section className="panel boc-output">
          <div className="panel-header">
            <div>
              <div className="panel-title">Input</div>
              <div className="panel-hint">Code and data cells</div>
            </div>
          </div>

          <div className="output-stack">
            <div className="output-item">
              <div className="panel-header compact">
                <div>
                  <div className="panel-title">Code BOC</div>
                </div>
              </div>
              <div className="field-row">
                <TextArea
                  value={codeText}
                  minRows={6}
                  className="code-area"
                  controlProps={{ spellCheck: false }}
                  onUpdate={setCodeText}
                />
                <CopyButton
                  copied={copiedField === 'code'}
                  onClick={() => handleCopy('code')}
                  disabled={!codeText}
                  label="code"
                />
              </div>
            </div>

            <div className="output-item">
              <div className="panel-header compact">
                <div>
                  <div className="panel-title">Data BOC</div>
                  <div className="panel-hint">Optional for simple contracts</div>
                </div>
              </div>
              <div className="field-row">
                <TextArea
                  value={dataText}
                  minRows={6}
                  className="code-area"
                  controlProps={{ spellCheck: false }}
                  onUpdate={setDataText}
                />
                <CopyButton
                  copied={copiedField === 'data'}
                  onClick={() => handleCopy('data')}
                  disabled={!dataText}
                  label="data"
                />
              </div>
            </div>

            <div className="output-item">
              <div className="panel-header compact">
                <div>
                  <div className="panel-title">Libraries</div>
                  <div className="panel-hint">JSON array: hash, public, boc</div>
                </div>
              </div>
              <TextArea
                value={librariesText}
                minRows={6}
                className="code-area"
                controlProps={{ spellCheck: false }}
                placeholder='[{"hash":"0x...","public":true,"boc":"..."}]'
                onUpdate={setLibrariesText}
              />
            </div>
          </div>
        </section>

        <section className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">Output</div>
              <div className="panel-hint">Computed address and StateInit</div>
            </div>
          </div>

          <div className="output-stack">
            <div className="output-item">
              <div className="panel-header compact">
                <div>
                  <div className="panel-title">Address (raw)</div>
                </div>
              </div>
              <div className="field-row">
                <TextInput value={addressRaw} readOnly />
                <CopyButton
                  copied={copiedField === 'raw'}
                  onClick={() => handleCopy('raw')}
                  disabled={!addressRaw}
                  label="raw"
                />
              </div>
            </div>

            <div className="output-item">
              <div className="panel-header compact">
                <div>
                  <div className="panel-title">Address (bounceable)</div>
                </div>
              </div>
              <div className="field-row">
                <TextInput value={addressBounceable} readOnly />
                <CopyButton
                  copied={copiedField === 'bounceable'}
                  onClick={() => handleCopy('bounceable')}
                  disabled={!addressBounceable}
                  label="bounceable"
                />
              </div>
            </div>

            <div className="output-item">
              <div className="panel-header compact">
                <div>
                  <div className="panel-title">Address (unbounceable)</div>
                </div>
              </div>
              <div className="field-row">
                <TextInput value={addressUnbounceable} readOnly />
                <CopyButton
                  copied={copiedField === 'unbounceable'}
                  onClick={() => handleCopy('unbounceable')}
                  disabled={!addressUnbounceable}
                  label="unbounceable"
                />
              </div>
            </div>

            <div className="output-item">
              <div className="panel-header compact">
                <div>
                  <div className="panel-title">StateInit hash (hex)</div>
                </div>
              </div>
              <div className="field-row">
                <TextInput value={hashHex} readOnly />
                <CopyButton
                  copied={copiedField === 'hashHex'}
                  onClick={() => handleCopy('hashHex')}
                  disabled={!hashHex}
                  label="hash hex"
                />
              </div>
            </div>

            <div className="output-item">
              <div className="panel-header compact">
                <div>
                  <div className="panel-title">StateInit hash (base64)</div>
                </div>
              </div>
              <div className="field-row">
                <TextInput value={hashBase64} readOnly />
                <CopyButton
                  copied={copiedField === 'hashBase64'}
                  onClick={() => handleCopy('hashBase64')}
                  disabled={!hashBase64}
                  label="hash base64"
                />
              </div>
            </div>

            <div className="output-item">
              <div className="panel-header compact">
                <div>
                  <div className="panel-title">StateInit BOC (base64)</div>
                </div>
              </div>
              <div className="field-row">
                <TextArea
                  value={stateBocBase64}
                  minRows={3}
                  className="code-area"
                  controlProps={{ spellCheck: false }}
                  readOnly
                />
                <CopyButton
                  copied={copiedField === 'base64'}
                  onClick={() => handleCopy('base64')}
                  disabled={!hasOutput}
                  label="stateinit base64"
                />
              </div>
            </div>

            <div className="output-item">
              <div className="panel-header compact">
                <div>
                  <div className="panel-title">StateInit BOC (hex)</div>
                </div>
              </div>
              <div className="field-row">
                <TextArea
                  value={stateBocHex}
                  minRows={3}
                  className="code-area"
                  controlProps={{ spellCheck: false }}
                  readOnly
                />
                <CopyButton
                  copied={copiedField === 'hex'}
                  onClick={() => handleCopy('hex')}
                  disabled={!hasOutput}
                  label="stateinit hex"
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
          title="Build error"
          message={error}
        />
      ) : null}
    </ToolLayout>
  );
}
