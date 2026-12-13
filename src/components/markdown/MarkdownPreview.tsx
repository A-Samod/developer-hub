'use client';

import { useEffect, useState } from 'react';
import ReactMarkdown, { defaultUrlTransform } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useHub } from '@/lib/hub/HubProvider';
import CodeBlock from './CodeBlock';

/** Stable link to an uploaded file: `attachment:<id>` (signed URLs expire after an hour). */
export const ATTACHMENT_SCHEME = 'attachment:';

function urlTransform(url: string) {
  return url.startsWith(ATTACHMENT_SCHEME) ? url : defaultUrlTransform(url);
}

// Signed URLs are valid for 60 min; reuse them for 50.
const urlCache = new Map<string, { url: string; at: number }>();
const CACHE_MS = 50 * 60 * 1000;

function useAttachmentUrl(ref: string | undefined) {
  const hub = useHub();
  const id = ref?.startsWith(ATTACHMENT_SCHEME) ? ref.slice(ATTACHMENT_SCHEME.length) : null;
  const attachment = id ? hub.allState.attachments.find((a) => a.id === id) : undefined;
  const cached = id ? urlCache.get(id) : undefined;
  const fresh = cached && Date.now() - cached.at < CACHE_MS ? cached.url : null;
  const [url, setUrl] = useState<string | null>(fresh);
  const [fetchFailed, setFetchFailed] = useState(false);

  useEffect(() => {
    if (!id || !attachment) return;
    const hit = urlCache.get(id);
    if (hit && Date.now() - hit.at < CACHE_MS) {
      setUrl(hit.url);
      return;
    }
    let cancelled = false;
    hub
      .attachmentUrl(attachment)
      .then((u) => {
        urlCache.set(id, { url: u, at: Date.now() });
        if (!cancelled) setUrl(u);
      })
      .catch(() => !cancelled && setFetchFailed(true));
    return () => {
      cancelled = true;
    };
  }, [hub, id, attachment]);

  const failed = fetchFailed || (!!id && !attachment && !hub.loading);
  return { url: id ? url : (ref ?? null), failed };
}

function MarkdownImage({ src, alt }: { src?: string; alt?: string }) {
  const { url, failed } = useAttachmentUrl(src);
  if (failed) return <span className="text-xs text-[var(--color-muted)]">[image unavailable: {alt || 'deleted file'}]</span>;
  if (!url) return <span className="inline-block h-24 w-40 animate-pulse rounded-md bg-[var(--color-surface)]" aria-label={alt} />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt={alt ?? ''} loading="lazy" />;
}

export default function MarkdownPreview({ content }: { content: string }) {
  return (
    <div className="prose-md">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        urlTransform={urlTransform}
        components={{
          img({ src, alt }) {
            return <MarkdownImage src={typeof src === 'string' ? src : undefined} alt={alt} />;
          },
          a({ href, children, ...props }) {
            if (href?.startsWith(ATTACHMENT_SCHEME)) return <AttachmentLink href={href}>{children}</AttachmentLink>;
            const external = href?.startsWith('http://') || href?.startsWith('https://');
            return (
              <a
                href={href}
                className="text-[var(--color-accent)] underline underline-offset-2 hover:opacity-80"
                {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                {...props}
              >
                {children}
              </a>
            );
          },
          code({ className, children, ...props }) {
            const match = /language-(\w+)/.exec(className || '');
            const code = String(children).replace(/\n$/, '');
            const isBlock = Boolean(match) || code.includes('\n');
            if (isBlock) {
              return <CodeBlock code={code} language={match?.[1] || 'text'} />;
            }
            return (
              <code className={className} {...props}>
                {children}
              </code>
            );
          },
          pre({ children }) {
            return <>{children}</>;
          },
        }}
      >
        {content || '_Nothing to preview yet._'}
      </ReactMarkdown>
    </div>
  );
}

function AttachmentLink({ href, children }: { href: string; children: React.ReactNode }) {
  const { url, failed } = useAttachmentUrl(href);
  if (failed) return <span className="text-[var(--color-muted)] line-through">{children}</span>;
  return (
    <a
      href={url ?? '#'}
      target="_blank"
      rel="noopener noreferrer"
      className="text-[var(--color-accent)] underline underline-offset-2 hover:opacity-80"
      onClick={(e) => !url && e.preventDefault()}
    >
      {children}
    </a>
  );
}
