import { Unit, type UnitHost } from "../unit";

/** Master output: level, gentle compression, analyser and master bus send. */
export class OutputUnit extends Unit {
  private readonly level: GainNode;
  private readonly compressor: DynamicsCompressorNode;
  readonly analyser: AnalyserNode;

  constructor(host: UnitHost, id: string, params: ConstructorParameters<typeof Unit>[2]) {
    super(host, id, params);
    const ctx = host.audio;
    this.level = ctx.createGain();
    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -16;
    this.compressor.knee.value = 24;
    this.compressor.ratio.value = 3;
    this.compressor.attack.value = 0.03;
    this.compressor.release.value = 0.35;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 4096;
    this.analyser.smoothingTimeConstant = 0.88;

    // Keep the analyser in the rendered signal path; disconnected analyser
    // branches can be culled by browsers and report a frozen spectrum.
    this.level.connect(this.analyser);
    this.analyser.connect(this.compressor);
    this.compressor.connect(host.master);
    this.input = this.level;
    this.onParams();
  }

  protected override onParams(): void {
    this.level.gain.setTargetAtTime(this.num("level"), this.host.audio.currentTime, 0.05);
  }

  override dispose(): void {
    this.level.disconnect();
    this.analyser.disconnect();
    this.compressor.disconnect();
  }
}
