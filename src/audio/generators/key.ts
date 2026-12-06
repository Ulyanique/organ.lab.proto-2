import { buildKeyCtx, type MusicCtx } from "../../core/music";
import type { ContextSource } from "../types";
import { Unit } from "../unit";

/** Static key/mode provider. */
export class KeyUnit extends Unit implements ContextSource {
  getContext(): MusicCtx {
    return buildKeyCtx(this.num("root"), this.num("mode"));
  }

  override customLevel(): number {
    return 0.3;
  }
}
