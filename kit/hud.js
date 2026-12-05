// The HUD's words: captions (one at a time, queued) and the objective box.
// Needs #caption and #objective (index.html of a room game).
//
//   const hud = createHud({$, carded: () => !!state.card, objectiveText});
//   hud.say(text, ms, urgent)   queue a caption (urgent: drop the queue and show this next)
//   hud.captions(now)           call every frame; shows the next caption when the last has run out
//   hud.objective(text)         set the objective (objectiveText, if given, rewrites it first)
export function createHud({$, carded, objectiveText = null}) {
  const queue = [];
  let showing = null, showUntil = 0, freshTimer = 0;
  function say(text, ms = 6000, urgent = false) {
    if (showing && showing.text === text) return;
    if (urgent) { queue.length = 0; showing = null; }
    if (queue.some((q) => q.text === text)) return;
    queue.push({text, ms});
  }
  function captions(now) {
    const el = $("caption");
    if (showing && now < showUntil) return;
    if (showing) { showing = null; el.classList.add("out"); return; }
    if (!queue.length || carded()) return;
    showing = queue.shift(); showUntil = now + showing.ms;
    el.textContent = showing.text; el.hidden = false;
    requestAnimationFrame(() => el.classList.remove("out"));
  }
  function objective(text) {
    const el = $("objective");
    if (objectiveText) text = objectiveText(text);
    if (el.textContent === text) return;
    el.textContent = text; el.hidden = false; el.classList.add("fresh");
    clearTimeout(freshTimer); freshTimer = setTimeout(() => el.classList.remove("fresh"), 1400);
  }
  return {say, captions, objective};
}
