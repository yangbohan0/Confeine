"use strict";
/*
 * Reading documents with Claude (Anthropic Messages API).
 *
 *   - a printed conference programme (photo or PDF) -> rows of talks in local time
 *   - a receipt, invoice, registration confirmation, itinerary or certificate -> kind, amount, date, issuer
 *
 * The server stays dependency-free (deploy/update.sh never runs npm install), so this calls the HTTP API
 * directly. Without ANTHROPIC_API_KEY the features say they are unavailable instead of failing.
 * The document is sent once for reading and is not kept by us beyond what the person saves.
 */
const API = "https://api.anthropic.com/v1/messages";
const VERSION = "2026-10-21";

const PROGRAMME_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["timezone_hint", "rows"],
  properties: {
    timezone_hint: { type: "string" },
    rows: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["date", "start", "end", "title", "speakers", "room", "session", "kind"],
        properties: {
          date: { type: "string" }, start: { type: "string" }, end: { type: "string" },
          title: { type: "string" }, speakers: { type: "string" }, room: { type: "string" }, session: { type: "string" },
          kind: { type: "string", enum: ["talk", "keynote", "panel", "poster", "workshop", "tutorial", "break", "social", "session"] },
        },
      },
    },
  },
};

const RECEIPT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["kind", "title", "issuer", "date", "amount", "currency", "sensitive"],
  properties: {
    kind: { type: "string", enum: ["registration", "invoice", "receipt", "certificate", "itinerary", "acceptance", "other"] },
    title: { type: "string" }, issuer: { type: "string" }, date: { type: "string" },
    amount: { type: "string" }, currency: { type: "string" },
    sensitive: { type: "boolean" },
  },
};

function createAi({ apiKey = process.env.ANTHROPIC_API_KEY, model = process.env.AI_MODEL || "claude-opus-5-5", fetchImpl = fetch } = {}) {
  const enabled = () => !!apiKey;

  function block(buf, mime) {
    const data = buf.toString("base64");
    if (mime === "application/pdf") return { type: "document", source: { type: "base64", media_type: "application/pdf", data } };
    return { type: "image", source: { type: "base64", media_type: mime, data } };
  }

  async function ask(buf, mime, prompt, schema, maxTokens) {
    if (!apiKey) { const e = new Error("ai_unavailable"); e.code = "ai_unavailable"; throw e; }
    const r = await fetchImpl(API, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": VERSION },
      body: JSON.stringify({
        model, max_tokens: maxTokens,
        output_config: { effort: "medium", format: { type: "json_schema", schema } },
        messages: [{ role: "user", content: [block(buf, mime), { type: "text", text: prompt }] }],
      }),
      signal: AbortSignal.timeout(240e3),
    });
    if (!r.ok) { const e = new Error("ai_failed " + r.status); e.code = r.status === 429 ? "ai_busy" : "ai_failed"; throw e; }
    const j = await r.json();
    if (j.stop_reason === "refusal" || j.stop_reason === "max_tokens") { const e = new Error("ai_" + j.stop_reason); e.code = "ai_unreadable"; throw e; }
    const text = (j.content || []).filter((b) => b.type === "text").map((b) => b.text).join("");
    try { return JSON.parse(text); } catch { const e = new Error("ai_bad_json"); e.code = "ai_unreadable"; throw e; }
  }

  // conf: { name, acronym, year, start, end } to anchor dates that the page leaves out ("Day 2", "Tue").
  function readProgramme(buf, mime, conf) {
    const prompt = [
      "This is a page (or pages) from the printed programme of an academic conference:",
      `${conf.name} (${conf.acronym} ${conf.year}), held ${conf.start} to ${conf.end}.`,
      "List every scheduled item you can read, in order. For each item give:",
      "- date as YYYY-MM-DD (resolve 'Day 1', weekday names and similar against the conference dates above)",
      "- start and end as 24-hour HH:MM in the conference's local time, as printed (end may be empty if not printed)",
      "- title exactly as printed; speakers as printed (names and affiliations, comma-separated); room and session as printed, or empty",
      "- kind: keynote, panel, poster, workshop, tutorial, break (coffee, lunch, registration), social (dinner, reception), session (a block with no single talk), otherwise talk",
      "Do not invent anything that is not on the page. Leave a field empty when it is not printed.",
      "timezone_hint: any time zone printed on the page, else empty.",
    ].join("\n");
    return ask(buf, mime, prompt, PROGRAMME_SCHEMA, 16000);
  }

  function readReceipt(buf, mime) {
    const prompt = [
      "This document belongs to an academic who attended a conference and keeps it for a reimbursement claim.",
      "Classify it: registration (registration confirmation), invoice, receipt (proof of payment), certificate (certificate of attendance or presentation),",
      "itinerary (flight, train or hotel booking), acceptance (paper or abstract acceptance letter), or other.",
      "title: a short description (e.g. 'Conference registration fee', 'Hotel, 3 nights'). issuer: who issued it.",
      "date: the document or payment date as YYYY-MM-DD, or empty. amount: the total paid as a plain number with a decimal point (e.g. 450.00), or empty.",
      "currency: ISO 4217 code (e.g. MYR, USD), or empty.",
      "sensitive: true if the document shows a full passport number, national ID number or full bank card number.",
    ].join("\n");
    return ask(buf, mime, prompt, RECEIPT_SCHEMA, 2000);
  }

  return { enabled, readProgramme, readReceipt, model };
}

module.exports = { createAi };
