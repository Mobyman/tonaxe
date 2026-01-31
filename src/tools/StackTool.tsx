import { useMemo, useState } from 'react';

import {
  Alert,
  Button,
  Icon,
  Select,
  SegmentedRadioGroup,
  TextArea,
  TextInput,
} from '@gravity-ui/uikit';
import { Play } from '@gravity-ui/icons';
import { parseTuple, serializeTuple } from '@ton/core';

import { CopyButton } from '../components/CopyButton';
import { ToolLayout } from '../components/ToolLayout';
import { parseBoc, serializeValue, type BocFormatPreference } from '../lib/boc';
import { parseStackJson } from '../lib/stack';
import { sampleAddress, sampleLiteClientText, sampleStackJson } from '../lib/samples';

type Network = 'mainnet' | 'testnet' | 'custom';
type BlockMode = 'last' | 'id' | 'utime' | 'lt';

type CopyField =
  | 'stack'
  | 'builder'
  | 'paramsBase64'
  | 'paramsHex'
  | 'paramsInput'
  | 'response'
  | 'decoded'
  | 'decodedCustom'
  | 'config';

const STACK_ITEM_OPTIONS = [
  { value: 'int', content: 'int' },
  { value: 'null', content: 'null' },
  { value: 'nan', content: 'nan' },
  { value: 'cell', content: 'cell' },
  { value: 'slice', content: 'slice' },
  { value: 'builder', content: 'builder' },
  { value: 'tuple', content: 'tuple' },
];

const BOC_FORMAT_OPTIONS = [
  { value: 'auto', content: 'Auto' },
  { value: 'base64', content: 'Base64' },
  { value: 'hex', content: 'Hex' },
];

const BLOCK_MODE_OPTIONS = [
  { value: 'last', content: 'Latest masterchain' },
  { value: 'id', content: 'By seqno' },
  { value: 'utime', content: 'By utime' },
  { value: 'lt', content: 'By lt' },
];

export function StackTool() {
  const [stackText, setStackText] = useState(sampleStackJson);
  const [builderType, setBuilderType] = useState<
    'int' | 'null' | 'nan' | 'cell' | 'slice' | 'builder' | 'tuple'
  >('int');
  const [builderValue, setBuilderValue] = useState('');
  const [builderBoc, setBuilderBoc] = useState('');
  const [builderFormat, setBuilderFormat] = useState<BocFormatPreference>('auto');
  const [builderTupleText, setBuilderTupleText] = useState('[]');
  const [paramsBase64, setParamsBase64] = useState('');
  const [paramsHex, setParamsHex] = useState('');
  const [paramsInput, setParamsInput] = useState('');
  const [network, setNetwork] = useState<Network>('mainnet');
  const [address, setAddress] = useState(sampleAddress.bounceable);
  const [method, setMethod] = useState('');
  const [blockMode, setBlockMode] = useState<BlockMode>('last');
  const [blockValues, setBlockValues] = useState<Record<string, string>>({});
  const [queryArgsValues, setQueryArgsValues] = useState<Record<string, string>>({});
  const [configText, setConfigText] = useState(sampleLiteClientText);
  const [responseText, setResponseText] = useState('');
  const [decodedText, setDecodedText] = useState('');
  const [decodeInputText, setDecodeInputText] = useState('');
  const [decodeInputFormat, setDecodeInputFormat] =
    useState<BocFormatPreference>('auto');
  const [decodedCustomText, setDecodedCustomText] = useState('');
  const [buildError, setBuildError] = useState<string | null>(null);
  const [builderError, setBuilderError] = useState<string | null>(null);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [decodeError, setDecodeError] = useState<string | null>(null);
  const [decodeCustomError, setDecodeCustomError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [copiedField, setCopiedField] = useState<CopyField | null>(null);

  const hasParams = useMemo(() => Boolean(paramsBase64.trim()), [paramsBase64]);
  const hasResponse = useMemo(() => Boolean(responseText.trim()), [responseText]);
  const hasDecoded = useMemo(() => Boolean(decodedText.trim()), [decodedText]);
  const hasDecodedCustom = useMemo(
    () => Boolean(decodedCustomText.trim()),
    [decodedCustomText],
  );

  const handleCopy = async (field: CopyField) => {
    const textMap: Record<CopyField, string> = {
      stack: stackText,
      builder: builderType === 'tuple' ? builderTupleText : builderBoc || builderValue,
      paramsBase64,
      paramsHex,
      paramsInput,
      response: responseText,
      decoded: decodedText,
      decodedCustom: decodedCustomText,
      config: configText,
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
      const items = parseStackJson(stackText);
      const cell = serializeTuple(items);
      const boc = cell.toBoc();
      const base64 = boc.toString('base64');
      const hex = boc.toString('hex');
      setParamsBase64(base64);
      setParamsHex(hex);
      setParamsInput(base64);
      setBuildError(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to build stack.';
      setBuildError(message);
      setParamsBase64('');
      setParamsHex('');
    }
  };

  const handleAddItem = () => {
    try {
      let parsed: unknown = [];
      if (stackText.trim()) {
        parsed = JSON.parse(stackText);
      }
      if (!Array.isArray(parsed)) {
        throw new Error('Stack JSON must be an array.');
      }
      const next = [...parsed];
      if (builderType === 'int') {
        if (!builderValue.trim()) {
          throw new Error('Provide an int value.');
        }
        next.push({ type: 'int', value: builderValue.trim() });
      } else if (builderType === 'null' || builderType === 'nan') {
        next.push({ type: builderType });
      } else if (builderType === 'cell' || builderType === 'slice' || builderType === 'builder') {
        if (!builderBoc.trim()) {
          throw new Error('Provide a BOC value.');
        }
        next.push({ type: builderType, boc: builderBoc.trim(), format: builderFormat });
      } else if (builderType === 'tuple') {
        let tupleItems: unknown;
        try {
          tupleItems = JSON.parse(builderTupleText);
        } catch {
          throw new Error('Tuple items must be valid JSON.');
        }
        if (!Array.isArray(tupleItems)) {
          throw new Error('Tuple items must be an array.');
        }
        next.push({ type: 'tuple', items: tupleItems });
      }
      setStackText(JSON.stringify(next, null, 2));
      setBuilderError(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to add item.';
      setBuilderError(message);
    }
  };

  const handleDecodeCustom = () => {
    if (!decodeInputText.trim()) {
      setDecodeCustomError('Paste a BOC to decode.');
      return;
    }
    try {
      const { cells } = parseBoc(decodeInputText, decodeInputFormat);
      const tupleItems = parseTuple(cells[0]);
      const normalized = serializeValue(tupleItems);
      setDecodedCustomText(JSON.stringify(normalized, null, 2));
      setDecodeCustomError(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to decode stack.';
      setDecodedCustomText('');
      setDecodeCustomError(message);
    }
  };

  const handleRun = async () => {
    const trimmedAddress = address.trim();
    const trimmedMethod = method.trim();
    const trimmedParams = paramsInput.trim() || paramsBase64.trim();

    if (!trimmedAddress) {
      setRequestError('Address is required.');
      return;
    }
    if (!trimmedMethod) {
      setRequestError('Method name is required.');
      return;
    }
    if (!trimmedParams) {
      setRequestError('Params BOC is required. Build the stack first.');
      return;
    }

    let config: Record<string, unknown> | undefined;
    if (network === 'custom') {
      try {
        config = JSON.parse(configText) as Record<string, unknown>;
      } catch {
        setRequestError('Custom config must be valid JSON.');
        return;
      }
    }

    setIsLoading(true);
    setRequestError(null);
    setDecodeError(null);

    try {
      const params: Record<string, unknown> = {
        address: trimmedAddress,
        method: trimmedMethod,
        params: trimmedParams,
      };

      if (blockMode !== 'last') {
        const block: Record<string, string> = { mode: blockMode };
        if (blockMode === 'id') {
          if (blockValues.workchain) block.workchain = blockValues.workchain;
          if (blockValues.shard) block.shard = blockValues.shard;
          if (blockValues.seqno) block.seqno = blockValues.seqno;
          if (blockValues.rootHash) block.rootHash = blockValues.rootHash;
          if (blockValues.fileHash) block.fileHash = blockValues.fileHash;
        } else if (blockMode === 'utime') {
          if (blockValues.workchain) block.workchain = blockValues.workchain;
          if (blockValues.shard) block.shard = blockValues.shard;
          if (blockValues.utime) block.utime = blockValues.utime;
        } else if (blockMode === 'lt') {
          if (blockValues.workchain) block.workchain = blockValues.workchain;
          if (blockValues.shard) block.shard = blockValues.shard;
          if (blockValues.lt) block.lt = blockValues.lt;
        }
        params.block = block;
      }

      const res = await fetch('/api/query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          network,
          method: 'runMethod',
          params,
          config,
          queryArgs: Object.fromEntries(
            Object.entries(queryArgsValues).filter(([, value]) => value !== ''),
          ),
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || 'Run method failed.');
      }

      setResponseText(JSON.stringify(json, null, 2));

      if (json.data?.result) {
        try {
          const { cells } = parseBoc(json.data.result, 'base64');
          const tupleItems = parseTuple(cells[0]);
          const normalized = serializeValue(tupleItems);
          setDecodedText(JSON.stringify(normalized, null, 2));
        } catch (err) {
          const message = err instanceof Error ? err.message : 'Failed to decode stack.';
          setDecodedText('');
          setDecodeError(message);
        }
      } else {
        setDecodedText('');
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Run method failed.';
      setRequestError(message);
      setResponseText('');
      setDecodedText('');
    } finally {
      setIsLoading(false);
    }
  };

  const loadSample = () => {
    setStackText(sampleStackJson);
    setBuilderType('int');
    setBuilderValue('');
    setBuilderBoc('');
    setBuilderFormat('auto');
    setBuilderTupleText('[]');
    setParamsBase64('');
    setParamsHex('');
    setParamsInput('');
    setAddress(sampleAddress.bounceable);
    setMethod('');
    setNetwork('mainnet');
    setBlockMode('last');
    setBlockValues({});
    setQueryArgsValues({});
    setConfigText(sampleLiteClientText);
    setBuildError(null);
    setBuilderError(null);
    setRequestError(null);
    setDecodeError(null);
    setDecodeInputText('');
    setDecodeInputFormat('auto');
    setDecodedCustomText('');
    setDecodeCustomError(null);
  };

  return (
    <ToolLayout
      title="TVM stack builder"
      description="Build params BOC from JSON and run get-methods on a lite node."
      actions={
        <>
          <Button view="outlined" size="m" onClick={loadSample}>
            Load sample
          </Button>
          <Button view="action" size="m" onClick={handleBuild}>
            <Icon data={Play} size={16} />
            Build params
          </Button>
        </>
      }
    >
      <div className="panel-grid wide-output boc-grid">
        <section className="panel boc-output">
          <div className="panel-header">
            <div>
              <div className="panel-title">Stack JSON</div>
              <div className="panel-hint">Array of stack items (int/null/cell/slice/builder/tuple)</div>
            </div>
            <CopyButton
              copied={copiedField === 'stack'}
              onClick={() => handleCopy('stack')}
              disabled={!stackText}
              label="stack"
            />
          </div>
          <div className="control-row triple">
            <div className="control-group">
              <div className="control-label">Quick add item</div>
              <Select
                options={STACK_ITEM_OPTIONS}
                value={[builderType]}
                onUpdate={(value) =>
                  setBuilderType(value[0] as typeof builderType)
                }
                width="max"
              />
            </div>
            <div className="control-group">
              {builderType === 'int' ? (
                <>
                  <div className="control-label">Int value</div>
                  <TextInput
                    value={builderValue}
                    size="m"
                    placeholder="e.g. 123"
                    onUpdate={setBuilderValue}
                  />
                </>
              ) : null}
              {builderType === 'cell' || builderType === 'slice' || builderType === 'builder' ? (
                <>
                  <div className="control-label">BOC</div>
                  <TextArea
                    value={builderBoc}
                    minRows={3}
                    className="code-area"
                    controlProps={{ spellCheck: false }}
                    onUpdate={setBuilderBoc}
                  />
                  <Select
                    options={BOC_FORMAT_OPTIONS}
                    value={[builderFormat]}
                    onUpdate={(value) =>
                      setBuilderFormat(value[0] as BocFormatPreference)
                    }
                    width="max"
                  />
                </>
              ) : null}
              {builderType === 'tuple' ? (
                <>
                  <div className="control-label">Tuple items (JSON array)</div>
                  <TextArea
                    value={builderTupleText}
                    minRows={3}
                    className="code-area"
                    controlProps={{ spellCheck: false }}
                    onUpdate={setBuilderTupleText}
                  />
                </>
              ) : null}
              {builderType === 'null' || builderType === 'nan' ? (
                <div className="control-hint">No extra fields needed.</div>
              ) : null}
            </div>
            <div className="control-group">
              <div className="control-label">Actions</div>
              <Button view="outlined" size="m" onClick={handleAddItem}>
                Add item
              </Button>
              {builderError ? (
                <div className="control-hint">{builderError}</div>
              ) : null}
            </div>
          </div>
          <TextArea
            value={stackText}
            minRows={10}
            className="code-area"
            controlProps={{ spellCheck: false }}
            onUpdate={setStackText}
          />
          {buildError ? (
            <Alert
              theme="danger"
              view="outlined"
              corners="square"
              title="Build error"
              message={buildError}
            />
          ) : null}
        </section>

        <section className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">Params BOC</div>
              <div className="panel-hint">Use base64/hex for lite runMethod</div>
            </div>
          </div>

          <div className="output-stack">
            <div className="output-item">
              <div className="panel-header compact">
                <div>
                  <div className="panel-title">Base64</div>
                </div>
              </div>
              <div className="field-row">
                <TextArea
                  value={paramsBase64}
                  minRows={4}
                  className="code-area"
                  controlProps={{ spellCheck: false }}
                  readOnly
                />
                <CopyButton
                  copied={copiedField === 'paramsBase64'}
                  onClick={() => handleCopy('paramsBase64')}
                  disabled={!hasParams}
                  label="params base64"
                />
              </div>
            </div>

            <div className="output-item">
              <div className="panel-header compact">
                <div>
                  <div className="panel-title">Hex</div>
                </div>
              </div>
              <div className="field-row">
                <TextArea
                  value={paramsHex}
                  minRows={4}
                  className="code-area"
                  controlProps={{ spellCheck: false }}
                  readOnly
                />
                <CopyButton
                  copied={copiedField === 'paramsHex'}
                  onClick={() => handleCopy('paramsHex')}
                  disabled={!hasParams}
                  label="params hex"
                />
              </div>
            </div>
          </div>
        </section>
      </div>

      <div className="panel-grid">
        <section className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">Run method</div>
              <div className="panel-hint">Lite node get-method request</div>
            </div>
            <Button view="action" size="m" onClick={handleRun} loading={isLoading}>
              <Icon data={Play} size={16} />
              Run method
            </Button>
          </div>

          <div className="control-group">
            <div className="control-label">Network</div>
            <SegmentedRadioGroup
              value={network}
              onUpdate={(value) => setNetwork(value as Network)}
              size="m"
            >
              <SegmentedRadioGroup.Option value="mainnet">
                Mainnet
              </SegmentedRadioGroup.Option>
              <SegmentedRadioGroup.Option value="testnet">
                Testnet
              </SegmentedRadioGroup.Option>
              <SegmentedRadioGroup.Option value="custom">
                Custom
              </SegmentedRadioGroup.Option>
            </SegmentedRadioGroup>
          </div>

          <div className="control-group">
            <div className="control-label">Address</div>
            <TextInput value={address} size="m" onUpdate={setAddress} />
          </div>

          <div className="control-group">
            <div className="control-label">Method</div>
            <TextInput
              value={method}
              size="m"
              placeholder="e.g. seqno"
              onUpdate={setMethod}
            />
          </div>

          <div className="control-group">
            <div className="control-label">Block mode</div>
            <Select
              options={BLOCK_MODE_OPTIONS}
              value={[blockMode]}
              onUpdate={(value) => setBlockMode(value[0] as BlockMode)}
              width="max"
            />
          </div>

          {blockMode !== 'last' ? (
            <div className="control-row triple">
              <div className="control-group">
                <div className="control-label">Workchain</div>
                <TextInput
                  value={blockValues.workchain ?? ''}
                  size="m"
                  placeholder="e.g. -1"
                  onUpdate={(value) =>
                    setBlockValues((current) => ({ ...current, workchain: value }))
                  }
                />
              </div>
              <div className="control-group">
                <div className="control-label">Shard</div>
                <TextInput
                  value={blockValues.shard ?? ''}
                  size="m"
                  placeholder="Shard hex"
                  onUpdate={(value) =>
                    setBlockValues((current) => ({ ...current, shard: value }))
                  }
                />
              </div>
              <div className="control-group">
                <div className="control-label">
                  {blockMode === 'id'
                    ? 'Seqno'
                    : blockMode === 'utime'
                      ? 'Utime'
                      : 'Logical time'}
                </div>
                <TextInput
                  value={
                    blockMode === 'id'
                      ? blockValues.seqno ?? ''
                      : blockMode === 'utime'
                        ? blockValues.utime ?? ''
                        : blockValues.lt ?? ''
                  }
                  size="m"
                  placeholder="Required"
                  onUpdate={(value) =>
                    setBlockValues((current) => ({
                      ...current,
                      ...(blockMode === 'id'
                        ? { seqno: value }
                        : blockMode === 'utime'
                          ? { utime: value }
                          : { lt: value }),
                    }))
                  }
                />
              </div>
              {blockMode === 'id' ? (
                <>
                  <div className="control-group">
                    <div className="control-label">Root hash</div>
                    <TextInput
                      value={blockValues.rootHash ?? ''}
                      size="m"
                      placeholder="Optional"
                      onUpdate={(value) =>
                        setBlockValues((current) => ({
                          ...current,
                          rootHash: value,
                        }))
                      }
                    />
                  </div>
                  <div className="control-group">
                    <div className="control-label">File hash</div>
                    <TextInput
                      value={blockValues.fileHash ?? ''}
                      size="m"
                      placeholder="Optional"
                      onUpdate={(value) =>
                        setBlockValues((current) => ({
                          ...current,
                          fileHash: value,
                        }))
                      }
                    />
                  </div>
                </>
              ) : null}
            </div>
          ) : null}

          <div className="control-row">
            <div className="control-group">
              <div className="control-label">Timeout (ms)</div>
              <TextInput
                value={queryArgsValues.timeout ?? ''}
                size="m"
                placeholder="Optional"
                onUpdate={(value) =>
                  setQueryArgsValues((current) => ({ ...current, timeout: value }))
                }
              />
            </div>
            <div className="control-group">
              <div className="control-label">Await seqno</div>
              <TextInput
                value={queryArgsValues.awaitSeqno ?? ''}
                size="m"
                placeholder="Optional"
                onUpdate={(value) =>
                  setQueryArgsValues((current) => ({
                    ...current,
                    awaitSeqno: value,
                  }))
                }
              />
            </div>
          </div>

          <div className="control-group">
            <div className="control-label">Params BOC (base64 or hex)</div>
            <div className="field-row">
              <TextArea
                value={paramsInput}
                minRows={4}
                className="code-area"
                controlProps={{ spellCheck: false }}
                onUpdate={setParamsInput}
              />
              <CopyButton
                copied={copiedField === 'paramsInput'}
                onClick={() => handleCopy('paramsInput')}
                disabled={!paramsInput}
                label="params input"
              />
            </div>
          </div>

          {network === 'custom' ? (
            <div className="control-group">
              <div className="panel-header compact">
                <div>
                  <div className="panel-title">Custom lite config</div>
                  <div className="panel-hint">liteclient JSON</div>
                </div>
                <CopyButton
                  copied={copiedField === 'config'}
                  onClick={() => handleCopy('config')}
                  disabled={!configText}
                  label="config"
                />
              </div>
              <TextArea
                value={configText}
                minRows={6}
                className="code-area"
                controlProps={{ spellCheck: false }}
                onUpdate={setConfigText}
              />
            </div>
          ) : null}
        </section>

        <section className="panel response-panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">Response</div>
              <div className="panel-hint">Lite server reply and decoded stack</div>
            </div>
            <CopyButton
              copied={copiedField === 'response'}
              onClick={() => handleCopy('response')}
              disabled={!hasResponse}
              label="response"
            />
          </div>

          <div className="response-body">
            {requestError ? (
              <div className="response-alert">
                <Alert
                  theme="danger"
                  view="outlined"
                  corners="square"
                  title="Request error"
                  message={requestError}
                />
              </div>
            ) : null}

            <div className="json-output">
              <pre className="json-view">{responseText || ''}</pre>
            </div>

            <div className="output-item">
              <div className="panel-header compact">
                <div>
                  <div className="panel-title">Decoded stack</div>
                  {decodeError ? (
                    <div className="panel-hint">{decodeError}</div>
                  ) : null}
                </div>
                <CopyButton
                  copied={copiedField === 'decoded'}
                  onClick={() => handleCopy('decoded')}
                  disabled={!hasDecoded}
                  label="decoded"
                />
              </div>
              <TextArea
                value={decodedText}
                minRows={6}
                className="code-area"
                controlProps={{ spellCheck: false }}
                readOnly
              />
            </div>

            <div className="output-item">
              <div className="panel-header compact">
                <div>
                  <div className="panel-title">Decode arbitrary stack BOC</div>
                  {decodeCustomError ? (
                    <div className="panel-hint">{decodeCustomError}</div>
                  ) : null}
                </div>
                <Button view="outlined" size="s" onClick={handleDecodeCustom}>
                  Decode
                </Button>
              </div>
              <div className="control-group">
                <div className="control-label">BOC format</div>
                <Select
                  options={BOC_FORMAT_OPTIONS}
                  value={[decodeInputFormat]}
                  onUpdate={(value) =>
                    setDecodeInputFormat(value[0] as BocFormatPreference)
                  }
                  width="max"
                />
              </div>
              <TextArea
                value={decodeInputText}
                minRows={4}
                className="code-area"
                controlProps={{ spellCheck: false }}
                placeholder="Paste BOC to decode"
                onUpdate={setDecodeInputText}
              />
              <div className="panel-header compact">
                <div>
                  <div className="panel-title">Decoded output</div>
                </div>
                <CopyButton
                  copied={copiedField === 'decodedCustom'}
                  onClick={() => handleCopy('decodedCustom')}
                  disabled={!hasDecodedCustom}
                  label="decoded custom"
                />
              </div>
              <TextArea
                value={decodedCustomText}
                minRows={6}
                className="code-area"
                controlProps={{ spellCheck: false }}
                readOnly
              />
            </div>
          </div>
        </section>
      </div>
    </ToolLayout>
  );
}
