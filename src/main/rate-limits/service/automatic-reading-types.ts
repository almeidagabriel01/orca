export type AutomaticReadingAt = Partial<
  Record<
    'claude' | 'codex',
    { at: number; source: { home: string; provenance: string } | undefined }
  >
>
