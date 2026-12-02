import { useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Code2,
  FolderOpen,
  Image as ImageIcon,
  Plus,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { parseModelInputSchema } from '../../shared/schemaParser';
import type { MediaAsset, ParsedSchemaField } from '../../shared/types';
import { api } from '../lib/api';
import { cn } from '../lib/utils';
import { Badge, Button, Input, Modal, Select, Switch, Textarea } from './ui/primitives';

interface DynamicSchemaFormProps {
  inputSchema: Record<string, unknown>;
  values: Record<string, unknown>;
  onChange: (nextValues: Record<string, unknown>) => void;
  galleryAssets?: MediaAsset[];
  onToast?: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

function getPreviewUrlFromFieldValue(val: unknown): string | null {
  if (typeof val !== 'string' || !val.trim()) return null;
  if (val.startsWith('asset://')) {
    return `/api/media/${encodeURIComponent(val.slice('asset://'.length))}`;
  }
  if (val.startsWith('/api/media/') || val.startsWith('https://')) {
    return val;
  }
  return null;
}

export function DynamicSchemaForm({
  inputSchema,
  values,
  onChange,
  galleryAssets = [],
  onToast,
}: DynamicSchemaFormProps) {
  const parsed = useMemo(() => parseModelInputSchema(inputSchema), [inputSchema]);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [jsonMode, setJsonMode] = useState(false);
  const [jsonDraft, setJsonDraft] = useState('');
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);
  const [pickerTarget, setPickerTarget] = useState<{ key: string; multiple: boolean } | null>(null);
  const fileInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const setField = (key: string, nextVal: unknown) => {
    const next = { ...values };
    if (nextVal === undefined || nextVal === '') {
      delete next[key];
    } else {
      next[key] = nextVal;
    }
    onChange(next);
  };

  const handleToggleJsonMode = () => {
    if (!jsonMode) {
      setJsonDraft(JSON.stringify(values, null, 2));
      setJsonError(null);
      setJsonMode(true);
    } else {
      setJsonMode(false);
    }
  };

  const applyJsonDraft = () => {
    try {
      const next = JSON.parse(jsonDraft) as unknown;
      if (!next || typeof next !== 'object' || Array.isArray(next)) {
        setJsonError('Input payload must be a valid JSON object.');
        return;
      }
      onChange(next as Record<string, unknown>);
      setJsonError(null);
      onToast?.('Applied JSON input parameters.', 'success');
    } catch (err) {
      setJsonError(err instanceof Error ? err.message : 'Invalid JSON syntax.');
    }
  };

  const handleFileUpload = async (field: ParsedSchemaField, files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploadingKey(field.key);
    try {
      const uploadedRefs: string[] = [];
      const kind = field.key.toLowerCase().includes('mask') ? 'mask' : 'reference';
      for (const file of Array.from(files)) {
        const { asset } = await api.uploadMedia(file, kind);
        uploadedRefs.push(`asset://${asset.id}`);
      }
      if (field.control === 'file-array') {
        const existing = Array.isArray(values[field.key])
          ? (values[field.key] as string[])
          : [];
        setField(field.key, [...existing, ...uploadedRefs]);
      } else {
        setField(field.key, uploadedRefs[0]);
      }
      onToast?.(
        `Uploaded ${uploadedRefs.length} reference file${uploadedRefs.length > 1 ? 's' : ''} to private R2 storage.`,
        'success',
      );
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'File upload failed.', 'error');
    } finally {
      setUploadingKey(null);
    }
  };

  const handlePickFromGallery = (asset: MediaAsset) => {
    if (!pickerTarget) return;
    const refVal = `asset://${asset.id}`;
    if (pickerTarget.multiple) {
      const existing = Array.isArray(values[pickerTarget.key])
        ? (values[pickerTarget.key] as string[])
        : [];
      if (!existing.includes(refVal)) {
        setField(pickerTarget.key, [...existing, refVal]);
      }
    } else {
      setField(pickerTarget.key, refVal);
      setPickerTarget(null);
    }
  };

  const renderField = (field: ParsedSchemaField) => {
    const val = values[field.key];
    const effectiveVal = val !== undefined ? val : field.defaultValue;

    return (
      <div key={field.key} className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor={`schema-field-${field.key}`}
            className="flex items-center gap-1.5 text-xs font-medium text-slate-200"
          >
            <span>{field.title}</span>
            {field.required && <span className="text-violet-400">*</span>}
          </label>
          <div className="flex items-center gap-1.5">
            {field.control === 'slider' && (
              <span className="font-mono text-xs text-violet-300">
                {effectiveVal !== undefined ? String(effectiveVal) : '—'}
              </span>
            )}
            <span className="font-mono text-[10px] text-slate-500">{field.key}</span>
          </div>
        </div>

        {field.control === 'textarea' && (
          <Textarea
            id={`schema-field-${field.key}`}
            rows={field.key === 'prompt' ? 4 : 2}
            value={typeof effectiveVal === 'string' ? effectiveVal : ''}
            placeholder={
              field.description || `Enter ${field.title.toLowerCase()}...`
            }
            onChange={(e) => setField(field.key, e.target.value)}
            className={cn(field.key === 'prompt' && 'min-h-[112px] text-[14px] leading-relaxed')}
          />
        )}

        {field.control === 'text' && (
          <Input
            id={`schema-field-${field.key}`}
            type="text"
            value={typeof effectiveVal === 'string' ? effectiveVal : ''}
            placeholder={field.description || `Enter ${field.title.toLowerCase()}...`}
            onChange={(e) => setField(field.key, e.target.value)}
          />
        )}

        {field.control === 'select' && (
          <Select
            id={`schema-field-${field.key}`}
            value={effectiveVal !== undefined ? String(effectiveVal) : ''}
            onChange={(e) => {
              const raw = e.target.value;
              if (field.rawType === 'integer' || field.rawType === 'number') {
                setField(field.key, raw === '' ? undefined : Number(raw));
              } else {
                setField(field.key, raw);
              }
            }}
          >
            {!field.required && field.defaultValue === undefined && (
              <option value="">Default / Unset</option>
            )}
            {(field.enumOptions ?? []).map((opt) => (
              <option key={String(opt)} value={String(opt)}>
                {String(opt)}
              </option>
            ))}
          </Select>
        )}

        {field.control === 'boolean' && (
          <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#0c0f17] px-3 py-2">
            <span className="text-xs text-slate-400">
              {field.description || `Enable ${field.title.toLowerCase()}`}
            </span>
            <Switch
              id={`schema-field-${field.key}`}
              checked={Boolean(effectiveVal)}
              onCheckedChange={(checked) => setField(field.key, checked)}
            />
          </div>
        )}

        {field.control === 'slider' && (
          <div className="space-y-1.5 rounded-lg border border-slate-800/80 bg-[#0c0f17] px-3 py-2.5">
            <input
              id={`schema-field-${field.key}`}
              type="range"
              className="studio-slider w-full"
              min={field.minimum ?? 0}
              max={field.maximum ?? 100}
              step={field.step ?? (field.isInteger ? 1 : 0.1)}
              value={typeof effectiveVal === 'number' ? effectiveVal : field.minimum ?? 0}
              onChange={(e) =>
                setField(
                  field.key,
                  field.isInteger
                    ? Number.parseInt(e.target.value, 10)
                    : Number.parseFloat(e.target.value),
                )
              }
            />
            <div className="flex justify-between font-mono text-[10px] text-slate-500">
              <span>{field.minimum}</span>
              <span>{field.maximum}</span>
            </div>
          </div>
        )}

        {field.control === 'number' && (
          <Input
            id={`schema-field-${field.key}`}
            type="number"
            min={field.minimum}
            max={field.maximum}
            step={field.step ?? (field.isInteger ? 1 : 'any')}
            value={typeof effectiveVal === 'number' ? effectiveVal : ''}
            placeholder={
              field.key === 'seed'
                ? 'Leave blank for random seed'
                : field.defaultValue !== undefined
                  ? String(field.defaultValue)
                  : ''
            }
            onChange={(e) => {
              const raw = e.target.value;
              if (raw === '') {
                setField(field.key, undefined);
              } else {
                const parsedNum = field.isInteger ? Number.parseInt(raw, 10) : Number.parseFloat(raw);
                if (Number.isFinite(parsedNum)) {
                  setField(field.key, parsedNum);
                }
              }
            }}
          />
        )}

        {(field.control === 'file' || field.control === 'file-array') && (
          <div className="space-y-2 rounded-xl border border-slate-800 bg-[#0b0e16] p-3">
            <input
              ref={(el) => {
                fileInputRefs.current[field.key] = el;
              }}
              type="file"
              accept={field.accept || 'image/*'}
              multiple={field.control === 'file-array'}
              className="hidden"
              onChange={(e) => {
                void handleFileUpload(field, e.target.files);
                e.target.value = '';
              }}
            />

            {/* Render previews */}
            {field.control === 'file' && typeof val === 'string' && val.trim() !== '' && (
              <div className="relative overflow-hidden rounded-lg border border-slate-700/70 bg-black/40">
                {getPreviewUrlFromFieldValue(val) ? (
                  <img
                    src={getPreviewUrlFromFieldValue(val) as string}
                    alt={field.title}
                    className="h-36 w-full object-cover"
                  />
                ) : (
                  <div className="flex items-center gap-2 p-3 font-mono text-xs text-slate-300">
                    <ImageIcon className="h-4 w-4 text-violet-400" />
                    <span className="truncate">{val}</span>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setField(field.key, undefined)}
                  className="absolute right-2 top-2 rounded-md bg-black/75 p-1.5 text-rose-300 hover:bg-rose-600 hover:text-white cursor-pointer"
                  title="Remove reference"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {field.control === 'file-array' && Array.isArray(val) && val.length > 0 && (
              <div className="grid grid-cols-3 gap-2">
                {(val as string[]).map((item, idx) => {
                  const preview = getPreviewUrlFromFieldValue(item);
                  return (
                    <div
                      key={`${item}-${idx}`}
                      className="relative overflow-hidden rounded-lg border border-slate-700/70 bg-black/40"
                    >
                      {preview ? (
                        <img src={preview} alt={`Ref ${idx + 1}`} className="h-20 w-full object-cover" />
                      ) : (
                        <div className="flex h-20 items-center justify-center p-2 font-mono text-[10px] text-slate-400">
                          Ref #{idx + 1}
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          const nextArr = (val as string[]).filter((_, i) => i !== idx);
                          setField(field.key, nextArr.length > 0 ? nextArr : undefined);
                        }}
                        className="absolute right-1 top-1 rounded bg-black/75 p-1 text-rose-300 hover:bg-rose-600 hover:text-white cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                loading={uploadingKey === field.key}
                onClick={() => fileInputRefs.current[field.key]?.click()}
              >
                <Upload className="h-3.5 w-3.5" />
                {field.control === 'file-array' ? 'Upload Files' : 'Upload File'}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  setPickerTarget({
                    key: field.key,
                    multiple: field.control === 'file-array',
                  })
                }
              >
                <FolderOpen className="h-3.5 w-3.5" />
                Pick from Gallery
              </Button>
            </div>
          </div>
        )}

        {field.control === 'json' && (
          <Textarea
            id={`schema-field-${field.key}`}
            rows={3}
            className="font-mono text-xs"
            value={
              effectiveVal !== undefined
                ? typeof effectiveVal === 'string'
                  ? effectiveVal
                  : JSON.stringify(effectiveVal, null, 2)
                : ''
            }
            placeholder="Enter valid JSON..."
            onChange={(e) => {
              const raw = e.target.value;
              try {
                setField(field.key, raw.trim() ? JSON.parse(raw) : undefined);
              } catch {
                setField(field.key, raw);
              }
            }}
          />
        )}

        {field.description && field.control !== 'boolean' && (
          <p className="text-[11px] leading-relaxed text-slate-400">{field.description}</p>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-3.5 w-3.5 text-violet-400" />
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Model Parameters ({parsed.fields.length})
          </span>
          {parsed.hasUnparsedComplexFields && (
            <Badge tone="amber">Has JSON fields</Badge>
          )}
        </div>
        <Button type="button" size="xs" variant="ghost" onClick={handleToggleJsonMode}>
          <Code2 className="h-3.5 w-3.5" />
          {jsonMode ? 'Visual Form' : 'Advanced JSON'}
        </Button>
      </div>

      {jsonMode || parsed.fields.length === 0 ? (
        <div className="space-y-2.5 rounded-xl border border-slate-800 bg-[#0b0e16] p-3">
          <p className="text-xs text-slate-400">
            {parsed.fields.length === 0
              ? 'This model does not expose a structured OpenAPI input schema. Edit its validated JSON payload directly:'
              : 'Validated Advanced JSON Input Editor — edits sync directly into the generation request.'}
          </p>
          <Textarea
            rows={10}
            className="font-mono text-xs leading-relaxed"
            value={jsonDraft || JSON.stringify(values, null, 2)}
            onChange={(e) => {
              setJsonDraft(e.target.value);
              setJsonError(null);
            }}
          />
          {jsonError && <p className="text-xs text-rose-400">{jsonError}</p>}
          <div className="flex justify-end">
            <Button type="button" size="sm" variant="primary" onClick={applyJsonDraft}>
              Validate &amp; Apply JSON
            </Button>
          </div>
        </div>
      ) : (
        <>
          {/* Primary fields (Prompt, Reference Images, Mask) */}
          {parsed.primaryFields.length > 0 && (
            <div className="space-y-3.5">{parsed.primaryFields.map(renderField)}</div>
          )}

          {/* Common settings */}
          {parsed.commonFields.length > 0 && (
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              {parsed.commonFields.map((field) => (
                <div
                  key={field.key}
                  className={cn(
                    (field.control === 'textarea' ||
                      field.control === 'file' ||
                      field.control === 'file-array' ||
                      field.control === 'boolean') &&
                      'sm:col-span-2',
                  )}
                >
                  {renderField(field)}
                </div>
              ))}
            </div>
          )}

          {/* Collapsible Advanced Settings */}
          {parsed.advancedFields.length > 0 && (
            <div className="rounded-xl border border-slate-800/90 bg-[#0c0f17]/70">
              <button
                type="button"
                onClick={() => setAdvancedOpen((prev) => !prev)}
                className="flex w-full items-center justify-between px-3.5 py-2.5 text-xs font-medium text-slate-300 hover:text-white cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  {advancedOpen ? (
                    <ChevronDown className="h-4 w-4 text-violet-400" />
                  ) : (
                    <ChevronRight className="h-4 w-4 text-slate-500" />
                  )}
                  Advanced Settings ({parsed.advancedFields.length})
                </span>
                <span className="text-[11px] text-slate-500">
                  {advancedOpen ? 'Hide' : 'Expand'}
                </span>
              </button>
              {advancedOpen && (
                <div className="grid grid-cols-1 gap-3.5 border-t border-slate-800/80 p-3.5 sm:grid-cols-2">
                  {parsed.advancedFields.map((field) => (
                    <div
                      key={field.key}
                      className={cn(
                        (field.control === 'textarea' ||
                          field.control === 'file' ||
                          field.control === 'file-array' ||
                          field.control === 'json') &&
                          'sm:col-span-2',
                      )}
                    >
                      {renderField(field)}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* Gallery Asset Picker Modal */}
      <Modal
        open={Boolean(pickerTarget)}
        onClose={() => setPickerTarget(null)}
        title="Select Image from Private Gallery"
        subtitle="Authorized generated outputs and reference assets stored in private R2"
        maxWidth="max-w-3xl"
      >
        {galleryAssets.filter((a) => a.mediaType === 'image').length === 0 ? (
          <p className="py-10 text-center text-sm text-slate-400">
            No images in your Gallery yet. Upload a reference image or generate one first.
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
            {galleryAssets
              .filter((a) => a.mediaType === 'image')
              .map((asset) => (
                <button
                  key={asset.id}
                  type="button"
                  onClick={() => handlePickFromGallery(asset)}
                  className="group relative overflow-hidden rounded-xl border border-slate-800 bg-[#0d111a] text-left transition-all hover:border-violet-500/70 cursor-pointer"
                >
                  <img
                    src={asset.url}
                    alt={asset.title}
                    className="aspect-square w-full object-cover transition-transform duration-200 group-hover:scale-105"
                  />
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent p-2">
                    <p className="truncate text-[11px] font-medium text-white">{asset.title}</p>
                  </div>
                  <div className="absolute right-2 top-2 rounded-full bg-violet-600/90 p-1 opacity-0 transition-opacity group-hover:opacity-100">
                    <Plus className="h-3 w-3 text-white" />
                  </div>
                </button>
              ))}
          </div>
        )}
      </Modal>
    </div>
  );
}
