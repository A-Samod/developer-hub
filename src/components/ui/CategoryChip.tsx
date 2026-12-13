import { toneBg, toneText } from '@/lib/tone';

type Props = {
  name: string;
  color: string;
};

/** Category as a soft pill tinted with its colour — Notes, Snippets and Tasks. */
export default function CategoryChip({ name, color }: Props) {
  return (
    <span
      className="inline-flex max-w-[14rem] items-center truncate rounded-full px-2 py-px text-[11px] font-medium leading-[18px]"
      style={{ color: toneText(color), background: toneBg(color) }}
    >
      {name}
    </span>
  );
}

/** Tag as a light grey pill (secondary to the category). */
export function TagChip({ name }: { name: string }) {
  return (
    <span className="inline-flex max-w-[10rem] items-center truncate rounded-full bg-[var(--color-chip)] px-2 py-px text-[11px] leading-[18px] text-[var(--color-chip-text)]">
      {name}
    </span>
  );
}
