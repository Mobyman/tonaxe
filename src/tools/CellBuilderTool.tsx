import { useMemo, useState } from 'react';

import { Alert, Button, Checkbox, Icon, Select, TextArea, TextInput } from '@gravity-ui/uikit';
import { Play } from '@gravity-ui/icons';
import { beginCell } from '@ton/core';

import { CopyButton } from '../components/CopyButton';
import { ToolLayout } from '../components/ToolLayout';
import { autoDecode, buildCellTree, decodeAs, formatCellTreeText, getDecoders, parseBoc, serializeValue, type BocFormatPreference, type DecodeId } from '../lib/boc';
import { formatBitString, parseBitString, type BitEncoding } from '../lib/bitString';
import { sampleCellBitsEncoding, sampleCellBitsText } from '../lib/samples';

type DecodeChoice = 'auto' | DecodeId;
type CopyField =
  | 'bits'
  | 'refs'
  | 'bocBase64'
  | 'bocHex'
  | 'decoded'
  | 'tree'
  | 'candidates'
  | 'import';

const DECODER_OPTIONS = [
  { value: 'auto', content: 'Auto (strict match)' },
  ...getDecoders().map((decoder) => ({
    value: decoder.id,
    content: decoder.label,
  })),
];

const BIT_ENCODING_OPTIONS = [
  { value: 'hex', content: 'Hex' },
  { value: 'base64', content: 'Base64' },
  { value: 'binary', content: 'Binary' },
  { value: 'utf8', content: 'UTF-8' },
];

const REF_FORMAT_OPTIONS = [
  { value: 'auto', content: 'Auto' },
  { value: 'base64', content: 'Base64' },
  { value: 'hex', content: 'Hex' },
];

function formatCandidatesText(candidates: ReturnType<typeof autoDecode>['candidates']) {
  return candidates
    .map((candidate) => {
      if (!candidate.ok) {
        return `${candidate.label}: fail${candidate.error ? ` (${candidate.error})` : ''}`;
      }
      const strict = candidate.strict ? 'strict' : 'non-strict';
      return `${candidate.label}: ok (${strict}) bits=${candidate.remainingBits} refs=${candidate.remainingRefs}`;
    })
    .join('\n');
}

function getAutoStatus(candidates: ReturnType<typeof autoDecode>['candidates']) {
  const strictMatches = candidates.filter((candidate) => candidate.ok && candidate.strict);
  if (strictMatches.length === 1) {
    return `Auto: ${strictMatches[0].label} (strict)`;
  }
  if (strictMatches.length > 1) {
    return `Auto: ambiguous (${strictMatches.map((item) => item.label).join(', ')})`;
  }
  const nonStrict = candidates.filter((candidate) => candidate.ok);
  if (nonStrict.length > 0) {
    return 'Auto: no strict match (non-strict candidates available)';
  }
  return 'Auto: no matching decoder';
}

export function CellBuilderTool() {
  const [bitsText, setBitsText] = useState(sampleCellBitsText);
  const [bitsEncoding, setBitsEncoding] = useState<BitEncoding>(sampleCellBitsEncoding);
  const [bitLengthText, setBitLengthText] = useState('');
  const [refsText, setRefsText] = useState('');
  const [refFormat, setRefFormat] = useState<BocFormatPreference>('auto');
  const [includeIdx, setIncludeIdx] = useState(false);
  const [includeCrc32, setIncludeCrc32] = useState(true);
  const [isExotic, setIsExotic] = useState(false);
  const [importText, setImportText] = useState('');
  const [importFormat, setImportFormat] = useState<BocFormatPreference>('auto');
  const [decodeChoice, setDecodeChoice] = useState<DecodeChoice>('auto');
  const [depthLimitText, setDepthLimitText] = useState('8');
  const [bocBase64, setBocBase64] = useState('');
  const [bocHex, setBocHex] = useState('');
  const [decodedText, setDecodedText] = useState('');
  const [treeText, setTreeText] = useState('');
  const [candidatesText, setCandidatesText] = useState('');
  const [summary, setSummary] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<CopyField | null>(null);

  const hasOutput = useMemo(() => bocBase64.trim().length > 0, [bocBase64]);
  const hasTree = useMemo(() => treeText.trim().length > 0, [treeText]);
  const hasCandidates = useMemo(
    () => candidatesText.trim().length > 0,
    [candidatesText],
  );

  const handleCopy = async (field: CopyField) => {
    const textMap: Record<CopyField, string> = {
      bits: bitsText,
      refs: refsText,
      bocBase64,
      bocHex,
      decoded: decodedText,
      tree: treeText,
      candidates: candidatesText,
      import: importText,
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
      const depth = Number(depthLimitText);
      if (!Number.isFinite(depth) || depth < 0 || depth > 64) {
        throw new Error('Depth limit must be between 0 and 64.');
      }

      let bitLength: number | undefined;
      if (bitLengthText.trim()) {
        const parsed = Number(bitLengthText.trim());
        if (!Number.isInteger(parsed) || parsed < 0) {
          throw new Error('Bit length must be a non-negative integer.');
        }
        bitLength = parsed;
      }

      const bits = parseBitString(bitsText, bitsEncoding, bitLength);

      const refs = refsText
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line, index) => {
          try {
            const { cells } = parseBoc(line, refFormat);
            if (!cells.length) {
              throw new Error('BOC has no root cells.');
            }
            return cells[0];
          } catch (err) {
            const message = err instanceof Error ? err.message : 'Invalid BOC.';
            throw new Error(`Invalid ref on line ${index + 1}: ${message}`);
          }
        });

      const builder = beginCell().storeBits(bits);
      refs.forEach((cell) => builder.storeRef(cell));
      const cell = builder.endCell({ exotic: isExotic });
      const boc = cell.toBoc({ idx: includeIdx, crc32: includeCrc32 });
      const nextBase64 = boc.toString('base64');
      const nextHex = boc.toString('hex');

      const tree = buildCellTree(cell, depth);
      const treeOutput = formatCellTreeText(tree);
      const auto = autoDecode(cell);
      const selected = decodeChoice === 'auto' ? auto.selected : decodeAs(cell, decodeChoice);

      const decodedOutput =
        selected && selected.ok
          ? JSON.stringify(serializeValue(selected.data), null, 2)
          : '';

      const decodeStatus =
        decodeChoice === 'auto'
          ? getAutoStatus(auto.candidates)
          : `Manual: ${selected?.label ?? decodeChoice}`;

      const selectedStatus = selected
        ? `${selected.label}: ${selected.ok ? 'ok' : 'fail'}${
            selected.ok ? (selected.strict ? ' (strict)' : ' (non-strict)') : ''
          }`
        : 'Auto: no strict match';

      const remaining = selected?.ok
        ? `${selected.remainingBits} bits / ${selected.remainingRefs} refs`
        : '-';

      setSummary({
        'BOC bytes': boc.length.toString(),
        'Root hash (hex)': cell.hash().toString('hex'),
        'Root hash (base64)': cell.hash().toString('base64'),
        Bits: cell.bits.length.toString(),
        Refs: cell.refs.length.toString(),
        Level: cell.level().toString(),
        Depth: cell.depth().toString(),
        Exotic: cell.isExotic ? 'yes' : 'no',
        'Decode status': decodeStatus,
        'Selected decoder': selectedStatus,
        'Remaining bits/refs': remaining,
      });

      setBocBase64(nextBase64);
      setBocHex(nextHex);
      setTreeText(treeOutput);
      setCandidatesText(formatCandidatesText(auto.candidates));
      setDecodedText(decodedOutput);
      setError(
        selected && !selected.ok
          ? selected.error || 'Decode failed.'
          : decodeChoice === 'auto' && !auto.selected
            ? 'Auto decode was not strict. Select a decoder manually if needed.'
            : null,
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Build failed.';
      setError(message);
      setBocBase64('');
      setBocHex('');
      setTreeText('');
      setDecodedText('');
      setCandidatesText('');
      setSummary({});
    }
  };

  const loadSample = () => {
    setBitsText(sampleCellBitsText);
    setBitsEncoding(sampleCellBitsEncoding);
    setBitLengthText('');
    setRefsText('');
    setRefFormat('auto');
    setIncludeIdx(false);
    setIncludeCrc32(true);
    setIsExotic(false);
    setImportText('');
    setImportFormat('auto');
    setDecodeChoice('auto');
    setDepthLimitText('8');
    setError(null);
  };

  const handleImport = () => {
    try {
      const { cells } = parseBoc(importText, importFormat);
      if (!cells.length) {
        throw new Error('No root cells found.');
      }
      const root = cells[0];
      const outputRefFormat = refFormat === 'hex' ? 'hex' : 'base64';
      const refs = root.refs.map((ref) =>
        ref.toBoc({ idx: includeIdx, crc32: includeCrc32 }).toString(outputRefFormat),
      );
      setBitsText(formatBitString(root.bits, bitsEncoding));
      setBitLengthText(root.bits.length.toString());
      setRefsText(refs.join('\n'));
      setError(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Import failed.';
      setError(message);
    }
  };

  const settings = (
    <>
      <div className="control-row triple">
        <div className="control-group">
          <div className="control-label">Bits encoding</div>
          <Select
            options={BIT_ENCODING_OPTIONS}
            value={[bitsEncoding]}
            onUpdate={(value) => setBitsEncoding(value[0] as BitEncoding)}
            width="max"
          />
        </div>
        <div className="control-group">
          <div className="control-label">Bit length override</div>
          <TextInput
            value={bitLengthText}
            size="m"
            placeholder="Optional"
            onUpdate={setBitLengthText}
          />
          <div className="control-hint">Leave empty to use full byte length.</div>
        </div>
        <div className="control-group">
          <div className="control-label">Ref BOC format</div>
          <Select
            options={REF_FORMAT_OPTIONS}
            value={[refFormat]}
            onUpdate={(value) => setRefFormat(value[0] as BocFormatPreference)}
            width="max"
          />
        </div>
      </div>

      <div className="control-row">
        <div className="control-group">
          <div className="control-label">Decode as</div>
          <Select
            options={DECODER_OPTIONS}
            value={[decodeChoice]}
            onUpdate={(value) => setDecodeChoice(value[0] as DecodeChoice)}
            width="max"
          />
        </div>
        <div className="control-group">
          <div className="control-label">Tree depth limit</div>
          <TextInput
            type="number"
            value={depthLimitText}
            onUpdate={setDepthLimitText}
            size="m"
          />
          <div className="control-hint">0 = root only, 64 = full depth.</div>
        </div>
      </div>

      <div className="control-row triple">
        <div className="control-group">
          <Checkbox
            checked={includeIdx}
            onUpdate={setIncludeIdx}
            content="Include idx"
            size="m"
          />
          <div className="control-hint">BOC index table (toBoc idx)</div>
        </div>
        <div className="control-group">
          <Checkbox
            checked={includeCrc32}
            onUpdate={setIncludeCrc32}
            content="Include CRC32"
            size="m"
          />
          <div className="control-hint">BOC checksum (toBoc crc32)</div>
        </div>
        <div className="control-group">
          <Checkbox
            checked={isExotic}
            onUpdate={setIsExotic}
            content="Exotic cell"
            size="m"
          />
          <div className="control-hint">Mark cell as exotic</div>
        </div>
      </div>
    </>
  );

  return (
    <ToolLayout
      title="Cell / BOC builder"
      description="Build a cell from raw bits and refs, then inspect and decode it."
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
      settingsTitle="Build settings"
    >
      <div className="panel-grid wide-output boc-grid">
        <section className="panel boc-output">
          <div className="panel-header">
            <div>
              <div className="panel-title">Input</div>
              <div className="panel-hint">Bits + refs</div>
            </div>
          </div>

          <div className="output-stack">
            <div className="output-item">
              <div className="panel-header compact">
                <div>
                  <div className="panel-title">Import BOC</div>
                  <div className="panel-hint">Populate bits/refs from a root cell</div>
                </div>
                <Button view="outlined" size="s" onClick={handleImport}>
                  Import
                </Button>
              </div>
              <div className="field-row">
                <TextArea
                  value={importText}
                  minRows={4}
                  className="code-area"
                  controlProps={{ spellCheck: false }}
                  placeholder="Paste BOC to import"
                  onUpdate={setImportText}
                />
                <CopyButton
                  copied={copiedField === 'import'}
                  onClick={() => handleCopy('import')}
                  disabled={!importText}
                  label="import"
                />
              </div>
              <div className="control-group">
                <div className="control-label">Import format</div>
                <Select
                  options={REF_FORMAT_OPTIONS}
                  value={[importFormat]}
                  onUpdate={(value) => setImportFormat(value[0] as BocFormatPreference)}
                  width="max"
                />
              </div>
            </div>
            <div className="output-item">
              <div className="panel-header compact">
                <div>
                  <div className="panel-title">Bits</div>
                  <div className="panel-hint">Paste raw bits in selected encoding</div>
                </div>
              </div>
              <div className="field-row">
                <TextArea
                  value={bitsText}
                  minRows={6}
                  className="code-area"
                  controlProps={{ spellCheck: false }}
                  onUpdate={setBitsText}
                />
                <CopyButton
                  copied={copiedField === 'bits'}
                  onClick={() => handleCopy('bits')}
                  disabled={!bitsText}
                  label="bits"
                />
              </div>
            </div>

            <div className="output-item">
              <div className="panel-header compact">
                <div>
                  <div className="panel-title">Refs</div>
                  <div className="panel-hint">One BOC per line</div>
                </div>
              </div>
              <div className="field-row">
                <TextArea
                  value={refsText}
                  minRows={6}
                  className="code-area"
                  controlProps={{ spellCheck: false }}
                  onUpdate={setRefsText}
                />
                <CopyButton
                  copied={copiedField === 'refs'}
                  onClick={() => handleCopy('refs')}
                  disabled={!refsText}
                  label="refs"
                />
              </div>
            </div>
          </div>
        </section>

        <section className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">Output</div>
              <div className="panel-hint">Summary, BOC, and decoders</div>
            </div>
          </div>

          <div className="summary-grid">
            {Object.entries(summary).map(([label, value]) => (
              <div className="summary-item" key={label}>
                <div className="summary-label">{label}</div>
                <div className="summary-value mono">{value}</div>
              </div>
            ))}
          </div>

          <div className="output-stack">
            <div className="output-item">
              <div className="panel-header compact">
                <div>
                  <div className="panel-title">BOC (base64)</div>
                </div>
              </div>
              <div className="field-row">
                <TextArea
                  value={bocBase64}
                  minRows={3}
                  className="code-area"
                  controlProps={{ spellCheck: false }}
                  readOnly
                />
                <CopyButton
                  copied={copiedField === 'bocBase64'}
                  onClick={() => handleCopy('bocBase64')}
                  disabled={!hasOutput}
                  label="boc base64"
                />
              </div>
            </div>

            <div className="output-item">
              <div className="panel-header compact">
                <div>
                  <div className="panel-title">BOC (hex)</div>
                </div>
              </div>
              <div className="field-row">
                <TextArea
                  value={bocHex}
                  minRows={3}
                  className="code-area"
                  controlProps={{ spellCheck: false }}
                  readOnly
                />
                <CopyButton
                  copied={copiedField === 'bocHex'}
                  onClick={() => handleCopy('bocHex')}
                  disabled={!hasOutput}
                  label="boc hex"
                />
              </div>
            </div>

            <div className="output-item">
              <div className="panel-header compact">
                <div>
                  <div className="panel-title">Decoded TL-B</div>
                  <div className="panel-hint">Based on the selected decoder</div>
                </div>
              </div>
              <div className="field-row">
                <TextArea
                  value={decodedText}
                  minRows={5}
                  className="code-area"
                  controlProps={{ spellCheck: false }}
                  readOnly
                />
                <CopyButton
                  copied={copiedField === 'decoded'}
                  onClick={() => handleCopy('decoded')}
                  disabled={!decodedText}
                  label="decoded"
                />
              </div>
            </div>

            <div className="output-item">
              <div className="panel-header compact">
                <div>
                  <div className="panel-title">Decoder candidates</div>
                </div>
              </div>
              <div className="field-row">
                <TextArea
                  value={candidatesText}
                  minRows={4}
                  className="code-area"
                  controlProps={{ spellCheck: false }}
                  readOnly
                />
                <CopyButton
                  copied={copiedField === 'candidates'}
                  onClick={() => handleCopy('candidates')}
                  disabled={!hasCandidates}
                  label="candidates"
                />
              </div>
            </div>

            <div className="output-item">
              <div className="panel-header compact">
                <div>
                  <div className="panel-title">Cell tree</div>
                </div>
              </div>
              <div className="field-row">
                <TextArea
                  value={treeText}
                  minRows={5}
                  className="code-area"
                  controlProps={{ spellCheck: false }}
                  readOnly
                />
                <CopyButton
                  copied={copiedField === 'tree'}
                  onClick={() => handleCopy('tree')}
                  disabled={!hasTree}
                  label="tree"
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
