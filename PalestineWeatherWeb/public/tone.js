// «طقس الوطن»'s notification tone, shared by the pages that ring it.
/** «طقس الوطن»'s own notification tone (a raindrop, then a short rising chime), played with each one. */
let tone = null;
export function playTone() {
  try {
    tone ??= new Audio('/watan_tone.mp3');
    tone.currentTime = 0;
    tone.play().catch(() => { /* the browser waits for a first tap on the page */ });
  } catch { /* no audio here */ }
}
