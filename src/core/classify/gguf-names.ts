/** Pure GGUF file-name predicates on POSIX repo relpaths. No filesystem access. */

function baseName(relpath: string): string {
  const i = relpath.lastIndexOf('/');
  return i >= 0 ? relpath.slice(i + 1) : relpath;
}

export function isGguf(relpath: string): boolean {
  return baseName(relpath).toLowerCase().endsWith('.gguf');
}

export function isMmproj(relpath: string): boolean {
  return isGguf(relpath) && baseName(relpath).toLowerCase().includes('mmproj');
}

const SHARD_RE = /^(.*)-(\d{5})-of-(\d{5})$/s;

export function shardInfo(relpath: string): { base: string; index: number; total: number } | null {
  if (!isGguf(relpath)) return null;
  const m = SHARD_RE.exec(baseName(relpath).slice(0, -5));
  if (!m) return null;
  return { base: m[1] ?? '', index: Number(m[2]), total: Number(m[3]) };
}

export function isShard(relpath: string): boolean {
  return shardInfo(relpath) !== null;
}

const DRAFT_DIR_TOKEN = /^(?:mtp|drafts?|drafters?|dflash\d*|dspark\d*|eagle\d*|speculative)$/i;
const DRAFT_FILE_TOKEN = /^(?:draft|drafter|dflash\d*|dspark\d*|eagle\d*)$/i;
const MTP_TOKEN = /^mtp$/i;

function splitTokens(s: string): string[] {
  return s.split(/[-_.\s]+/).filter(Boolean);
}

/** True when `relpath`'s basename carries an `MTP` token (e.g. `Qwen3.5-35B-MTP-BF16.gguf`). */
export function hasMtpToken(relpath: string): boolean {
  return splitTokens(ggufStem(relpath)).some((t) => MTP_TOKEN.test(t));
}

/**
 * True when `relpath` is unambiguously a separate draft / speculative-decoding GGUF:
 * - inside a draft / MTP / drafter folder (`MTP/`, `mtp/`, `MTP-BF16/`, `draft/`, `drafter/`, `DFlash/`, `DSpark/`, `EAGLE3/`, ...)
 * - starts with `mtp-` / `mtp_` / `mtp.` or has exact stem `mtp` (`MTP.gguf`)
 * - carries an explicit draft/drafter token (`draft`, `drafter`, `dflash`, `dspark`, `eagle`/`eagle2`/`eagle3`) in its filename
 *
 * A mid-name `-MTP-` token (e.g. `Qwen3.8-35B-A3B-MTP-Q4_K_M.gguf`) is resolved with repo context in `classify.ts`,
 * because some repos embed MTP layers inside every main quant.
 */
export function isDraft(relpath: string): boolean {
  const parts = relpath.split('/');
  if (parts.slice(0, -1).some((dir) => splitTokens(dir).some((t) => DRAFT_DIR_TOKEN.test(t)))) return true;
  const tokens = splitTokens(ggufStem(relpath));
  if (tokens.length > 0 && MTP_TOKEN.test(tokens[0]!)) return true;
  return tokens.some((t) => DRAFT_FILE_TOKEN.test(t));
}

/** Basename minus a case-insensitive ".gguf"; otherwise the basename. */
export function ggufStem(relpath: string): string {
  const b = baseName(relpath);
  return b.toLowerCase().endsWith('.gguf') ? b.slice(0, -5) : b;
}

/** Quantization bit width from the file name; null when none is recognised. */
export function quantBits(relpath: string): number | null {
  const stem = ggufStem(relpath);
  if (/(?:^|[-._])(BF16|F16|F32)$/i.test(stem)) return 16;
  const m = /(?:^|[-._])(?:UD-|CD-)?(?:IQ|Q|TQ)(\d)/i.exec(stem);
  return m ? Number(m[1]) : null;
}

/**
 * The hfu grouping label of `relpath` among `weightRelpaths` (the repo's non-mmproj,
 * non-draft GGUF relpaths, which must include relpath). Shards of one quant share a label.
 */
export function quantLabel(relpath: string, weightRelpaths: readonly string[]): string {
  const stemOf = (p: string): string => shardInfo(p)?.base ?? ggufStem(p);
  const stems = weightRelpaths.map(stemOf);
  let lcp = stems[0] ?? '';
  for (const s of stems) {
    let i = 0;
    while (i < lcp.length && i < s.length && lcp.charCodeAt(i) === s.charCodeAt(i)) i++;
    lcp = lcp.slice(0, i);
  }
  const cut = Math.max(lcp.lastIndexOf('-'), lcp.lastIndexOf('.'));
  const prefix = cut >= 0 ? lcp.slice(0, cut + 1) : '';
  const own = stemOf(relpath);
  return own.slice(prefix.length).replace(/^[-._]+/, '') || own;
}
