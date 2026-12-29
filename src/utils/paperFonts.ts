let paperFontsPromise: Promise<unknown> | null = null;

export function ensurePaperFontsLoaded(): void {
  if (paperFontsPromise) return;
  paperFontsPromise = Promise.all([
    import('@fontsource/geist-mono/latin-400.css'),
    import('@fontsource/geist-mono/latin-700.css'),
    import('@fontsource/instrument-serif/latin-400.css'),
    import('@fontsource/instrument-serif/latin-400-italic.css'),
  ]).catch(() => {
    paperFontsPromise = null;
  });
}
