"use strict";
const { test } = require("node:test");
const assert = require("node:assert");
const { readPage, parseRun, findDates, extractEdition, editionLinks, nextYearUrls } = require("../server/tracker/extract.js");

const page = (html, url = "https://example.org/") => readPage(html, url);

test("parses the common ways sites write a date range", () => {
  assert.deepEqual(parseRun("July 30 – August 3, ", 2027), { start: "2027-07-30", end: "2027-08-03" });
  assert.deepEqual(parseRun("30 July - 3 August ", 2027), { start: "2027-07-30", end: "2027-08-03" });
  assert.deepEqual(parseRun("30-31 March ", 2027), { start: "2027-03-30", end: "2027-03-31" });
  assert.deepEqual(parseRun("Sept. 9–11, ", 2027), { start: "2027-09-09", end: "2027-09-11" });
  assert.deepEqual(parseRun("Monday 12th to Friday 16th July ", 2027), { start: "2027-07-12", end: "2027-07-16" });
  assert.deepEqual(parseRun("December 30 - January 2, ", 2027), { start: "2026-12-30", end: "2027-01-02" });
  assert.equal(parseRun("February 30, ", 2027), null);
});

test("finds the meeting dates and ignores deadlines", () => {
  const p = page(`<html><head><title>EGU General Assembly 2027</title></head><body>
    <h1>EGU General Assembly 2027</h1>
    <p>The EGU General Assembly 2027 will take place in Vienna, Austria from 25 to 30 April 2027.</p>
    <p>Abstract submission deadline: 10 January 2027, 13:00 CET</p>
    <p>Early registration closes 15 March 2027.</p></body></html>`);
  const r = extractEdition(p, 2027, { names: ["EGU"] });
  assert.equal(r.start, "2027-04-25");
  assert.equal(r.end, "2027-04-30");
  assert.equal(r.city, "Vienna");
  assert.equal(r.country, "AT");
  assert.ok(r.confidence >= 0.7, "confident: " + r.confidence);
});

test("US style headline with venue", () => {
  const p = page(`<title>AOM 2027 Annual Meeting</title><div class="hero">AOM 2027 · July 30 – August 3, 2027 · Austria Center Vienna</div>
    <p>Submission deadline: January 12, 2027</p>`);
  const r = extractEdition(p, 2027, { names: ["AOM", "Academy of Management"] });
  assert.deepEqual([r.start, r.end, r.city], ["2027-07-30", "2027-08-03", "Vienna"]);
});

test("ISO and Chinese date formats", () => {
  let r = extractEdition(page("<p>Conference dates: 2027-06-09 to 2027-06-12, Kuala Lumpur</p>"), 2027);
  assert.deepEqual([r.start, r.end, r.country], ["2027-06-09", "2027-06-12", "MY"]);
  r = extractEdition(page("<p>会议时间：2027年8月25日-28日，地点：Shanghai</p>"), 2027);
  assert.deepEqual([r.start, r.end, r.country], ["2027-08-25", "2027-08-28", "CN"]);
});

test("returns nothing when the year is not announced", () => {
  assert.equal(extractEdition(page("<p>See you in 2027! Dates to be announced.</p>"), 2027), null);
});

test("hybrid and online events", () => {
  const r = extractEdition(page("<p>ICIS 2027 is a hybrid conference, December 12-15, 2027, Orlando</p>"), 2027, { names: ["ICIS"] });
  assert.equal(r.mode, "hybrid");
  const o = extractEdition(page("<p>This virtual conference runs 30-31 March 2027.</p>"), 2027);
  assert.equal(o.mode, "online");
});

test("finds links to the next edition and guesses next-year addresses", () => {
  const p = page(`<a href="/meetings/2027/">Annual Meeting 2027</a><a href="/about">About</a><a href="https://other.org/2027.pdf">PDF</a>`, "https://society.org/");
  assert.deepEqual(editionLinks(p, 2027, ["SOC"]), ["https://society.org/meetings/2027/"]);
  assert.deepEqual(nextYearUrls("https://2026.aclweb.org/", 2026, 2027), ["https://2027.aclweb.org/"]);
  assert.ok(nextYearUrls("http://www.icccn.org/ICCCN26/", 2026, 2027).includes("http://www.icccn.org/ICCCN27/"));
});

test("scores repeated mentions above one-off ones", () => {
  const d = findDates("Join us March 3-5, 2027 in Rome. Registration opens March 1, 2027. Conference: March 3-5, 2027.", 2027, {});
  assert.equal(d[0].start, "2027-03-03");
  assert.equal(d[0].end, "2027-03-05");
});
