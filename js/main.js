// Entry point: connects the page elements to the modules and opens the chosen book.

import { readEpub } from "./epub.js";
import { buildBook, buildBookFromText } from "./book.js";
import { setBook, prevChunk, currentChunk, nextChunk } from "./chunks.js";
import { initDisplay, loadChunk, startScrolling, stopScrolling } from "./display.js";
import { initDrag } from "./drag.js";
import { initControls } from "./controls.js";
import { initSettings } from "./settings.js";

const reader = document.getElementById("reader");

initDisplay(reader, document.getElementById("track"));
initSettings({
    reader,
    container: document.getElementById("customisation_panel"),
    fontFileInput: document.getElementById("font_file"),
    resetButton: document.getElementById("reset_settings"),
    toggleButton: document.getElementById("customisation_button"),
});
initDrag(reader);
initControls({
    playPauseButton: document.getElementById("play_pause"),
    speedInput: document.getElementById("speed"),
    spaceGapInput: document.getElementById("space_gap"),
    menuButton: document.getElementById("menu_button"),
    menuBar: document.getElementById("settings_wrapper"),
});

document.getElementById("file_submit").addEventListener("click", openBook);

// Shown, already scrolling, until a book is opened. Each "\n" becomes the paragraph separator.
const WELCOME_TEXT = [
    "Lineature is a reader that shows any book as one line of text.",
    "To start reading, move the mouse to the bottom of the screen, choose an EPUB file and press Submit.",
    "Press Play or the spacebar to start and stop the text, and change the speed in characters per second.",
    "Drag the text left to skip ahead or right to go back.",
    "Font, size, colours and spacing are under Customisation settings.",
].join("\n");

setBook(buildBookFromText([{ id: "welcome", text: WELCOME_TEXT }]));
loadChunk(0);
playIntro().then(startScrolling);

// The intro sequence (timings and styles are in index.html): fade the #intro cover out and remove it,
// then fade the reader text in. Starts only after the first frame has painted, so no part of the
// fade is spent while the page is still loading.
async function playIntro() {
    await nextFrame();
    await nextFrame(); // the second callback runs after the first frame has been painted

    const intro = document.getElementById("intro");
    if (intro) {
        await runTransition(intro, () => intro.classList.add("faded"));
        intro.remove();
    }
    await runTransition(reader, () => reader.classList.remove("before-intro"));
}

function nextFrame() {
    return new Promise(requestAnimationFrame);
}

// Makes a style change and waits for the CSS transitions it starts on el to finish.
// Resolves straight away if there are none (e.g. the element has no transition set).
async function runTransition(el, change) {
    change();
    await Promise.allSettled(el.getAnimations().map(a => a.finished));
}

async function openBook(event) {
    event.preventDefault();

    const file = document.getElementById("file_input").files[0];
    if (!file) return;

    const { textFiles } = await readEpub(file);
    const book = buildBook(textFiles);
    stopScrolling(); // the welcome message may still be playing; the book waits for Play
    setBook(book);
    console.log(book);

    loadChunk(0);
    console.log({ prevChunk, currentChunk, nextChunk });
}
