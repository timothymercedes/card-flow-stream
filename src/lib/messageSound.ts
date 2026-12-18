// The short chime for a new message. It is different from every other sound in the app, plays only while the
// page is open, and never when the member switched it off or is in Do Not Disturb or quiet hours.
let ctx: AudioContext | null = null;

export function playMessageSound(): void {
  try {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    ctx ??= new Ctor();
    if (ctx.state === "suspended") void ctx.resume();
    const start = ctx.currentTime;
    for (const [frequency, offset] of [[880, 0], [1174.66, 0.1]] as const) {
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = "sine"; osc.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, start + offset);
      gain.gain.exponentialRampToValueAtTime(0.07, start + offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + offset + 0.22);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(start + offset); osc.stop(start + offset + 0.24);
    }
  } catch { /* sound is optional: a browser that refuses it changes nothing else */ }
}

/** The paid-sale sound: three rising notes, clearly different from the message chime. Same rules: page open, never in quiet hours. */
export function playSaleSound(): void {
  try {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    ctx ??= new Ctor();
    if (ctx.state === "suspended") void ctx.resume();
    const start = ctx.currentTime;
    for (const [frequency, offset] of [[659.25, 0], [987.77, 0.09], [1318.51, 0.18]] as const) {
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = "triangle"; osc.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, start + offset);
      gain.gain.exponentialRampToValueAtTime(0.08, start + offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + offset + 0.3);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(start + offset); osc.stop(start + offset + 0.32);
    }
  } catch { /* sound is optional */ }
}
