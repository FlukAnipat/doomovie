import { createRequire } from "node:module";
import { mkdir, readFile, writeFile } from "node:fs/promises";

// Offline asset-generation tool only. Reuse Sharp shipped with the pinned Next
// installation; the app/build does not depend on executing this script.
const require = createRequire(import.meta.url);
const nextRequire = createRequire(require.resolve("next/package.json"));
const sharp = nextRequire("sharp");
const source = await readFile(
  new URL("../src/app/icon.svg", import.meta.url),
  "utf8",
);
if (!source.includes('rx="112"') || !source.includes("rotate(-8 256 256)")) {
  throw new Error(
    "Icon source markers changed; review the opaque/maskable variants",
  );
}
const opaque = source.replace('rx="112"', 'rx="0"');
const maskable = opaque.replace(
  "rotate(-8 256 256)",
  "translate(256 256) scale(0.84) rotate(-8) translate(-256 -256)",
);
const png = (svg, size, flatten = false) => {
  let image = sharp(Buffer.from(svg)).resize(size, size);
  if (flatten) image = image.flatten({ background: "#0b1620" });
  return image.png().toBuffer();
};
const entries = await Promise.all(
  [16, 32, 48].map(async (size) => ({
    size,
    bytes: await png(source, size),
  })),
);
const header = Buffer.alloc(6 + entries.length * 16);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(entries.length, 4);
let offset = header.length;
for (const [index, { size, bytes }] of entries.entries()) {
  const at = 6 + index * 16;
  header.writeUInt8(size, at);
  header.writeUInt8(size, at + 1);
  header.writeUInt16LE(1, at + 4);
  header.writeUInt16LE(32, at + 6);
  header.writeUInt32LE(bytes.length, at + 8);
  header.writeUInt32LE(offset, at + 12);
  offset += bytes.length;
}
const outputs = [
  [
    "../src/app/favicon.ico",
    Buffer.concat([header, ...entries.map(({ bytes }) => bytes)]),
  ],
  ["../src/app/apple-icon.png", await png(opaque, 180, true)],
  ["../public/icons/icon-192.png", await png(source, 192)],
  ["../public/icons/icon-512.png", await png(source, 512)],
  ["../public/icons/icon-maskable-512.png", await png(maskable, 512, true)],
];
if (process.argv.includes("--check")) {
  for (const [path, expected] of outputs) {
    const actual = await readFile(new URL(path, import.meta.url));
    if (!actual.equals(expected)) throw new Error(`Stale icon asset: ${path}`);
  }
  process.stdout.write("Generated icons match the source SVG\n");
} else {
  await mkdir(new URL("../public/icons/", import.meta.url), {
    recursive: true,
  });
  for (const [path, bytes] of outputs)
    await writeFile(new URL(path, import.meta.url), bytes);
  process.stdout.write(
    "Generated favicon, Apple and regular/maskable app icons\n",
  );
}
