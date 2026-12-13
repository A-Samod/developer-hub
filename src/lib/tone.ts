/** Readable text colour for a user-picked colour (works in light and dark). */
export function toneText(color: string): string {
  return `color-mix(in srgb, ${color} 72%, var(--color-ink))`;
}

/** Soft tinted background for a user-picked colour. */
export function toneBg(color: string): string {
  return `color-mix(in srgb, ${color} 14%, var(--color-panel))`;
}
