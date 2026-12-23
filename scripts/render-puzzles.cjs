#!/usr/bin/env node
"use strict";
// Copy QC-passed crossword JSON from data/puzzles/ into the published site.
// Additional puzzles drop in by adding files and one catalog entry; no page rewrite.
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const srcDir = path.join(root, "data/puzzles");
const destDir = path.join(root, "site/data/puzzles");
const check = process.argv.includes("--check");

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function listSourceFiles() {
  if (!fs.existsSync(srcDir)) throw Error("Missing data/puzzles");
  return fs.readdirSync(srcDir).filter(name => name.endsWith(".json")).sort();
}

function validateCatalog(catalog) {
  if (!catalog || catalog.sectionTitle !== "Learn the Bible Through Puzzles") {
    throw Error("Puzzle catalog must keep the section title Learn the Bible Through Puzzles");
  }
  if (!Array.isArray(catalog.puzzles) || catalog.puzzles.length < 1) {
    throw Error("Puzzle catalog needs at least one puzzle");
  }
  const ids = new Set();
  for (const item of catalog.puzzles) {
    if (!item.puzzle_id || ids.has(item.puzzle_id)) throw Error("Duplicate or missing puzzle_id");
    ids.add(item.puzzle_id);
    for (const key of ["title", "book", "section", "scripture_references", "puzzleFile", "answerKeyFile"]) {
      if (typeof item[key] !== "string" || !item[key].trim()) throw Error("Catalog entry missing " + key);
    }
    if (!/^[a-z0-9.-]+\.json$/.test(item.puzzleFile) || !/^[a-z0-9.-]+\.json$/.test(item.answerKeyFile)) {
      throw Error("Puzzle files must be simple JSON names: " + item.puzzle_id);
    }
    const puzzle = readJson(path.join(srcDir, item.puzzleFile));
    const key = readJson(path.join(srcDir, item.answerKeyFile));
    if (puzzle.puzzle_id !== item.puzzle_id || key.puzzle_id !== item.puzzle_id) {
      throw Error("Catalog puzzle_id does not match JSON: " + item.puzzle_id);
    }
    if (puzzle.title !== item.title) throw Error("Catalog title must match puzzle JSON: " + item.puzzle_id);
    if (!Array.isArray(puzzle.entries) || puzzle.entries.length < 1) throw Error("Puzzle has no entries: " + item.puzzle_id);
    if (!key.passage || !Array.isArray(key.passage.verses) || key.passage.verses.length < 1) {
      throw Error("Answer key missing passage: " + item.puzzle_id);
    }
    const verses = Object.fromEntries(key.passage.verses.map(v => [v.verse_id, v.exact_text]));
    for (const entry of puzzle.entries) {
      if (!entry.clue_text || !entry.blanked_verse || !entry.reference || !entry.answer) {
        throw Error("Incomplete clue in " + item.puzzle_id);
      }
      if (!entry.clue_text.includes(entry.blanked_verse) || !entry.clue_text.includes(entry.reference)) {
        throw Error("Clue text must keep the blanked verse and full reference: " + entry.entry_id);
      }
      if (entry.question && !entry.clue_text.startsWith(entry.question)) {
        throw Error("Question clue must open with its question: " + entry.entry_id);
      }
      const verse = verses[entry.verse_id];
      if (!verse || verse !== entry.exact_text) {
        throw Error("Clue scripture does not match the passage: " + entry.entry_id);
      }
      if (verse.slice(entry.char_start, entry.char_end).toLowerCase() !== String(entry.original_word).toLowerCase()) {
        throw Error("Blanked word does not match the verse: " + entry.entry_id);
      }
    }
  }
  if (catalog.featuredPuzzleId && !ids.has(catalog.featuredPuzzleId)) {
    throw Error("featuredPuzzleId is not in the catalog");
  }
}

function copyFiles(files) {
  fs.mkdirSync(destDir, { recursive: true });
  const destExisting = fs.existsSync(destDir) ? fs.readdirSync(destDir).filter(n => n.endsWith(".json")) : [];
  for (const name of destExisting) {
    if (!files.includes(name)) {
      if (check) throw Error("Published puzzle data is stale: extra " + name);
      fs.unlinkSync(path.join(destDir, name));
    }
  }
  for (const name of files) {
    const src = path.join(srcDir, name);
    const dest = path.join(destDir, name);
    const body = fs.readFileSync(src);
    if (check) {
      if (!fs.existsSync(dest) || !fs.readFileSync(dest).equals(body)) {
        throw Error("Published puzzle data is stale. Run node scripts/render-puzzles.cjs");
      }
    } else if (!fs.existsSync(dest) || !fs.readFileSync(dest).equals(body)) {
      fs.writeFileSync(dest, body);
    }
  }
}

function build() {
  const files = listSourceFiles();
  if (!files.includes("catalog.json")) throw Error("data/puzzles/catalog.json is required");
  validateCatalog(readJson(path.join(srcDir, "catalog.json")));
  copyFiles(files);
  return files.length;
}

if (require.main === module) {
  const n = build();
  console.log((check ? "PASS: " : "Copied ") + n + " puzzle data files");
}

module.exports = { build };
