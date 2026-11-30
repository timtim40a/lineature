// Dragging the text: left = forward, right = rewind.
// While dragging, auto-scroll is held (playback stays "playing" and continues on release).
//
// Touch drags have momentum: after a flick the text keeps gliding at the finger's speed and slows
// down smoothly, like scrolling a page on a phone. Mouse drags stop where they're released.
// Auto-scroll stays held until the glide ends, and touching the screen anywhere stops it.

import { getChunkCount } from "./chunks.js";
import { scrollByPx, setDragging } from "./display.js";

const VELOCITY_WINDOW_MS = 100;    // the release speed is measured over the last part of the drag
const MOMENTUM_MIN_SPEED = 0.1;    // px/ms (100 px/s): slower releases just stop
const MOMENTUM_STOP_SPEED = 0.01;  // px/ms: the glide ends below this
const MOMENTUM_DECAY_MS = 325;     // the speed falls to about a third this often; a glide covers speed × this

export function initDrag(reader) {
    let dragging = false;
    let lastX = 0;
    let samples = [];          // [{ t, x }] recent pointer positions, for the release speed
    let momentumFrame = null;  // requestAnimationFrame id while gliding

    const stopMomentum = () => {
        if (momentumFrame === null) return;
        cancelAnimationFrame(momentumFrame);
        momentumFrame = null;
        setDragging(false);
    };
    // touching anywhere (a button, the panel) stops the glide; the reader's own handler below runs first
    document.addEventListener("pointerdown", stopMomentum);

    reader.addEventListener("pointerdown", (event) => {
        if (getChunkCount() === 0 || event.button !== 0) return;
        stopMomentum(); // catching the gliding text, like on a scrolling page
        dragging = true;
        setDragging(true);
        lastX = event.clientX;
        samples = [{ t: event.timeStamp, x: event.clientX }];
        reader.setPointerCapture(event.pointerId); // keep receiving moves even if the pointer leaves the reader
    });

    reader.addEventListener("pointermove", (event) => {
        if (!dragging) return;
        const dx = event.clientX - lastX;
        lastX = event.clientX;
        scrollByPx(-dx); // text follows the pointer

        samples.push({ t: event.timeStamp, x: event.clientX });
        while (samples.length > 2 && samples[0].t < event.timeStamp - VELOCITY_WINDOW_MS) samples.shift();
    });

    reader.addEventListener("pointerup", (event) => {
        if (!dragging) return;
        dragging = false;
        const velocity = event.pointerType === "touch" ? releaseVelocity(samples, event.timeStamp) : 0;
        if (Math.abs(velocity) < MOMENTUM_MIN_SPEED) {
            setDragging(false);
            return;
        }
        glide(velocity); // auto-scroll stays held until the glide ends
    });

    reader.addEventListener("pointercancel", () => {
        if (!dragging) return;
        dragging = false;
        setDragging(false);
    });

    // Keeps moving the text at `velocity` px/ms (finger direction), slowing down exponentially
    function glide(velocity) {
        let last = performance.now();
        const step = (time) => {
            const dt = Math.max(0, time - last);
            last = time;
            const moved = scrollByPx(-velocity * dt);
            velocity *= Math.exp(-dt / MOMENTUM_DECAY_MS);
            if (!moved || Math.abs(velocity) < MOMENTUM_STOP_SPEED) {
                momentumFrame = null; // reached an end of the book, or slowed to a stop
                setDragging(false);
                return;
            }
            momentumFrame = requestAnimationFrame(step);
        };
        momentumFrame = requestAnimationFrame(step);
    }
}

// Finger speed in px/ms over the last VELOCITY_WINDOW_MS before `now`; 0 if it had stopped moving
function releaseVelocity(samples, now) {
    const recent = samples.filter((s) => s.t >= now - VELOCITY_WINDOW_MS);
    if (recent.length < 2) return 0;
    const first = recent[0];
    const last = recent[recent.length - 1];
    const dt = last.t - first.t;
    return dt > 0 ? (last.x - first.x) / dt : 0;
}
