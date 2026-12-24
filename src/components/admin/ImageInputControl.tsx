import React, { useRef, useState } from 'react';
import {
  Upload,
  Link2,
  Loader2,
  Trash2,
  AlertCircle,
  Image as ImageIcon,
  CheckCircle2,
  RefreshCw,
} from 'lucide-react';
import { isSafeImageUrl, uploadAdminImage } from '../../utils/adminApi';

interface ImageInputControlProps {
  label: string;
  value: string;
  onChange: (nextUrl: string) => void;
  adminToken: string;
  required?: boolean;
  helperText?: string;
  previewAspect?: 'square' | 'portrait' | 'wide';
  onRemove?: () => void;
  allowClear?: boolean;
}

export const ImageInputControl: React.FC<ImageInputControlProps> = ({
  label,
  value,
  onChange,
  adminToken,
  required = false,
  helperText = 'JPG, PNG, WebP, or AVIF up to 5 MB',
  previewAspect = 'portrait',
  onRemove,
  allowClear = false,
}) => {
  const [mode, setMode] = useState<'upload' | 'url'>('upload');
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadSuccess, setUploadSuccess] = useState(false);
  const [error, setError] = useState('');
  const [previewBroken, setPreviewBroken] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const aspectClass =
    previewAspect === 'wide'
      ? 'w-full h-36 sm:h-44'
      : previewAspect === 'square'
      ? 'w-24 h-24'
      : 'w-20 h-24';

  const handleFile = async (file: File | undefined | null) => {
    if (!file) return;
    setError('');
    setUploadSuccess(false);
    setIsUploading(true);
    try {
      const uploaded = await uploadAdminImage(file, adminToken);
      setPreviewBroken(false);
      onChange(uploaded.url);
      setUploadSuccess(true);
      setTimeout(() => setUploadSuccess(false), 2500);
    } catch (err: any) {
      setError(err?.message || 'Failed to upload image.');
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    handleFile(file);
  };

  const handleUrlChange = (nextVal: string) => {
    setPreviewBroken(false);
    setUploadSuccess(false);
    if (nextVal.trim() && !isSafeImageUrl(nextVal)) {
      setError('Use a valid http://, https://, or uploaded /uploads/... image URL.');
    } else {
      setError('');
    }
    onChange(nextVal);
  };

  const showPreview = Boolean(value && isSafeImageUrl(value));

  return (
    <div className="space-y-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="font-semibold text-neutral-800">{label}</label>
        <div className="inline-flex bg-neutral-100 p-0.5 rounded-lg text-[11px] font-bold">
          <button
            type="button"
            onClick={() => {
              setMode('upload');
              setError('');
            }}
            className={`px-2.5 py-1 rounded-md flex items-center gap-1 transition-all cursor-pointer ${
              mode === 'upload'
                ? 'bg-white text-neutral-950 shadow-sm'
                : 'text-neutral-500 hover:text-neutral-900'
            }`}
          >
            <Upload className="w-3 h-3" />
            <span>Upload Image</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('url');
              setError('');
            }}
            className={`px-2.5 py-1 rounded-md flex items-center gap-1 transition-all cursor-pointer ${
              mode === 'url'
                ? 'bg-white text-neutral-950 shadow-sm'
                : 'text-neutral-500 hover:text-neutral-900'
            }`}
          >
            <Link2 className="w-3 h-3" />
            <span>Image URL</span>
          </button>
        </div>
      </div>

      {/* Upload Mode */}
      {mode === 'upload' && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          onClick={() => !isUploading && fileInputRef.current?.click()}
          className={`border-2 border-dashed rounded-xl p-4 transition-colors cursor-pointer flex flex-col sm:flex-row items-center gap-4 ${
            isDragging
              ? 'border-neutral-950 bg-neutral-100'
              : 'border-neutral-200 hover:border-neutral-400 bg-neutral-50/70'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/avif"
            className="hidden"
            onChange={(e) => handleFile(e.target.files?.[0])}
          />

          <div className="w-10 h-10 rounded-xl bg-white border border-neutral-200 flex items-center justify-center text-neutral-700 shrink-0 shadow-xs">
            {isUploading ? (
              <Loader2 className="w-5 h-5 animate-spin text-neutral-950" />
            ) : (
              <Upload className="w-5 h-5" />
            )}
          </div>

          <div className="flex-1 text-center sm:text-left">
            <p className="font-semibold text-neutral-900">
              {isUploading
                ? 'Uploading image to server...'
                : 'Click to browse or drag & drop an image'}
            </p>
            <p className="text-[11px] text-neutral-500 mt-0.5">{helperText}</p>
          </div>

          {showPreview && !isUploading && (
            <span className="px-2.5 py-1 rounded-lg bg-white border border-neutral-200 text-[11px] font-semibold text-neutral-700 flex items-center gap-1 shrink-0">
              <RefreshCw className="w-3 h-3" />
              <span>Replace</span>
            </span>
          )}
        </div>
      )}

      {/* URL Mode */}
      {mode === 'url' && (
        <div className="relative">
          <input
            type="text"
            required={required}
            value={value}
            onChange={(e) => handleUrlChange(e.target.value)}
            placeholder="https://example.com/shirt.jpg or /uploads/..."
            className="w-full pl-9 pr-3 py-2.5 bg-neutral-50 border border-neutral-200 rounded-xl font-mono text-[11px] focus:outline-none focus:ring-2 focus:ring-neutral-950"
          />
          <Link2 className="w-4 h-4 text-neutral-400 absolute left-3 top-2.5" />
        </div>
      )}

      {/* Status Messages */}
      {uploadSuccess && (
        <p className="flex items-center gap-1.5 text-[11px] text-emerald-700 font-semibold">
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>Image uploaded and attached.</span>
        </p>
      )}
      {error && (
        <p className="flex items-center gap-1.5 text-[11px] text-red-600 font-medium">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{error}</span>
        </p>
      )}

      {/* Live Preview */}
      {showPreview && (
        <div
          className={`flex ${
            previewAspect === 'wide' ? 'flex-col' : 'flex-row items-center'
          } gap-3 p-2.5 rounded-xl bg-white border border-neutral-200`}
        >
          <div
            className={`${aspectClass} rounded-lg overflow-hidden bg-neutral-100 border border-neutral-200 shrink-0 flex items-center justify-center`}
          >
            {previewBroken ? (
              <div className="flex flex-col items-center gap-1 text-neutral-400 text-[10px]">
                <ImageIcon className="w-4 h-4" />
                <span>Preview failed</span>
              </div>
            ) : (
              <img
                src={value}
                alt={label}
                onError={() => setPreviewBroken(true)}
                className="w-full h-full object-cover"
              />
            )}
          </div>

          <div className="flex-1 min-w-0 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <span className="inline-block text-[10px] font-bold uppercase tracking-wider text-neutral-500">
                {value.startsWith('/uploads/') ? 'Uploaded File' : 'External URL'}
              </span>
              <p className="text-[11px] font-mono text-neutral-700 truncate">{value}</p>
            </div>
            {(allowClear || onRemove) && (
              <button
                type="button"
                onClick={() => {
                  if (onRemove) onRemove();
                  else onChange('');
                }}
                className="p-1.5 rounded-lg text-neutral-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer shrink-0"
                title="Remove image"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
