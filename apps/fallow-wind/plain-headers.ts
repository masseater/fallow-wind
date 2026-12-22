import type { Plugin } from "vite-plus";

const FILE = "_headers";
const BEACON = / https:\/\/(static\.)?cloudflareinsights\.com/gu;
const PAGE_CACHE = "  Cache-Control: public, max-age=0, must-revalidate, no-transform";

const nameOf = (line: string) => line.slice(0, line.indexOf(":")).trim();

export const rewriteHeaders = (source: string) => {
  const blocks = source
    .split(/\n(?=\/)/u)
    .map((block) => block.split("\n").filter((line) => line.trim() !== ""))
    .map(([path = "", ...lines]) => ({
      path,
      lines: lines
        .filter((line) => nameOf(line) !== "Cross-Origin-Embedder-Policy")
        .map((line) => line.replaceAll(BEACON, "")),
    }));
  const out = blocks.map(({ path, lines }) => {
    if (lines.some((line) => nameOf(line) === "Cache-Control")) {
      return [path, ...lines.map((line) => `  ! ${nameOf(line)}`), ...lines];
    }
    return [path, ...lines, PAGE_CACHE];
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
