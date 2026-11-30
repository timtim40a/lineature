// Page controls: play/pause button, spacebar, speed input, space gap input, and the burger menu.

import { setSpaceGap } from "./chunks.js";
import { onPlayStateChange, togglePlayPause, setScrollSpeed, refreshDisplay } from "./display.js";

// menuButton / menuBar: optional; the burger button and the settings bar it opens
export function initControls({ playPauseButton, speedInput, spaceGapInput, menuButton, menuBar }) {
    if (menuButton && menuBar) initMenu(menuButton, menuBar);

    // play/pause button; its label follows the playback state (also when the book ends)
    playPauseButton.addEventListener("click", togglePlayPause);
    // shown as a symbol; U+FE0E asks for the plain text glyph rather than a coloured emoji
    onPlayStateChange((playing) => {
        playPauseButton.textContent = playing ? "⏸︎" : "▶︎";
        const label = playing ? "Pause" : "Play";
        playPauseButton.setAttribute("aria-label", label);
        playPauseButton.title = `${label} (spacebar)`;
    });

    // Spacebar toggles play/pause, but only when nothing is focused, so typing in inputs and
    // pressing space on a focused button keep their normal behaviour
    document.addEventListener("keydown", (event) => {
        if (event.code !== "Space") return;
        const focused = document.activeElement;
        if (focused && focused !== document.body && focused !== document.documentElement) return;
        event.preventDefault(); // otherwise space also scrolls the page down
        if (!event.repeat) togglePlayPause(); // holding space doesn't flicker play/pause
    });

    // speed in characters per second; empty/zero/negative is ignored while the user is still typing
    const applySpeed = () => setScrollSpeed(parseFloat(speedInput.value));
    speedInput.addEventListener("input", applySpeed);
    applySpeed();

    // spaces appended to the last chunk of every chapter; the input's value="" is the starting value
    const applySpaceGap = () => {
        const n = parseInt(spaceGapInput.value, 10);
        setSpaceGap(Number.isNaN(n) || n < 0 ? 0 : n);
        refreshDisplay(); // the gap changes the chunk text, so redraw at the same reading position
    };
    spaceGapInput.addEventListener("input", applySpaceGap);
    applySpaceGap();
}

// Burger menu: the button toggles the "open" class on the bar. CSS only shows the button, and only
// uses the class, on devices that can't hover; elsewhere the bar still fades in on hover.
// Pressing anywhere outside the bar closes it; the button is left to its own handler, otherwise
// this would close the bar and the button's click would reopen it straight away.
function initMenu(button, bar) {
    const setOpen = (open) => {
        bar.classList.toggle("open", open);
        button.setAttribute("aria-expanded", String(open));
    };
    button.addEventListener("click", () => setOpen(!bar.classList.contains("open")));

    document.addEventListener("pointerdown", (event) => {
        if (!bar.classList.contains("open")) return;
        if (bar.contains(event.target) || button.contains(event.target)) return;
        setOpen(false);
    });
}
