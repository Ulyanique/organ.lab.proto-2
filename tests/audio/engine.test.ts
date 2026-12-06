import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Engine } from "../../src/audio/engine";
import { addNode, connect, createNode } from "../../src/graph/mutations";
import type { Graph, PortRef } from "../../src/graph/types";
import {
  installFakeAudioContext,
  type FakeAudioContext,
  type FakeAnalyser,
} from "../fakes/audioContext";

const out = (node: string, port = 0): PortRef => ({ node, port, dir: "out" });
const into = (node: string, port = 0): PortRef => ({ node, port, dir: "in" });

let fake: FakeAudioContext;
let engine: Engine;

function patch(): Graph {
  let graph: Graph = { nodes: [], edges: [] };
  graph = addNode(graph, createNode("key", 0, 0, {}, "key"));
  graph = addNode(graph, createNode("harmony", 200, 0, {}, "harmony"));
  graph = addNode(graph, createNode("output", 400, 0, {}, "output"));
  graph = connect(graph, out("key"), into("harmony", 1));
  return graph;
}

beforeEach(() => {
  fake = installFakeAudioContext();
  engine = new Engine();
  engine.setGraph(patch());
});

afterEach(() => {
  engine.stop();
  vi.useRealTimers();
});

describe("Engine lifecycle", () => {
  it("starts suspended and reports an empty status", () => {
    expect(engine.running).toBe(false);
    expect(engine.context).toBeNull();
    expect(engine.status()).toMatchObject({ running: false, elapsed: 0, chord: "—" });
  });

  it("creates the context, master bus and noise buffer on start", async () => {
    await engine.start();
    expect(engine.running).toBe(true);
    expect(engine.context).toBe(fake);
    expect(fake.resume).toHaveBeenCalled();
    expect(fake.createBuffer).toHaveBeenCalled();
    expect(engine.noise.length).toBe(fake.sampleRate * 2);
  });

  it("fades the master gain in and out", async () => {
    await engine.start();
    const master = engine.master;
    const ramp = master.gain.linearRampToValueAtTime as unknown as { mock: { calls: number[][] } };
    expect(ramp.mock.calls.at(-1)![0]).toBe(1);
    engine.stop();
    const target = master.gain.setTargetAtTime as unknown as { mock: { calls: number[][] } };
    expect(target.mock.calls.at(-1)![0]).toBe(0);
    expect(engine.running).toBe(false);
  });

  it("toggle() flips the transport", async () => {
    expect(await engine.toggle()).toBe(true);
    expect(engine.running).toBe(true);
    expect(await engine.toggle()).toBe(false);
    expect(engine.running).toBe(false);
  });

  it("suspends the context after the stop fade", async () => {
    vi.useFakeTimers();
    await engine.start();
    engine.stop();
    await vi.advanceTimersByTimeAsync(2500);
    expect(fake.suspend).toHaveBeenCalled();
  });
});

describe("Engine graph mirroring", () => {
  it("creates units when the graph is applied after start", async () => {
    await engine.start();
    expect(engine.getAnalyser()).not.toBeNull();
  });

  it("rebuilds units when the graph changes", async () => {
    await engine.start();
    const next = addNode(patch(), createNode("filter", 300, 300, {}, "filter"));
    engine.setGraph(next);
    expect(engine.getAnalyser()).not.toBeNull();
  });

  it("exposes status reflecting the key", async () => {
    await engine.start();
    expect(engine.status().key).toMatch(/^[A-G]#? /);
  });
});

describe("Engine telemetry", () => {
  it("reports repeated scheduler episodes and resets on stop and restart", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(100_000);
    const worker = {
      onmessage: null as ((event: { data: number }) => void) | null,
      onerror: null,
      postMessage: vi.fn(),
      terminate: vi.fn(),
    };
    vi.stubGlobal(
      "Worker",
      vi.fn(function () {
        return worker;
      }),
    );
    vi.stubGlobal("URL", { createObjectURL: vi.fn(() => "blob:test"), revokeObjectURL: vi.fn() });
    try {
      await engine.start();
      for (let i = 0; i < 3; i++) {
        worker.onmessage?.({ data: Date.now() - 120 });
        if (i < 2) vi.advanceTimersByTime(600);
      }
      expect(engine.status()).toMatchObject({ schedulerDelayMs: 120, schedulerWarning: true });
      engine.stop();
      expect(engine.status()).toMatchObject({ schedulerDelayMs: null, schedulerWarning: false });
      await engine.start();
      expect(engine.status()).toMatchObject({ schedulerDelayMs: null, schedulerWarning: false });
    } finally {
      engine.stop();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it("reports levels before and after the master bus", async () => {
    expect(engine.outputDiagnostics()).toBeNull();
    await engine.start();
    const masterAnalyser = fake.createAnalyser.mock.results[0].value as FakeAnalyser;
    const inputAnalyser = fake.createAnalyser.mock.results[1].value as FakeAnalyser;
    masterAnalyser.getFloatTimeDomainData.mockImplementation((samples: Float32Array) => {
      samples[0] = -0.25;
    });
    inputAnalyser.getFloatTimeDomainData.mockImplementation((samples: Float32Array) => {
      samples[0] = 0.5;
    });
    expect(engine.master.connect).toHaveBeenCalledWith(masterAnalyser);
    expect(masterAnalyser.connect).toHaveBeenCalledWith(fake.destination);
    expect(engine.outputDiagnostics()).toMatchObject({
      state: "running",
      input: 0.5,
      output: 0.25,
    });
  });

  it("tracks pulses per node with decay", async () => {
    await engine.start();
    fake.currentTime = 1;
    engine.pulse("harmony", 1, 2);
    expect(engine.level("harmony")).toBe(1);
    fake.currentTime = 2.5;
    expect(engine.level("harmony")).toBeLessThan(1);
    expect(engine.level("missing")).toBe(0);
  });

  it("returns 0 before the context exists", () => {
    expect(engine.level("anything")).toBe(0);
    expect(engine.getAnalyser()).toBeNull();
  });

  it("caps pulse history", async () => {
    await engine.start();
    for (let i = 0; i < 200; i++) engine.pulse("key", i, i + 1);
    expect(engine.level("key")).toBeLessThanOrEqual(1);
  });
});
