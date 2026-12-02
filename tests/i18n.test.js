// Interface translations (assets/i18n/*.json): valid catalogues, one for every language in the picker,
// and every {placeholder} kept, so a translated sentence never loses a name or a number.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { extract, catalogues, holes } = require("../scripts/i18n.js");

const core = fs.readFileSync(path.join(__dirname, "..", "assets", "core.js"), "utf8");
const codes = [...core.matchAll(/\{ code: "([\w-]+)", name:/g)].map((m) => m[1]);

test("every language in the picker has a catalogue", () => {
  assert.ok(codes.length >= 10, "language list found in core.js");
  const have = new Set(catalogues().map((c) => c.code));
  for (const c of codes) if (c !== "en" && c !== "zh") assert.ok(have.has(c), "missing assets/i18n/" + c + ".json");
});

test("translations keep placeholders and cover the interface", () => {
  const src = extract();
  assert.ok(src.size > 1000, "strings extracted from the code");
  for (const c of catalogues()) {
    assert.strictEqual(c.json.language, c.code);
    let have = 0;
    for (const [en, t] of Object.entries(c.strings)) {
      assert.strictEqual(typeof t, "string", c.code + ": " + en);
      assert.ok(t.trim(), c.code + ": empty translation for " + JSON.stringify(en));
      assert.strictEqual(holes(t), holes(en), c.code + ": placeholders in " + JSON.stringify(en));
      if (src.has(en)) have++;
    }
    // New strings fall back to English until translated (node scripts/i18n.js missing <code>); keep that gap small.
    assert.ok(have / src.size > 0.9, c.code + " covers " + have + "/" + src.size);
  }
});
