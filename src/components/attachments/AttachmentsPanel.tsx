'use client';

import { useEffect, useRef, useState } from 'react';
import { confirmToast } from '@/lib/confirm';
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
    return <img src={url} alt="" className="h-7 w-7 shrink-0 rounded-md object-cover" />;
  }
  const ext = attachment.file_name.split('.').pop()?.slice(0, 4).toUpperCase() ?? 'FILE';
  return (
    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[var(--color-chip)] font-mono text-[10px] text-[var(--color-chip-text)]">
      {ext}
    </span>
  );
}

/**
 * Files on a task or note: drag & drop, paste a screenshot (also while writing
 * the description) or pick. Stored privately; opened with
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

  // Paste images/files anywhere on the page, including while writing in the
  // Markdown editor (a text field can't take a file anyway). Plain-text pastes
  // into single-line inputs are left alone.
  useEffect(() => {
    function onPaste(e: ClipboardEvent) {
      const target = e.target as HTMLElement | null;
      const pasted = Array.from(e.clipboardData?.files ?? []);
      if (!pasted.length) return;
      if (target?.tagName === 'INPUT' && !rootRef.current?.contains(target)) return;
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
      // Stable reference; the Markdown preview swaps in a fresh signed URL.
      const ref = `attachment:${att.id}`;
      const label = att.file_name.replace(/[[\]]/g, '');
      const md = att.mime_type?.startsWith('image/') ? `![${label}](${ref})` : `[${label}](${ref})`;
      await navigator.clipboard.writeText(md);
      toastSuccess('Markdown link copied — paste it into the description');
    } catch {
      toastError('Could not copy');
    }
  }

  async function remove(id: string, name: string) {
    const ok = await confirmToast({
      danger: true,
      title: `Delete “${name}”?`,
      message: 'The file is removed from storage. This cannot be undone.',
      confirmLabel: 'Delete file',
    });
    if (!ok) return;
    try {
      await hub.deleteAttachment(id);
      toastSuccess('File deleted');
    } catch (e) {
      toastError(e instanceof Error ? e.message : 'Could not delete file');
    }
  }

  return (
    <div
      ref={rootRef}
      className={`rounded-lg transition ${dragging ? 'bg-[var(--color-accent-soft)] outline-2 outline-dashed outline-[var(--color-accent)]' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        void upload(e.dataTransfer.files);
      }}
    >
      <div className="mb-2 flex items-center justify-between gap-2 text-[13px]">
        <span className="font-semibold">Attachments</span>
        <button type="button" className="btn-dashed" onClick={() => inputRef.current?.click()}>
          + Attach or drop files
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


      {files.length > 0 && (
        <ul className="overflow-hidden rounded-lg border border-[var(--color-border)]">
          {files.map((f) => (
            <li key={f.id} className="group flex items-center gap-2.5 border-b border-[#eef0f3] px-3 py-2 text-[13px] last:border-b-0 dark:border-[var(--color-border)]">
              <Thumb attachment={f} />
              <button type="button" className="min-w-0 flex-1 truncate text-left hover:underline" onClick={() => void open(f)} title="Open">
                {f.file_name}
              </button>
              <span className="shrink-0 text-xs text-[var(--color-muted)]">{formatBytes(f.size_bytes)}</span>
              <span className="flex shrink-0 items-center gap-0.5 sm:opacity-0 sm:transition sm:group-hover:opacity-100 sm:focus-within:opacity-100">
                <button type="button" className="btn-ghost btn-sm px-1.5" title="Copy Markdown link" aria-label={`Copy link to ${f.file_name}`} onClick={() => void copyMarkdown(f)}>
                  ⎘
                </button>
                <button
                  type="button"
                  className="btn-ghost btn-sm px-1.5 hover:!text-[var(--color-danger)]"
                  title="Delete"
                  aria-label={`Delete ${f.file_name}`}
                  onClick={() => void remove(f.id, f.file_name)}
                >
                  ✕
                </button>
              </span>
              <button type="button" className="btn-ghost btn-sm shrink-0 px-1.5" aria-label={`Download ${f.file_name}`} title="Download" onClick={() => void open(f, true)}>
                ↓
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-1.5 text-xs text-[var(--color-muted)]">
        {uploading > 0
          ? `Uploading ${uploading} file${uploading === 1 ? '' : 's'}…`
          : files.length
            ? 'Private storage · drop or paste to add more · max 25 MB'
            : 'Drop files here or paste a screenshot · private · max 25 MB'}
      </p>
    </div>
  );
}
