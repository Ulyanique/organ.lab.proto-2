import { Unit, type UnitHost } from "../unit";

/** Transparent analyser: output passes unchanged, with a silent pull for unconnected taps. */
export class VisualizerUnit extends Unit {
  readonly analyser: AnalyserNode;
  private readonly silentPull: GainNode;

  constructor(host: UnitHost, id: string, params: ConstructorParameters<typeof Unit>[2]) {
    super(host, id, params);
    this.analyser = host.audio.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.75;
    this.silentPull = host.audio.createGain();
    this.silentPull.gain.value = 0;
    this.analyser.connect(this.silentPull);
    this.silentPull.connect(host.master);
    this.input = this.analyser;
    this.output = this.analyser;
  }

  override dispose(): void {
    this.analyser.disconnect();
    this.silentPull.disconnect();
  }
}
