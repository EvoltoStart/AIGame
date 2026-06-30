import type { SpeechIntensity } from "../../shared/game-types";

export function getSpeechIntensity(round: number): SpeechIntensity {
  if (round === 1) return "vague";
  if (round === 2) return "medium";
  return "specific";
}
