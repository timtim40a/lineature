// Reader customisation: font, size, spacing, colours and the paragraph separator.
//
// Every setting is listed in SETTINGS. Most become a CSS custom property on the reader element
// (or on <html> with onRoot: true, for variables used outside the reader; index.html uses them
// with var()); the rest call a function, and a setting can do both. Any element with
// data-setting="<key>" inside the settings container is bound to that setting automatically,
// so adding a control is: add an entry here + add an input with that data-setting.
// Values are saved to localStorage and restored on the next visit.
//
// Width-changing settings (font, size, spacing) need no extra call: display.js re-measures
// the text through its ResizeObserver and keeps the reading position.

import { setParagraphSeparator } from "./display.js";

const STORAGE_KEY = "lineature.settings";
const CUSTOM_FONT_PREFIX = "LineatureCustomFont"; // font-family names given to uploaded fonts

// onRoot: set on <html> rather than the reader, because the whole page uses it (the settings bar and
// panel share the reader's font and colours); CSS variables only inherit downwards
const SETTINGS = {
    fontFamily:         { default: "serif",   cssVar: "--reader-font-family", onRoot: true },
    fontSize:           { default: 32,        cssVar: "--reader-font-size", unit: "px", number: true },
    fontWeight:         { default: 400,       cssVar: "--reader-font-weight", number: true },
    letterSpacing:      { default: 0,         cssVar: "--reader-letter-spacing", unit: "em", number: true },
    wordSpacing:        { default: 0,         cssVar: "--reader-word-spacing", unit: "em", number: true },
    textColor:          { default: "#000000", cssVar: "--reader-color", onRoot: true },
    backgroundColor:    { default: "#ffffff", cssVar: "--reader-bg", onRoot: true, apply: setColorScheme },
    paragraphSeparator: { default: "  ¶  ",   apply: setParagraphSeparator },
};

// Native controls (number inputs, dropdowns) are drawn by the browser; color-scheme makes them
// light or dark to match the background instead of staying white on a dark page
function setColorScheme(background) {
    const match = /^#([0-9a-f]{6})$/i.exec(background);
    if (!match) return;
    const n = parseInt(match[1], 16);
    const brightness = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
    document.documentElement.style.colorScheme = brightness < 0.5 ? "dark" : "light";
}

let reader = null;
let values = {};
const inputs = new Map(); // setting key -> bound input element
let customFontCount = 0;
let fontFile = null; // the (hidden) font file input, opened by the [data-font-upload] option

// reader: the element the CSS variables are set on
// container: the element holding the [data-setting] inputs
// fontFileInput / resetButton / toggleButton: optional; toggleButton shows and hides the container.
// fontFileInput is opened by an <option data-font-upload> in the font <select>
export function initSettings({ reader: readerEl, container, fontFileInput, resetButton, toggleButton }) {
    reader = readerEl;
    fontFile = fontFileInput ?? null;
    if (!fontFile) container.querySelector("[data-font-upload]")?.remove(); // nothing for it to open
    values = { ...getDefaults(), ...loadSaved() };

    for (const input of container.querySelectorAll("[data-setting]")) {
        const key = input.dataset.setting;
        if (!(key in SETTINGS)) {
            console.warn(`Unknown data-setting "${key}"`, input);
            continue;
        }
        inputs.set(key, input);
        input.addEventListener("input", () => handleInput(key, input));
    }

    for (const key of Object.keys(SETTINGS)) {
        writeInput(key);
        applySetting(key);
    }

    fontFileInput?.addEventListener("change", () => loadCustomFont(fontFileInput));
    resetButton?.addEventListener("click", resetSettings);
    if (toggleButton) {
        // On touch layouts the panel slides down to open and up to close; elsewhere it just appears.
        // from: where a close starts, e.g. partway up after a swipe.
        const setOpen = (open, from = "0px") => {
            toggleButton.setAttribute("aria-expanded", String(open));
            if (open) {
                if (!container.hidden) return;
                container.hidden = false;
                if (isTouchLayout()) slideVertically(container, "-100%", "0px");
            } else if (!container.hidden) {
                if (!isTouchLayout()) {
                    container.hidden = true;
                    return;
                }
                slideVertically(container, from, "-100%").then(() => {
                    // unless it was reopened during the slide
                    if (toggleButton.getAttribute("aria-expanded") === "false") container.hidden = true;
                });
            }
        };
        toggleButton.addEventListener("click", () => setOpen(container.hidden));
        enableSwipeToClose(container, (offset) => setOpen(false, `${offset}px`));

        // pressing anywhere outside the panel closes it; the toggle button is left to its own handler,
        // otherwise this would close the panel and the button's click would reopen it straight away
        document.addEventListener("pointerdown", (event) => {
            if (container.hidden) return;
            if (container.contains(event.target) || toggleButton.contains(event.target)) return;
            setOpen(false);
        });
    }
}

// ---------- the panel on touch devices ----------

// Phones and tablets (no hover): index.html makes the panel full-width at the top of the screen
const touchLayout = window.matchMedia?.("(hover: none)");
const isTouchLayout = () => touchLayout?.matches ?? false;

const SLIDE_MS = 200;
const SWIPE_START_PX = 10; // movement before a touch counts as a swipe in some direction

// Animates el's vertical offset; resolves when done (or cancelled)
function slideVertically(el, from, to) {
    el.style.transform = ""; // the animation takes over from any drag offset
    const animation = el.animate(
        [{ transform: `translateY(${from})` }, { transform: `translateY(${to})` }],
        { duration: SLIDE_MS, easing: "ease-out" },
    );
    return animation.finished.catch(() => {});
}

// Dragging the panel upwards moves it with the finger; letting go far enough up closes it
// (close(offsetPx) is called), otherwise it springs back.
// Uses touch events rather than pointer events so each swipe can be claimed or left alone once it
// starts: an upward swipe moves the panel only if the panel is scrolled to its bottom (or doesn't
// scroll); otherwise, and for sideways or downward swipes, the browser scrolls as normal.
function enableSwipeToClose(panel, close) {
    let startX = 0;
    let startY = 0;
    let tracking = false; // a touch that might become a swipe
    let dragging = false; // the touch is moving the panel
    let offset = 0;       // px the panel is moved up (negative)

    panel.addEventListener("touchstart", (event) => {
        tracking = isTouchLayout() && event.touches.length === 1
            && !event.target.closest("input, select, textarea"); // text fields and dropdowns work normally
        dragging = false;
        offset = 0;
        if (tracking) {
            startX = event.touches[0].clientX;
            startY = event.touches[0].clientY;
        }
    }, { passive: true });

    panel.addEventListener("touchmove", (event) => {
        if (!tracking) return;
        const dx = event.touches[0].clientX - startX;
        const dy = event.touches[0].clientY - startY;

        if (!dragging) {
            if (Math.abs(dx) < SWIPE_START_PX && Math.abs(dy) < SWIPE_START_PX) return; // not a swipe yet
            const upwards = dy < 0 && Math.abs(dy) > Math.abs(dx);
            const atBottom = panel.scrollTop + panel.clientHeight >= panel.scrollHeight - 1;
            if (!upwards || !atBottom || !event.cancelable) {
                tracking = false; // leave this one to the browser
                return;
            }
            dragging = true;
        }

        event.preventDefault(); // the panel moves instead of the page scrolling
        offset = Math.min(0, dy);
        panel.style.transform = `translateY(${offset}px)`;
    }, { passive: false });

    const end = () => {
        if (!dragging) {
            tracking = false;
            return;
        }
        tracking = dragging = false;
        // far enough: a quarter of the panel's height, at most 80px
        if (-offset > Math.min(80, panel.offsetHeight / 4)) close(offset);
        else slideVertically(panel, `${offset}px`, "0px");
    };
    panel.addEventListener("touchend", end);
    panel.addEventListener("touchcancel", end);
}

export function getSetting(key) {
    return values[key];
}

// Changes a setting from code: applies it, saves it and updates its input
export function setSetting(key, value) {
    if (!(key in SETTINGS)) return;
    values[key] = value;
    applySetting(key);
    writeInput(key);
    save();
}

export function resetSettings() {
    values = getDefaults();
    for (const key of Object.keys(SETTINGS)) {
        applySetting(key);
        writeInput(key);
    }
    save();
}

function handleInput(key, input) {
    // "Upload your own font…" is an action, not a value: put the selection back and open the file picker.
    // If a font is chosen, loadCustomFont selects it; if the picker is cancelled, nothing changes.
    if (input.selectedOptions?.[0]?.hasAttribute("data-font-upload")) {
        writeInput(key);
        fontFile?.click();
        return;
    }

    let value = input.value;
    if (SETTINGS[key].number) {
        value = parseFloat(value);
        if (!Number.isFinite(value)) return; // empty or half-typed: keep the current value
        if (input.min !== "") value = Math.max(value, parseFloat(input.min));
        if (input.max !== "") value = Math.min(value, parseFloat(input.max));
    }
    values[key] = value;
    applySetting(key);
    save();
}

function applySetting(key) {
    const def = SETTINGS[key];
    const value = values[key];
    if (def.cssVar) {
        const target = def.onRoot ? document.documentElement : reader;
        target.style.setProperty(def.cssVar, def.unit ? `${value}${def.unit}` : String(value));
    }
    if (def.apply) def.apply(value);
}

function writeInput(key) {
    const input = inputs.get(key);
    if (!input) return;
    input.value = String(values[key]);

    // a <select> silently ends up empty if the value isn't one of its options
    if (input.tagName === "SELECT" && input.value !== String(values[key])) {
        values[key] = SETTINGS[key].default;
        input.value = String(values[key]);
        applySetting(key);
    }
}

function getDefaults() {
    return Object.fromEntries(Object.entries(SETTINGS).map(([key, def]) => [key, def.default]));
}

// Saved values, keeping only known keys with the right type
function loadSaved() {
    let saved;
    try {
        saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    } catch {
        return {};
    }
    if (!saved || typeof saved !== "object") return {};

    const result = {};
    for (const [key, def] of Object.entries(SETTINGS)) {
        const value = saved[key];
        if (def.number ? Number.isFinite(value) : typeof value === "string") result[key] = value;
    }
    // uploaded fonts only exist for the session they were uploaded in
    if (result.fontFamily?.includes(CUSTOM_FONT_PREFIX)) delete result.fontFamily;
    return result;
}

function save() {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(values));
    } catch {
        // storage unavailable (private mode, blocked): settings just won't persist
    }
}

// Lets the user pick a .ttf/.otf/.woff/.woff2 file and read with it
async function loadCustomFont(fileInput) {
    const file = fileInput.files[0];
    if (!file) return;

    const family = `${CUSTOM_FONT_PREFIX}${++customFontCount}`;
    try {
        const face = new FontFace(family, await file.arrayBuffer());
        await face.load();
        document.fonts.add(face);
    } catch (err) {
        console.error(err);
        alert(`Couldn't load "${file.name}" as a font.`);
        fileInput.value = "";
        return;
    }

    const value = `"${family}", serif`;
    const select = inputs.get("fontFamily");
    if (select?.tagName === "SELECT") {
        // above the "Upload your own font…" option, so that one stays last
        select.add(new Option(`${file.name} (uploaded)`, value), select.querySelector("[data-font-upload]"));
    }
    setSetting("fontFamily", value);
    fileInput.value = ""; // so picking the same file again still fires "change"
}
