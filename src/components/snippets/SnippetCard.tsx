'use client';

import Link from 'next/link';
import CodeBlock from '@/components/markdown/CodeBlock';
import CopyCodeButton from '@/components/snippets/CopyCodeButton';
import { toneBg, toneText } from '@/lib/tone';
import CategoryChip, { TagChip } from '@/components/ui/CategoryChip';
import { formatDate } from '@/lib/dates';
import RowOverflowMenu from '@/components/ui/RowOverflowMenu';
import { codePreviewLines } from '@/lib/textPreview';
import type { Category, Project, Snippet } from '@/types/models';
import { formatSnippetLanguage } from '@/types/models';

type Props = {
  snippet: Snippet;
  category?: Category;
  project?: Project;
  onToggleFavorite: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
};

export default function SnippetCard({
  snippet,
  category,
  project,
  onToggleFavorite,
  onDuplicate,
  onDelete,
}: Props) {
  const preview = codePreviewLines(snippet.code, 8);
  const languageLabel = formatSnippetLanguage(snippet.language);
  const categoryDuplicatesLanguage =
    !!category &&
    category.name.trim().toLowerCase() === languageLabel.trim().toLowerCase();
  const showCategory = !!category && !categoryDuplicatesLanguage;

  return (
    <article className="group panel flex flex-col gap-2.5 p-3.5 transition hover:border-[var(--color-border-hover)]">
      <div className="flex items-start gap-2">
        <Link href={`/snippets/${snippet.id}`} className="min-w-0 flex-1 hover:text-[var(--color-accent)]">
          <h3 className="text-[15px] font-semibold leading-[1.35]">{snippet.title}</h3>
        </Link>
        <button
          type="button"
          className={`shrink-0 text-base leading-none transition ${
            snippet.is_favorite ? 'text-[var(--color-favorite)]' : 'text-[var(--color-muted)] hover:text-[var(--color-favorite)]'
          }`}
          aria-label={snippet.is_favorite ? 'Unstar' : 'Star'}
          onClick={onToggleFavorite}
        >
          {snippet.is_favorite ? '★' : '☆'}
        </button>
        <span className="-my-1 sm:opacity-0 sm:transition sm:group-hover:opacity-100 sm:focus-within:opacity-100">
          <RowOverflowMenu
            items={[
              { label: 'Edit', href: `/snippets/${snippet.id}` },
              { label: 'Duplicate', onClick: onDuplicate },
              { label: 'Delete…', onClick: onDelete, danger: true },
            ]}
          />
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <span className="rounded-md bg-[var(--color-chip)] px-[7px] py-px text-[var(--color-chip-text)]">{languageLabel}</span>
        {project && (
          <span className="rounded-md px-[7px] py-px" style={{ color: toneText(project.color), background: toneBg(project.color) }}>
            {project.name}
          </span>
        )}
        {showCategory && category && <CategoryChip name={category.name} color={category.color} />}
        {snippet.tags.slice(0, 3).map((t) => (
          <TagChip key={t} name={t} />
        ))}
      </div>

      <Link href={`/snippets/${snippet.id}`} className="block h-[112px] overflow-hidden rounded-lg transition hover:opacity-90 [&_pre]:!m-0 [&_pre]:!text-xs">
        <CodeBlock code={preview} language={snippet.language} showCopy={false} />
      </Link>

      <div className="mt-auto flex items-center justify-between text-xs text-[var(--color-muted)]">
        <span>Updated {formatDate(snippet.updated_at)}</span>
        <CopyCodeButton code={snippet.code} label="Copy" className="btn-soft btn-sm" />
      </div>
    </article>
  );
}
