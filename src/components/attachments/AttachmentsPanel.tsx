'use client';

import { useEffect, useRef, useState } from 'react';
import ConfirmBanner from '@/components/ui/ConfirmBanner';
import { useHub } from '@/lib/hub/HubProvider';
import { toastError, toastSuccess } from '@/lib/toast';
import type { Attachment } from '@/types/models';

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function Thumb({ attachment }: { attachment: Attachment }) {
  const hub = useHub();
  const [url, setUrl] = useState<string | null>(null);
  const isImage = attachment.mime_type?.startsWith('image/');
  useEffect(() => {
    if (!isImage) return;
    let active = true;
    hub
      .attachmentUrl(attachment)
      .then((u) => active && setUrl(u))
      .catch(() => undefined);
    return () => {
      active = false;
    };
    // signed URL only needs fetching once per file
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attachment.id, isImage]);
  if (isImage && url) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt="" className="h-10 w-10 shrink-0 rounded-md object-cover" />;
  }
  const ext = attachment.file_name.split('.').pop()?.slice(0, 4).toUpperCase() ?? 'FILE';
  return (
    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-[var(--color-chip)] text-[10px] font-semibold text-[var(--color-muted)]">
      {ext}
    </span>
  );
}

/**
 * Files on a task or note: drag & drop, paste (Ctrl/⌘+V while the panel has focus
 * or the page has no other focused input) or pick. Stored privately; opened with
 * short-lived signed URLs.
 */
export default function AttachmentsPanel({
  ownerType,
  ownerId,
}: {
  ownerType: Attachment['owner_type'];
  ownerId: string;
}) {
  const hub = useHub();
  const files = hub.listAttachments(ownerType, ownerId);
  const inputRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(0);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  async function upload(list: FileList | File[]) {
    const arr = Array.from(list);
    if (!arr.length) return;
    setUploading((n) => n + arr.length);
    for (const file of arr) {
      try {
        await hub.uploadAttachment(ownerType, ownerId, file);
      } catch (e) {
        toastError(e instanceof Error ? e.message : `Could not upload ${file.name}`);
      } finally {
        setUploading((n) => n - 1);
      }
    }
  }

  // Paste images/files anywhere on the page unless typing in a field.
  useEffect(() => {
    function onPaste(e: ClipboardEvent) {
      const target = e.target as HTMLElement | null;
      const inField =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) &&
        !rootRef.current?.contains(target);
      if (inField) return;
      const pasted = Array.from(e.clipboardData?.files ?? []);
      if (!pasted.length) return;
      e.preventDefault();
      void upload(pasted);
    }
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });

  async function open(att: Attachment, download = false) {
    try {
      const url = await hub.attachmentUrl(att, download);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (e) {
      toastError(e instanceof Error ? e.message : 'Could not open file');
    }
  }

  async function copyMarkdown(att: Attachment) {
    try {
      const url = await hub.attachmentUrl(att);
      const md = att.mime_type?.startsWith('image/') ? `![${att.file_name}](${url})` : `[${att.file_name}](${url})`;
      await navigator.clipboard.writeText(md);
      toastSuccess('Markdown link copied (valid for 1 hour)');
    } catch {
      toastError('Could not copy');
    }
  }

  async function remove(id: string) {
    try {
      await hub.deleteAttachment(id);
      toastSuccess('File deleted');
    } catch (e) {
      toastError(e instanceof Error ? e.message : 'Could not delete file');
    } finally {
      setConfirmId(null);
    }
  }

  return (
    <div ref={rootRef}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="label mb-0">Files{files.length ? ` · ${files.length}` : ''}</span>
        <button
          type="button"
          className="rounded-md px-1.5 py-0.5 text-sm font-medium text-[var(--color-accent)] hover:bg-[var(--color-accent-soft)]"
          onClick={() => inputRef.current?.click()}
        >
          + Add files
        </button>
        <input
          ref={inputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files) void upload(e.target.files);
            e.target.value = '';
          }}
        />
      </div>

      {confirmId && (
        <ConfirmBanner
          danger
          compact
          title="Delete this file?"
          message="The file is removed from storage. This cannot be undone."
          confirmLabel="Delete file"
          onConfirm={() => void remove(confirmId)}
          onCancel={() => setConfirmId(null)}
        />
      )}

      <div
        className={`rounded-xl border border-dashed p-2 transition ${
          dragging ? 'border-[var(--color-accent)] bg-[var(--color-accent-soft)]' : 'border-[var(--color-border)]'
        }`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          void upload(e.dataTransfer.files);
        }}
      >
        {files.length > 0 && (
          <ul className="mb-1 divide-y divide-[var(--color-border)]">
            {files.map((f) => (
              <li key={f.id} className="flex items-center gap-3 px-1 py-2">
                <Thumb attachment={f} />
                <button
                  type="button"
                  className="min-w-0 flex-1 text-left"
                  onClick={() => void open(f)}
                  title="Open"
                >
                  <span className="block truncate text-sm font-medium">{f.file_name}</span>
                  <span className="text-xs text-[var(--color-muted)]">{formatBytes(f.size_bytes)}</span>
                </button>
                <div className="flex shrink-0 gap-1">
                  <button type="button" className="btn-secondary min-h-8 px-2 py-1 text-xs" onClick={() => void copyMarkdown(f)}>
                    Copy link
                  </button>
                  <button type="button" className="btn-secondary min-h-8 px-2 py-1 text-xs" onClick={() => void open(f, true)}>
                    Download
                  </button>
                  <button
                    type="button"
                    className="btn-secondary min-h-8 px-2 py-1 text-xs text-[var(--color-danger)]"
                    onClick={() => setConfirmId(f.id)}
                    aria-label={`Delete ${f.file_name}`}
                  >
                    ✕
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="px-1 py-2 text-center text-xs text-[var(--color-muted)]">
          {uploading > 0
            ? `Uploading ${uploading} file${uploading === 1 ? '' : 's'}…`
            : 'Drop files here, paste a screenshot, or use Add files · max 25 MB'}
        </p>
      </div>
    </div>
  );
}
