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

function conferenceSchema(fields) {
  const S = { type: "string" };
  const dl = ["submission_open", "abstract", "paper", "notification", "camera_ready", "registration"];
  const subs = [""].concat(...fields.map((f) => f.subs.map((s) => s.id)));
  return {
    type: "object",
    additionalProperties: false,
    required: ["acronym", "name", "organizer", "field", "sub", "start", "end", "city", "country", "venue", "mode", "deadlines", "deadline_utc_offset", "link", "cfp_link", "reg_link",
      "about", "fees", "talks", "timezone", "unsure", "summary"],
    properties: {
      acronym: S, name: S, organizer: S,
      field: { type: "string", enum: fields.map((f) => f.id) }, sub: { type: "string", enum: [...new Set(subs)] },
      start: S, end: S, city: S, country: S, venue: S,
      mode: { type: "string", enum: ["in-person", "hybrid", "online"] },
      deadlines: { type: "object", additionalProperties: false, required: dl, properties: Object.fromEntries(dl.map((k) => [k, S])) },
      deadline_utc_offset: S,
      link: S, cfp_link: S, reg_link: S, about: S,
      fees: {
        type: "object", additionalProperties: false, required: ["currency", "items"],
        properties: {
          currency: S,
          items: { type: "array", items: { type: "object", additionalProperties: false, required: ["label", "amount", "applies_to"],
            properties: { label: S, amount: S, applies_to: { type: "string", enum: ["", "local", "intl", "student", "member", "attendee"] } } } },
        },
      },
      talks: PROGRAMME_SCHEMA.properties.rows,
      timezone: S,
      unsure: { type: "array", items: S },
      summary: S,
    },
  };
}

function createAi({ apiKey = process.env.ANTHROPIC_API_KEY, model = process.env.AI_MODEL || "claude-opus-5-5", fetchImpl = fetch } = {}) {
  const enabled = () => !!apiKey;

  function block(buf, mime) {
    const data = buf.toString("base64");
    if (mime === "application/pdf") return { type: "document", source: { type: "base64", media_type: "application/pdf", data } };
    return { type: "image", source: { type: "base64", media_type: mime, data } };
  }

  async function ask(buf, mime, prompt, schema, maxTokens) { return askWith([block(buf, mime)], prompt, schema, maxTokens); }
  // content: ready-made content blocks (documents, images, text), followed by the instructions.
  async function askWith(content, prompt, schema, maxTokens, timeoutMs = 240e3) {
    if (!apiKey) { const e = new Error("ai_unavailable"); e.code = "ai_unavailable"; throw e; }
    const r = await fetchImpl(API, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": VERSION, "anthropic-beta": "server-side-fallback-2026-07-01" },
      body: JSON.stringify({
        model, max_tokens: maxTokens,
        fallbacks: "default", // if the model declines, the API retries on a suitable fallback model within the same call
        output_config: { effort: "medium", format: { type: "json_schema", schema } },
        messages: [{ role: "user", content: [...content, { type: "text", text: prompt }] }],
      }),
      signal: AbortSignal.timeout(timeoutMs),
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

  /*
   * An organizer's documents (call for papers, brochure, programme, web pages) -> a draft listing.
   * docs: [{ kind: "pdf"|"image"|"text", name, buf?, mime?, text? }]; ctx: { today, fields: [{ id, en, subs: [{ id, en }] }] }
   */
  function readConference(docs, ctx) {
    const content = [];
    for (const d of docs) {
      if (d.kind === "text") content.push({ type: "document", source: { type: "text", media_type: "text/plain", data: d.text }, title: d.name });
      else content.push(block(d.buf, d.mime));
    }
    const fields = ctx.fields.map((f) => `${f.id}: ${f.en} (${f.subs.map((s) => s.id + " " + s.en).join("; ")})`).join("\n");
    const prompt = [
      "The documents above were provided by the organizer of an academic conference (for example the call for papers, a brochure or poster,",
      "the programme, or pages of the official website). Prepare the conference's listing for an academic conference directory.",
      `Today is ${ctx.today}. Use only what the documents say. Leave a field empty when the documents do not give it; never guess dates, links or fees.`,
      "If the documents cover several editions, describe the next upcoming edition.",
      "- acronym: as printed, without the year (e.g. ICMET). If none is printed, form one from the initials of the name and list 'acronym' in unsure.",
      "- name: the full official name without the edition number or year. organizer: the organizing institution(s) or society, as printed.",
      "- field and sub: the best match from this list (field id, then sub-field id within it, or empty sub):",
      fields,
      "- start and end: the conference days as YYYY-MM-DD. city, and country as an ISO 3166-1 alpha-2 code. venue: the building or campus, as printed.",
      "- mode: in-person, hybrid or online.",
      "- deadlines (YYYY-MM-DD, or YYYY-MM-DD HH:MM in 24-hour time when the documents give a time, or empty), kept apart from the conference days:",
      "  submission_open (when submissions open), abstract, paper (full paper),",
      "  notification (of acceptance), camera_ready (final version), registration (registration or early-bird registration closes).",
      "- deadline_utc_offset: the time zone the documents state for the deadlines, as a UTC offset on those dates (e.g. +08:00; CET is +01:00,",
      "  CEST +02:00), 'AoE' for Anywhere on Earth, or empty when no time zone is stated. Never guess it from the venue.",
      "- link: the official conference website. cfp_link: the call-for-papers page. reg_link: the registration page. Only full http(s) addresses that appear in the documents.",
      "- about: a formal overview for scholars in two or three short paragraphs, written in the documents' language (English if mixed):",
      "  the aims, main themes and who should attend. Then, if given, a list of topics with each line starting with '- ',",
      "  and a line 'Keynote speakers: Name (Institution), Name (Institution)'. Plain text only, no markdown headings, at most 2500 characters.",
      "  Do not include dates, fees or links in the overview; they have their own fields.",
      "- fees: registration rates as published. currency: ISO 4217 code. Each item: label as printed (e.g. 'International presenter, early bird'),",
      "  amount as a plain number, applies_to one of: '' (everyone), local (participants based in the host country), intl (international),",
      "  student, member (host institution or society members), attendee (attending without presenting). Use one currency; skip rates in others.",
      "- talks: only if a detailed programme with times is included. Each item: date YYYY-MM-DD, start and end 24-hour HH:MM local time,",
      "  title and speakers as printed, room and session as printed or empty, kind (keynote, panel, poster, workshop, tutorial,",
      "  break for coffee/lunch/registration, social for dinners and receptions, session for a block without a single talk, otherwise talk).",
      "- timezone: an IANA time zone for the venue (e.g. Asia/Kuala_Lumpur) or empty for online conferences.",
      "- unsure: the names of fields you filled in but could not read clearly or had to infer (from: acronym, name, organizer, field, start, end, city,",
      "  country, venue, mode, deadlines, link, cfp_link, reg_link, fees, talks).",
      "- summary: one sentence describing which documents were read and what they contained, in English.",
    ].join("\n");
    return askWith(content, prompt, conferenceSchema(ctx.fields), 32000, 300e3);
  }

  return { enabled, readProgramme, readReceipt, readConference, model };
}

module.exports = { createAi };
