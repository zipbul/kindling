export interface NormalizeCfg {
  trimSlash: boolean;
  lowerCase: boolean;
}

export type PathNormalizer = (path: string) => string;

export function emitTrailingSlashTrim(cfg: NormalizeCfg, outVar: string): string {
  if (!cfg.trimSlash) {
    return '';
  }
  return `if (${outVar}.length > 1 && ${outVar}.charCodeAt(${outVar}.length - 1) === 47) ${outVar} = ${outVar}.substring(0, ${outVar}.length - 1);`;
}

export function emitLowerCase(cfg: NormalizeCfg, outVar: string): string {
  if (!cfg.lowerCase) {
    return '';
  }
  // ASCII-only, length-preserving case fold. URL paths are ASCII (RFC 3986; non-ASCII
  // arrives percent-encoded per RFC 3987), so folding A-Z is correct and complete, and
  // — unlike `String.toLowerCase()`, which can change length (e.g. `İ` → 2 code units) —
  // it keeps capture offsets valid. The `test` gate skips the allocation when no A-Z.
  return `if (/[A-Z]/.test(${outVar})) ${outVar} = ${outVar}.replace(/[A-Z]/g, function (_c) { return String.fromCharCode(_c.charCodeAt(0) + 32); });`;
}

export function buildPathNormalizer(cfg: NormalizeCfg): PathNormalizer {
  const body = ['var sp = path;', emitTrailingSlashTrim(cfg, 'sp'), emitLowerCase(cfg, 'sp'), 'return sp;']
    .filter(Boolean)
    .join('\n');

  return new Function('path', body) as PathNormalizer;
}
