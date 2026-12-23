(function () {
  "use strict";

  var DATA_ROOT = "/data/puzzles/";
  var PREFS_KEY = "web-bible-puzzle-prefs:v1";
  var catalogEl = document.getElementById("puzzle-browse");
  var featuredEl = document.getElementById("featured-puzzle");
  var switcherEl = document.getElementById("puzzle-switcher");
  var selectEl = document.getElementById("puzzle-select");
  var playEl = document.getElementById("puzzle-play");
  var completeEl = document.getElementById("puzzle-complete");
  var gridEl = document.getElementById("puzzle-grid");
  var clueListEl = document.getElementById("clue-list");
  var statusEl = document.getElementById("puzzle-status");
  var inputEl = document.getElementById("puzzle-input");
  var answerEl = document.getElementById("answer-input");
  var phoneBannerEl = document.getElementById("phone-banner");
  var state = null;
  var prefs = loadPrefs();

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }

  function loadPrefs() {
    try {
      return JSON.parse(localStorage.getItem(PREFS_KEY) || "{}") || {};
    } catch (err) {
      return {};
    }
  }

  function savePrefs() {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch (_) {}
  }

  function storageKey(puzzle) {
    return "web-bible-puzzle:" + puzzle.puzzle_id + ":v" + (puzzle.version || "1");
  }

  function loadProgress(puzzle) {
    try {
      var raw = localStorage.getItem(storageKey(puzzle));
      return raw ? JSON.parse(raw) : null;
    } catch (err) {
      return null;
    }
  }

  function saveProgress() {
    if (!state) return;
    var payload = {
      puzzle_id: state.puzzle.puzzle_id,
      puzzle_version: state.puzzle.version || "1",
      entered_letters: state.letters,
      hints_used: state.hintsUsed,
      elapsed_seconds: elapsedSeconds(),
      completion_status: state.completed ? "completed" : "in_progress",
      completed_at: state.completedAt || null,
      checks_used: state.checksUsed
    };
    try {
      localStorage.setItem(storageKey(state.puzzle), JSON.stringify(payload));
    } catch (_) {}
  }

  function elapsedSeconds() {
    if (!state) return 0;
    var extra = state.runningSince ? Math.floor((Date.now() - state.runningSince) / 1000) : 0;
    return state.elapsedBase + extra;
  }

  function formatTime(total) {
    var minutes = Math.floor(total / 60);
    var seconds = total % 60;
    return minutes + " minutes " + seconds + " seconds";
  }

  function directionName(direction) {
    return direction === "down" ? "Down" : "Across";
  }

  function clueHeading(entry) {
    return entry.clue_number + " " + directionName(entry.direction);
  }

  function parseReference(reference) {
    var match = String(reference).match(/^(.*) (\d+):(\d+)$/);
    if (!match) return { book: reference, chapter: 0, verse: 0 };
    return { book: match[1], chapter: Number(match[2]), verse: Number(match[3]) };
  }

  function verseSort(a, b) {
    var left = parseReference(a.reference);
    var right = parseReference(b.reference);
    if (left.chapter !== right.chapter) return left.chapter - right.chapter;
    if (left.verse !== right.verse) return left.verse - right.verse;
    if (a.direction !== b.direction) return a.direction === "across" ? -1 : 1;
    return a.clue_number - b.clue_number;
  }

  function orderedEntries() {
    return state.puzzle.entries.slice().sort(verseSort);
  }

  function cellKey(row, col) {
    return row + "," + col;
  }

  function isBlock(row, col) {
    return state.puzzle.grid_data.blocks[row][col] === true;
  }

  function entryCells(entry) {
    var cells = [];
    for (var i = 0; i < entry.answer.length; i += 1) {
      cells.push({
        row: entry.direction === "down" ? entry.start_row + i : entry.start_row,
        col: entry.direction === "across" ? entry.start_column + i : entry.start_column
      });
    }
    return cells;
  }

  function entriesAt(row, col) {
    return state.puzzle.entries.filter(function (entry) {
      return entryCells(entry).some(function (cell) {
        return cell.row === row && cell.col === col;
      });
    });
  }

  function currentEntry() {
    if (!state || !state.selected) return null;
    var matches = entriesAt(state.selected.row, state.selected.col);
    return matches.find(function (entry) { return entry.direction === state.direction; }) || matches[0] || null;
  }

  function letterAt(row, col) {
    return state.letters[cellKey(row, col)] || "";
  }

  function setLetter(row, col, letter) {
    var key = cellKey(row, col);
    if (letter) state.letters[key] = letter;
    else delete state.letters[key];
  }

  function solutionAt(row, col) {
    return state.key.grid_solution[row][col] || "";
  }

  function setStatus(message) {
    statusEl.textContent = message;
  }

  function wordText(entry) {
    return entryCells(entry).map(function (cell) {
      return letterAt(cell.row, cell.col) || "";
    }).join("");
  }

  function applyAutoCheck() {
    if (!prefs.autoCheck || !state) {
      if (state) state.wrong = {};
      return;
    }
    state.wrong = {};
    for (var row = 0; row < state.puzzle.grid_height; row += 1) {
      for (var col = 0; col < state.puzzle.grid_width; col += 1) {
        if (isBlock(row, col)) continue;
        if (letterAt(row, col) && letterAt(row, col) !== solutionAt(row, col)) {
          state.wrong[cellKey(row, col)] = true;
        }
      }
    }
  }

  function selectEntry(entry, focusAnswer) {
    if (!entry) return;
    state.direction = entry.direction;
    var cells = entryCells(entry);
    var target = cells.find(function (cell) { return !letterAt(cell.row, cell.col); }) || cells[0];
    state.selected = { row: target.row, col: target.col };
    renderAll();
    if (focusAnswer !== false) answerEl.focus();
  }

  function selectCell(row, col, toggle) {
    if (isBlock(row, col)) return;
    var same = state.selected && state.selected.row === row && state.selected.col === col;
    var matches = entriesAt(row, col);
    if (toggle && same && matches.length > 1) {
      state.direction = state.direction === "across" ? "down" : "across";
    } else if (!matches.some(function (entry) { return entry.direction === state.direction; })) {
      state.direction = matches[0] ? matches[0].direction : "across";
    }
    state.selected = { row: row, col: col };
    renderAll();
    answerEl.focus();
  }

  function moveSelection(dRow, dCol) {
    if (!state.selected) return;
    var row = state.selected.row + dRow;
    var col = state.selected.col + dCol;
    while (row >= 0 && col >= 0 && row < state.puzzle.grid_height && col < state.puzzle.grid_width) {
      if (!isBlock(row, col)) {
        selectCell(row, col, false);
        return;
      }
      row += dRow;
      col += dCol;
    }
  }

  function advanceInWord() {
    var entry = currentEntry();
    if (!entry || !state.selected) return;
    var cells = entryCells(entry);
    var index = cells.findIndex(function (cell) {
      return cell.row === state.selected.row && cell.col === state.selected.col;
    });
    for (var i = index + 1; i < cells.length; i += 1) {
      if (!letterAt(cells[i].row, cells[i].col)) {
        state.selected = { row: cells[i].row, col: cells[i].col };
        renderAll();
        return;
      }
    }
    if (index + 1 < cells.length) {
      state.selected = { row: cells[index + 1].row, col: cells[index + 1].col };
      renderAll();
    }
  }

  function retreatInWord() {
    var entry = currentEntry();
    if (!entry || !state.selected) return;
    if (letterAt(state.selected.row, state.selected.col)) {
      setLetter(state.selected.row, state.selected.col, "");
      applyAutoCheck();
      renderAll();
      saveProgress();
      return;
    }
    var cells = entryCells(entry);
    var index = cells.findIndex(function (cell) {
      return cell.row === state.selected.row && cell.col === state.selected.col;
    });
    if (index > 0) {
      setLetter(cells[index - 1].row, cells[index - 1].col, "");
      state.selected = { row: cells[index - 1].row, col: cells[index - 1].col };
      applyAutoCheck();
      renderAll();
      saveProgress();
    }
  }

  function afterFill() {
    applyAutoCheck();
    renderAll();
    saveProgress();
    if (isPuzzleSolved()) finishPuzzle();
  }

  function typeLetter(letter) {
    if (!state || !state.selected || state.completed) return;
    var clean = String(letter || "").toUpperCase().replace(/[^A-Z]/g, "");
    if (!clean) return;
    setLetter(state.selected.row, state.selected.col, clean.charAt(0));
    afterFill();
    if (!state.completed) advanceInWord();
  }

  function typeAnswer(value) {
    var entry = currentEntry();
    if (!entry || state.completed) return;
    var clean = String(value || "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, entry.answer.length);
    var cells = entryCells(entry);
    cells.forEach(function (cell, index) {
      setLetter(cell.row, cell.col, clean.charAt(index) || "");
    });
    var nextEmpty = cells.find(function (cell) { return !letterAt(cell.row, cell.col); }) || cells[cells.length - 1];
    state.selected = { row: nextEmpty.row, col: nextEmpty.col };
    afterFill();
    if (!state.completed && clean.length === entry.answer.length && wordCorrect(entry)) {
      setStatus(clueHeading(entry) + " matches the verse. The next clue is ready.");
      goToClue(1);
    }
  }

  function wordFilled(entry) {
    return entryCells(entry).every(function (cell) {
      return letterAt(cell.row, cell.col);
    });
  }

  function wordCorrect(entry) {
    return entryCells(entry).every(function (cell, index) {
      return letterAt(cell.row, cell.col) === entry.answer.charAt(index);
    });
  }

  function isPuzzleSolved() {
    return state.puzzle.entries.every(wordCorrect);
  }

  function markWrong(cells) {
    state.wrong = {};
    cells.forEach(function (cell) {
      if (letterAt(cell.row, cell.col) && letterAt(cell.row, cell.col) !== solutionAt(cell.row, cell.col)) {
        state.wrong[cellKey(cell.row, cell.col)] = true;
      }
    });
    renderGrid();
  }

  function checkPuzzle() {
    state.checksUsed += 1;
    var wrongCells = [];
    var empty = 0;
    for (var row = 0; row < state.puzzle.grid_height; row += 1) {
      for (var col = 0; col < state.puzzle.grid_width; col += 1) {
        if (isBlock(row, col)) continue;
        if (!letterAt(row, col)) empty += 1;
        else if (letterAt(row, col) !== solutionAt(row, col)) wrongCells.push({ row: row, col: col });
      }
    }
    markWrong(wrongCells);
    if (!wrongCells.length && !empty) {
      setStatus("Every letter matches. The passage is complete.");
      finishPuzzle();
    } else if (wrongCells.length) {
      setStatus(wrongCells.length + " letters do not match yet.");
    } else {
      setStatus("The filled letters match. " + empty + " squares are still empty.");
    }
    saveProgress();
  }

  function revealLetter() {
    if (!state.selected || state.completed) return;
    setLetter(state.selected.row, state.selected.col, solutionAt(state.selected.row, state.selected.col));
    state.revealed[cellKey(state.selected.row, state.selected.col)] = true;
    state.hintsUsed += 1;
    afterFill();
    setStatus("One letter is filled in.");
    if (!state.completed) advanceInWord();
  }

  function revealWord() {
    var entry = currentEntry();
    if (!entry || state.completed) return;
    entryCells(entry).forEach(function (cell, index) {
      setLetter(cell.row, cell.col, entry.answer.charAt(index));
      state.revealed[cellKey(cell.row, cell.col)] = true;
    });
    state.hintsUsed += 1;
    afterFill();
    setStatus(clueHeading(entry) + " is filled in.");
  }

  function restartPuzzle() {
    if (!state) return;
    if (!window.confirm("Reset this puzzle and clear the letters on this device?")) return;
    state.letters = {};
    state.revealed = {};
    state.wrong = {};
    state.hintsUsed = 0;
    state.checksUsed = 0;
    state.completed = false;
    state.completedAt = null;
    state.elapsedBase = 0;
    state.runningSince = Date.now();
    completeEl.hidden = true;
    saveProgress();
    selectEntry(orderedEntries()[0], true);
    setStatus("Puzzle reset. The first clue is ready. Type the missing word.");
  }

  function goToClue(step) {
    var list = orderedEntries();
    var current = currentEntry();
    var index = list.findIndex(function (entry) { return current && entry.entry_id === current.entry_id; });
    if (index < 0) index = 0;
    var next = list[(index + step + list.length) % list.length];
    selectEntry(next, true);
  }

  function videoIdFromUrl(url) {
    if (!url) return "";
    var match = String(url).match(/(?:youtu\.be\/|shorts\/|embed\/|v=)([A-Za-z0-9_-]{11})/);
    return match ? match[1] : String(url).split("/").pop();
  }

  function bookPageHref(book) {
    var slug = String(book || "").toLowerCase().replace(/ /g, "-");
    if (slug === "psalm") slug = "psalms";
    return "/books/" + slug + "/";
  }

  function renderActiveClue() {
    var entry = currentEntry();
    if (!entry) return;
    document.getElementById("active-clue-label").textContent = clueHeading(entry);
    document.getElementById("active-clue-ref").textContent = entry.reference;
    document.getElementById("active-clue-text").textContent = entry.clue_text;
    var nextValue = wordText(entry);
    if (answerEl.value !== nextValue) {
      var keepFocus = document.activeElement === answerEl;
      var caret = answerEl.selectionStart;
      answerEl.value = nextValue;
      if (keepFocus && typeof caret === "number") {
        var pos = Math.min(caret, nextValue.length);
        answerEl.setSelectionRange(pos, pos);
      }
    }
    answerEl.maxLength = entry.answer.length;
  }

  function renderPhoneBanner() {
    var large = state.puzzle.grid_width >= 18 || state.puzzle.grid_height >= 18;
    var phone = window.matchMedia("(max-width: 700px)").matches;
    phoneBannerEl.hidden = !(large && phone);
  }

  function renderPrefs() {
    playEl.classList.toggle("is-large-grid", !!prefs.largeGrid);
    playEl.classList.toggle("is-focus-mode", !!prefs.largeGrid);
    var largeBtn = document.getElementById("large-grid-toggle");
    var autoBtn = document.getElementById("auto-check-toggle");
    largeBtn.setAttribute("aria-pressed", prefs.largeGrid ? "true" : "false");
    largeBtn.textContent = prefs.largeGrid ? "Large Grid On" : "Large Grid";
    autoBtn.setAttribute("aria-pressed", prefs.autoCheck ? "true" : "false");
    autoBtn.textContent = prefs.autoCheck ? "Auto-Check On" : "Auto-Check";
  }

  function fittedCellSize(width, large) {
    var wrap = gridEl.parentElement;
    var styles = window.getComputedStyle(wrap);
    var available = wrap.clientWidth - parseFloat(styles.paddingLeft) - parseFloat(styles.paddingRight);
    var gap = 1;
    var border = 4;
    var preferred = large ? 40 : 28;
    var fitted = Math.floor((available - border - (width - 1) * gap) / width);
    if (fitted >= 24) return Math.min(preferred, fitted);
    return 24;
  }

  function renderGrid() {
    var width = state.puzzle.grid_width;
    var height = state.puzzle.grid_height;
    var entry = currentEntry();
    var wordKeys = {};
    if (entry) {
      entryCells(entry).forEach(function (cell) {
        wordKeys[cellKey(cell.row, cell.col)] = true;
      });
    }
    var large = !!prefs.largeGrid;
    var cellSize = fittedCellSize(width, large);
    gridEl.style.setProperty("--puzzle-cell", cellSize + "px");
    gridEl.style.gridTemplateColumns = "repeat(" + width + ", " + cellSize + "px)";
    gridEl.style.width = "";
    gridEl.innerHTML = "";
    for (var row = 0; row < height; row += 1) {
      var rowEl = document.createElement("div");
      rowEl.setAttribute("role", "row");
      for (var col = 0; col < width; col += 1) {
        var cell = document.createElement("button");
        cell.type = "button";
        cell.className = "puzzle-cell";
        cell.setAttribute("role", "gridcell");
        cell.dataset.row = String(row);
        cell.dataset.col = String(col);
        if (isBlock(row, col)) {
          cell.classList.add("is-block");
          cell.disabled = true;
          cell.tabIndex = -1;
          cell.setAttribute("aria-label", "Black square");
        } else {
          var number = state.puzzle.grid_data.numbers[row][col];
          var letter = letterAt(row, col);
          var key = cellKey(row, col);
          if (wordKeys[key]) cell.classList.add("is-word");
          if (state.selected && state.selected.row === row && state.selected.col === col) cell.classList.add("is-active");
          if (state.wrong[key]) cell.classList.add("is-wrong");
          if (state.revealed[key]) cell.classList.add("is-revealed");
          if (number) {
            cell.classList.add("has-number");
            var num = document.createElement("span");
            num.className = "puzzle-num";
            num.textContent = String(number);
            cell.appendChild(num);
          }
          if (letter) {
            var glyph = document.createElement("span");
            glyph.className = "puzzle-letter";
            glyph.textContent = letter;
            cell.appendChild(glyph);
          }
          var label = (number ? number + " " : "") + "row " + (row + 1) + ", column " + (col + 1);
          if (letter) label += ", letter " + letter;
          cell.setAttribute("aria-label", label);
        }
        rowEl.appendChild(cell);
      }
      gridEl.appendChild(rowEl);
    }
  }

  function renderClues() {
    var groups = {};
    orderedEntries().forEach(function (entry) {
      var parsed = parseReference(entry.reference);
      var chapter = parsed.book + " " + parsed.chapter;
      (groups[chapter] || (groups[chapter] = [])).push(entry);
    });
    var active = currentEntry();
    clueListEl.innerHTML = Object.keys(groups).map(function (chapter) {
      var items = groups[chapter].map(function (entry) {
        var activeClass = active && active.entry_id === entry.entry_id ? " is-active" : "";
        var solvedClass = wordCorrect(entry) ? " is-solved" : "";
        return '<button type="button" class="clue-item' + activeClass + solvedClass + '" data-entry="' + escapeHtml(entry.entry_id) + '">' +
          '<span class="clue-label">' + escapeHtml(clueHeading(entry)) + "</span>" +
          '<span class="clue-ref">' + escapeHtml(entry.reference) + "</span>" +
          '<span class="clue-verse">' + escapeHtml(entry.clue_text) + "</span>" +
          "</button>";
      }).join("");
      return '<h4 class="clue-chapter">' + escapeHtml(chapter) + "</h4>" + items;
    }).join("");
  }

  function renderAll() {
    renderPrefs();
    renderPhoneBanner();
    renderGrid();
    renderClues();
    renderActiveClue();
  }

  function highlightVerse(verse, highlights) {
    var text = verse.exact_text;
    var marks = highlights.filter(function (mark) {
      return mark && typeof mark.char_start === "number" && typeof mark.char_end === "number";
    }).sort(function (a, b) { return a.char_start - b.char_start; });
    var html = "";
    var cursor = 0;
    marks.forEach(function (mark) {
      html += escapeHtml(text.slice(cursor, mark.char_start));
      html += "<mark>" + escapeHtml(text.slice(mark.char_start, mark.char_end)) + "</mark>";
      cursor = mark.char_end;
    });
    html += escapeHtml(text.slice(cursor));
    return html;
  }

  function renderCompletion() {
    var lettersTotal = 0;
    var lettersCorrect = 0;
    for (var row = 0; row < state.puzzle.grid_height; row += 1) {
      for (var col = 0; col < state.puzzle.grid_width; col += 1) {
        if (isBlock(row, col)) continue;
        lettersTotal += 1;
        if (letterAt(row, col) === solutionAt(row, col)) lettersCorrect += 1;
      }
    }
    var wordsCorrect = state.puzzle.entries.filter(wordCorrect).length;
    document.getElementById("complete-stats").innerHTML =
      "<p>Words completed: " + wordsCorrect + " of " + state.puzzle.entries.length + "</p>" +
      "<p>Letters correct: " + lettersCorrect + " of " + lettersTotal + "</p>" +
      "<p>Hints used: " + state.hintsUsed + "</p>" +
      "<p>Checks used: " + state.checksUsed + "</p>" +
      "<p>Time on this puzzle: " + formatTime(elapsedSeconds()) + "</p>";

    var highlightsByVerse = {};
    state.key.entries.forEach(function (entry) {
      var list = highlightsByVerse[entry.verse_id] || (highlightsByVerse[entry.verse_id] = []);
      if (entry.highlight) list.push(entry.highlight);
    });
    var chapters = {};
    state.key.passage.verses.forEach(function (verse) {
      var name = verse.book + " " + verse.chapter;
      (chapters[name] || (chapters[name] = [])).push(verse);
    });
    document.getElementById("complete-passage").innerHTML = Object.keys(chapters).map(function (chapter) {
      return "<h3>" + escapeHtml(chapter) + "</h3>" + chapters[chapter].map(function (verse) {
        return '<p class="complete-verse"><sup>' + verse.verse_number + "</sup>" +
          highlightVerse(verse, highlightsByVerse[verse.verse_id] || []) + "</p>";
      }).join("");
    }).join("");

    var videoUrl = state.puzzle.youtube_video_url || (state.catalogItem && state.catalogItem.youtube_video_url) || "";
    var videoBox = document.getElementById("complete-video");
    if (videoUrl) {
      var videoId = videoIdFromUrl(videoUrl);
      document.getElementById("complete-video-label").textContent = state.puzzle.youtube_label || (state.catalogItem && state.catalogItem.youtube_label) || "WEB Bible Out Loud reading";
      document.getElementById("complete-video-link").href = videoUrl;
      document.getElementById("complete-player").innerHTML =
        '<div class="lite-yt" data-id="' + escapeHtml(videoId) + '" data-title="' + escapeHtml(state.puzzle.youtube_label || "WEB Bible Out Loud") + '">' +
        '<img src="https://i.ytimg.com/vi/' + escapeHtml(videoId) + '/hqdefault.jpg" alt="" width="480" height="360">' +
        '<button type="button" class="lite-play" aria-label="Play the matching reading here (loads YouTube)"><span aria-hidden="true">▶</span></button>' +
        "</div>" +
        '<p class="lite-note">Press play to load the video from YouTube (privacy-enhanced mode).</p>';
      videoBox.hidden = false;
    } else {
      videoBox.hidden = true;
    }

    var book = state.puzzle.book || (state.catalogItem && state.catalogItem.book) || "";
    var bookHref = bookPageHref(book);
    var knownBook = bookHref === "/books/genesis/" || bookHref === "/books/psalms/";
    var more = document.getElementById("complete-more");
    more.innerHTML = 'Continue with more World English Bible readings on <a href="/">WEB Bible Out Loud</a>' +
      (knownBook ? ', including <a href="' + escapeHtml(bookHref) + '">this book</a>' : "") +
      ' and the rest of the <a href="/books/">complete books</a>.';
    completeEl.hidden = false;
  }

  function finishPuzzle() {
    if (!state || state.completed) {
      if (state && state.completed) renderCompletion();
      return;
    }
    state.completed = true;
    state.completedAt = new Date().toISOString();
    state.elapsedBase = elapsedSeconds();
    state.runningSince = null;
    saveProgress();
    renderCompletion();
    setStatus("Puzzle complete. The full World English Bible passage is below.");
    completeEl.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function startPuzzle(puzzle, key, catalogItem, scrollToPlay) {
    var saved = loadProgress(puzzle) || {};
    state = {
      puzzle: puzzle,
      key: key,
      catalogItem: catalogItem,
      letters: saved.entered_letters || {},
      hintsUsed: saved.hints_used || 0,
      checksUsed: saved.checks_used || 0,
      elapsedBase: saved.elapsed_seconds || 0,
      runningSince: saved.completion_status === "completed" ? null : Date.now(),
      completed: saved.completion_status === "completed",
      completedAt: saved.completed_at || null,
      selected: null,
      direction: "across",
      revealed: {},
      wrong: {}
    };
    document.getElementById("play-kicker").textContent = catalogItem.label || catalogItem.title;
    document.getElementById("play-title").textContent = catalogItem.label || puzzle.title;
    document.getElementById("play-teaches").textContent = puzzle.teaches || puzzle.description || "";
    document.getElementById("play-meta").textContent =
      puzzle.scripture_references + " · " + (catalogItem.difficulty || puzzle.difficulty) + " · " + (puzzle.answer_count || puzzle.entries.length) + " words";
    document.getElementById("clues-note").textContent =
      "Clues follow " + puzzle.scripture_references + ", in verse order. Direction names are written in full.";
    document.getElementById("complete-passage-title").textContent =
      puzzle.scripture_references + ", World English Bible";
    playEl.hidden = false;
    completeEl.hidden = !state.completed;
    markCurrentPuzzle(catalogItem.puzzle_id);
    applyAutoCheck();
    selectEntry(orderedEntries()[0], false);
    if (state.completed) {
      renderCompletion();
      setStatus("You already completed this puzzle on this device. Reset to play again.");
    } else if (Object.keys(state.letters).length) {
      setStatus("Your saved progress is restored.");
    } else {
      setStatus("The first clue is ready. Type the missing word.");
    }
    if (scrollToPlay) playEl.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function progressLabel(puzzleId) {
    try {
      var raw = localStorage.getItem("web-bible-puzzle:" + puzzleId + ":v1");
      if (!raw) return "Not started";
      var saved = JSON.parse(raw);
      return saved.completion_status === "completed" ? "Completed" : "In progress";
    } catch (err) {
      return "Not started";
    }
  }

  function displayLabel(item) {
    return item.label || item.title;
  }

  function switcherLabel(item) {
    if (item.puzzle_id === "genesis-1-2-v3r2") return "Creation";
    if (item.puzzle_id === "poc-psalm-23-v1") return "Psalm 23";
    if (item.puzzle_id === "poc-1-corinthians-13-v1") return "1 Corinthians 13";
    return item.title || displayLabel(item);
  }

  function groupedPuzzles(catalog) {
    var starters = [];
    var sections = [];
    catalog.puzzles.forEach(function (item) {
      if (item.kind === "section") sections.push(item);
      else starters.push(item);
    });
    return { starters: starters, sections: sections };
  }

  function catalogCard(item) {
    return '<button type="button" class="puzzle-card" data-open-puzzle="' + escapeHtml(item.puzzle_id) + '">' +
      '<span class="puzzle-card-kicker">' + escapeHtml(item.difficulty || item.section) + "</span>" +
      "<strong>" + escapeHtml(displayLabel(item)) + "</strong>" +
      "<p>" + escapeHtml(item.scripture_references) + " · " + escapeHtml(item.book) + "</p>" +
      '<span class="puzzle-progress-tag">' + escapeHtml(progressLabel(item.puzzle_id)) + "</span>" +
      "</button>";
  }

  function markCurrentPuzzle(puzzleId) {
    if (selectEl && selectEl.value !== puzzleId) selectEl.value = puzzleId;
    if (catalogEl) {
      catalogEl.querySelectorAll(".puzzle-card").forEach(function (card) {
        if (card.getAttribute("data-open-puzzle") === puzzleId) card.setAttribute("aria-current", "true");
        else card.removeAttribute("aria-current");
      });
    }
  }

  function renderCatalog(catalog) {
    if (featuredEl) featuredEl.hidden = true;
    var groups = groupedPuzzles(catalog);
    if (selectEl) {
      selectEl.innerHTML =
        '<optgroup label="Quick Starters (Phone Friendly)">' + groups.starters.map(function (item) {
          return '<option value="' + escapeHtml(item.puzzle_id) + '">' + escapeHtml(switcherLabel(item)) + "</option>";
        }).join("") + "</optgroup>" +
        '<optgroup label="Full Bible Sections">' + groups.sections.map(function (item) {
          return '<option value="' + escapeHtml(item.puzzle_id) + '">' + escapeHtml(switcherLabel(item)) + "</option>";
        }).join("") + "</optgroup>";
    }

    catalogEl.innerHTML =
      '<div class="puzzle-browse-group"><h3>Quick Starters (Phone Friendly)</h3><div class="puzzle-card-grid">' +
      groups.starters.map(catalogCard).join("") +
      '</div></div><div class="puzzle-browse-group"><h3>Full Bible Sections</h3><div class="puzzle-card-grid">' +
      groups.sections.map(catalogCard).join("") +
      "</div></div>";
  }

  function openAdjacentPuzzle(step) {
    var catalog = window.__puzzleCatalog;
    if (!catalog || !state) return;
    var ids = catalog.puzzles.map(function (item) { return item.puzzle_id; });
    var index = ids.indexOf(state.puzzle.puzzle_id);
    if (index < 0) index = 0;
    openPuzzle(catalog, ids[(index + step + ids.length) % ids.length], false);
  }

  function openPuzzle(catalog, puzzleId, scrollToPlay) {
    var item = catalog.puzzles.find(function (entry) { return entry.puzzle_id === puzzleId; });
    if (!item) return;
    Promise.all([
      fetch(DATA_ROOT + item.puzzleFile).then(function (res) { if (!res.ok) throw new Error("puzzle"); return res.json(); }),
      fetch(DATA_ROOT + item.answerKeyFile).then(function (res) { if (!res.ok) throw new Error("key"); return res.json(); })
    ]).then(function (pair) {
      startPuzzle(pair[0], pair[1], item, !!scrollToPlay);
    }).catch(function () {
      setStatus("This puzzle could not be loaded.");
      playEl.hidden = false;
    });
  }

  function onGridClick(event) {
    var cell = event.target.closest(".puzzle-cell");
    if (!cell || cell.classList.contains("is-block")) return;
    selectCell(Number(cell.dataset.row), Number(cell.dataset.col), true);
  }

  function onKey(event) {
    if (!state || playEl.hidden) return;
    var tag = event.target && event.target.tagName;
    if (event.target === answerEl || event.target === selectEl || (switcherEl && switcherEl.contains(event.target))) {
      return;
    }
    if (tag === "BUTTON" || tag === "A" || tag === "SELECT" || tag === "TEXTAREA") return;
    if (event.target === answerEl) {
      if (event.key === "ArrowRight" || event.key === "ArrowLeft" || event.key === "ArrowDown" || event.key === "ArrowUp") return;
      return;
    }
    if (event.key === "ArrowRight") { event.preventDefault(); state.direction = "across"; moveSelection(0, 1); }
    else if (event.key === "ArrowLeft") { event.preventDefault(); state.direction = "across"; moveSelection(0, -1); }
    else if (event.key === "ArrowDown") { event.preventDefault(); state.direction = "down"; moveSelection(1, 0); }
    else if (event.key === "ArrowUp") { event.preventDefault(); state.direction = "down"; moveSelection(-1, 0); }
    else if (event.key === "Backspace") { event.preventDefault(); retreatInWord(); }
    else if (event.key === " " || event.key === "Enter") {
      if (event.target === inputEl || event.target === gridEl) {
        event.preventDefault();
        if (state.selected) selectCell(state.selected.row, state.selected.col, true);
      }
    } else if (/^[a-zA-Z]$/.test(event.key) && event.target !== inputEl) {
      event.preventDefault();
      typeLetter(event.key);
    }
  }

  document.addEventListener("click", function (event) {
    var open = event.target.closest("[data-open-puzzle]");
    if (open && window.__puzzleCatalog) {
      var fromSwitcher = !!(switcherEl && switcherEl.contains(open));
      openPuzzle(window.__puzzleCatalog, open.getAttribute("data-open-puzzle"), !fromSwitcher);
    }
    var clue = event.target.closest("[data-entry]");
    if (clue && state) {
      var entry = state.puzzle.entries.find(function (item) { return item.entry_id === clue.getAttribute("data-entry"); });
      if (entry) selectEntry(entry, true);
    }
    var action = event.target.closest("[data-action]");
    if (!action || !state) return;
    var name = action.getAttribute("data-action");
    if (name === "check-puzzle") checkPuzzle();
    if (name === "reveal-letter") revealLetter();
    if (name === "reveal-word") revealWord();
    if (name === "restart") restartPuzzle();
    if (name === "prev-clue") goToClue(-1);
    if (name === "next-clue") goToClue(1);
    if (name === "prev-puzzle") openAdjacentPuzzle(-1);
    if (name === "next-puzzle") openAdjacentPuzzle(1);
    if (name === "toggle-auto-check") {
      prefs.autoCheck = !prefs.autoCheck;
      savePrefs();
      applyAutoCheck();
      renderAll();
      setStatus(prefs.autoCheck ? "Auto-Check is on. Wrong letters are highlighted as you type." : "Auto-Check is off.");
    }
    if (name === "toggle-large-grid") {
      prefs.largeGrid = !prefs.largeGrid;
      savePrefs();
      renderAll();
    }
  });

  gridEl.addEventListener("click", onGridClick);
  document.addEventListener("keydown", onKey);
  inputEl.addEventListener("input", function () {
    typeLetter(inputEl.value);
    inputEl.value = "";
  });
  answerEl.addEventListener("input", function () {
    typeAnswer(answerEl.value);
  });
  if (selectEl) {
    selectEl.addEventListener("change", function () {
      if (window.__puzzleCatalog && selectEl.value) openPuzzle(window.__puzzleCatalog, selectEl.value, false);
    });
    selectEl.addEventListener("keydown", function (event) {
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        openAdjacentPuzzle(-1);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        openAdjacentPuzzle(1);
      }
    });
  }

  window.addEventListener("resize", function () {
    if (state) renderAll();
  });

  fetch(DATA_ROOT + "catalog.json")
    .then(function (res) { if (!res.ok) throw new Error("catalog"); return res.json(); })
    .then(function (catalog) {
      window.__puzzleCatalog = catalog;
      renderCatalog(catalog);
      var featured = catalog.featuredPuzzleId || (catalog.puzzles[0] && catalog.puzzles[0].puzzle_id);
      if (featured) openPuzzle(catalog, featured);
    })
    .catch(function () {
      catalogEl.innerHTML = "<p>The puzzle list could not be loaded.</p>";
    });
})();
