/** Play a short tone directly to a context's output, bypassing the patch. */
export async function playToneInContext(ctx: AudioContext, onEnd?: () => void): Promise<void> {
  await ctx.resume();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const now = ctx.currentTime;
  osc.frequency.value = 440;
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(0.08, now + 0.05);
  gain.gain.setValueAtTime(0.08, now + 0.8);
  gain.gain.linearRampToValueAtTime(0, now + 1);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.onended = () => {
    osc.disconnect();
    gain.disconnect();
    onEnd?.();
  };
  osc.start(now);
  osc.stop(now + 1);
}

/** Test a fresh context independently of the instrument. */
export async function playTestTone(): Promise<void> {
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) throw new Error("Web Audio API is not supported in this browser");
  const ctx = new Ctor();
  try {
    await playToneInContext(ctx, () => void ctx.close());
  } catch (error) {
    void ctx.close();
    throw error;
  }
}
