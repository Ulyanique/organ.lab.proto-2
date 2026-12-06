import { describe, expect, it } from "vitest";
import { playTestTone, playToneInContext } from "../../src/audio/diagnostic";
import { installFakeAudioContext, type FakeOscillator } from "../fakes/audioContext";

describe("direct audio test", () => {
  it("plays a short tone directly to the destination and closes its context", async () => {
    const ctx = installFakeAudioContext();
    await playTestTone();
    const osc = ctx.createOscillator.mock.results[0].value as FakeOscillator;
    const gain = ctx.createGain.mock.results[0].value;
    expect(osc.connect).toHaveBeenCalledWith(gain);
    expect(gain.connect).toHaveBeenCalledWith(ctx.destination);
    expect(osc.start).toHaveBeenCalledWith(0);
    expect(osc.stop).toHaveBeenCalledWith(1);
    osc.onended?.();
    expect(ctx.close).toHaveBeenCalledOnce();
  });

  it("can test an existing context without closing it", async () => {
    const ctx = installFakeAudioContext();
    await playToneInContext(ctx as unknown as AudioContext);
    const osc = ctx.createOscillator.mock.results[0].value as FakeOscillator;
    expect(ctx.createGain.mock.results[0].value.connect).toHaveBeenCalledWith(ctx.destination);
    osc.onended?.();
    expect(ctx.close).not.toHaveBeenCalled();
  });

  it("closes the context and reports an error if resume fails", async () => {
    const ctx = installFakeAudioContext();
    ctx.resume.mockRejectedValueOnce(new Error("blocked"));
    await expect(playTestTone()).rejects.toThrow("blocked");
    expect(ctx.close).toHaveBeenCalledOnce();
  });
});
