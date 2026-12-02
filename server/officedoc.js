"use strict";
/*
 * Plain text from Word (.docx) and PowerPoint (.pptx) files, without dependencies.
 *
 * Both are ZIP archives of XML parts. We read the archive's central directory, inflate the parts we need
 * (word/document.xml, or ppt/slides/slideN.xml in order) and keep the visible text: paragraphs become lines,
 * table cells are separated by tabs. Used to pass an organizer's call for papers or brochure to the AI
 * reader, which takes PDF, images and text but not Office files.
 */
const zlib = require("node:zlib");

const MAX_PART = 30 * 1024 * 1024; // uncompressed size of one part

function entries(buf) {
  // End of central directory: signature 0x06054b50, within the last 64 KB + 22 bytes.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("not_zip");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = new Map();
  for (let n = 0; n < count && p + 46 <= buf.length; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), usize = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
    out.set(name, { method, csize, usize, local });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

function read(buf, e) {
  if (!e || e.usize > MAX_PART) return "";
  if (buf.readUInt32LE(e.local) !== 0x04034b50) return "";
  const start = e.local + 30 + buf.readUInt16LE(e.local + 26) + buf.readUInt16LE(e.local + 28);
  const data = buf.subarray(start, start + e.csize);
  if (e.method === 0) return data.toString("utf8");
  if (e.method === 8) return zlib.inflateRawSync(data, { maxOutputLength: MAX_PART }).toString("utf8");
  return "";
}

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s) => s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
  if (e[0] === "#") { const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return n ? String.fromCodePoint(n) : ""; }
  return ENT[e.toLowerCase()] ?? m;
});

function xmlText(xml) {
  return decode(xml
    .replace(/<w:tab\/>|<a:tab\/>/g, "\t")
    .replace(/<w:br[^>]*\/>|<a:br[^>]*\/>/g, "\n")
    .replace(/<\/w:p>\s*<\/w:tc>/g, "\t").replace(/<\/w:tc>/g, "\t").replace(/<\/w:tr>/g, "\n")
    .replace(/<\/w:p>|<\/a:p>/g, "\n")
    .replace(/<[^>]+>/g, ""))
    .replace(/[  ]+/g, " ").replace(/\t+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

// "docx" | "pptx" | null, from the archive's parts.
function officeKind(buf) {
  if (buf.length < 4 || buf.readUInt32LE(0) !== 0x04034b50) return null;
  try {
    const e = entries(buf);
    if (e.has("word/document.xml")) return "docx";
    if ([...e.keys()].some((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k))) return "pptx";
  } catch { /* not a readable zip */ }
  return null;
}

function officeText(buf) {
  const e = entries(buf);
  if (e.has("word/document.xml")) return xmlText(read(buf, e.get("word/document.xml")));
  const slides = [...e.keys()].filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k))
    .sort((a, b) => +a.match(/(\d+)\.xml$/)[1] - +b.match(/(\d+)\.xml$/)[1]);
  return slides.map((k, i) => "[Slide " + (i + 1) + "]\n" + xmlText(read(buf, e.get(k)))).join("\n\n").trim();
}

module.exports = { officeKind, officeText };
