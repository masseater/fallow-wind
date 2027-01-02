import type { Plugin } from "vite-plus";

const FILE = "_headers";
const BEACON = / https:\/\/(static\.)?cloudflareinsights\.com/gu;
const PAGE_CACHE = "  Cache-Control: public, max-age=0, must-revalidate, no-transform";

const UNSET = "!";
const PAGE_POLICY = "Content-Security-Policy";

const nameOf = (line: string) => line.slice(0, line.indexOf(":")).trim();

const isUnset = (line: string) => line.trim().startsWith(UNSET);

const unsetNameOf = (line: string) => line.trim().slice(UNSET.length).trim();

const plainBlock = (block: string) => {
  const [path = "", ...lines] = block.split("\n").filter((line) => line.trim() !== "");
  const declared = lines
    .filter((line) => !isUnset(line) && nameOf(line) !== "Cross-Origin-Embedder-Policy")
    .map((line) => line.replaceAll(BEACON, ""));
  const cached = declared.some((line) => nameOf(line) === "Cache-Control");
  return {
    path,
    unset: lines
      .filter(isUnset)
      .map(unsetNameOf)
      .filter((name) => name !== PAGE_POLICY),
    declared: cached ? declared : [...declared, PAGE_CACHE],
  };
};

export const rewriteHeaders = (source: string) => {
  const blocks = source.split(/\n(?=\/)/u).map(plainBlock);
  const out = blocks.map(({ path, unset, declared }, index) => {
    if (index === 0) {
      return [path, ...declared];
    }
    const names = new Set([...unset, ...declared.map(nameOf)]);
    return [path, ...Array.from(names, (name) => `  ! ${name}`), ...declared];
  });
  return `${out.flat().join("\n")}\n`;
};

export const plainHeaders = (): Plugin => ({
  name: "plain-headers",
  apply: "build",
  generateBundle: {
    order: "post",
    handler(_options, bundle) {
      const file = bundle[FILE];
      if (file?.type !== "asset") {
        throw new Error("_headers がまだ作られていない");
      }
      file.source = rewriteHeaders(String(file.source));
    },
  },
});
