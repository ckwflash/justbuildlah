import { analyseVideo } from "../src/analysis.js";
import type { ClassificationAdapter, EvaluateImageInput, EvaluateImageResult } from "../src/types.js";
const seen: number[] = [];
const stub: ClassificationAdapter = {
  async evaluateImage(input: EvaluateImageInput): Promise<EvaluateImageResult> {
    return {
      imageRef: input.imageRef, imageSha256: input.imageSha256,
      quality: { questionId: "surface_quality", status: "ok", choice: "assessable", pChoice: 0.95, probabilities: { assessable: 0.95, unclear: 0.03, blocked: 0.02 } },
      categories: [
        { questionId: "visible_crack", pPositive: 0.9, decision: "candidate", status: "ok" },
        { questionId: "visible_chip", pPositive: 0.1, decision: "no_positive_observation", status: "ok" },
        { questionId: "peeling_finish", pPositive: 0.2, decision: "no_positive_observation", status: "ok" },
        { questionId: "water_stain_appearance", pPositive: 0.3, decision: "needs_closer_look", status: "ok" },
      ],
      usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
    };
  },
};
const r = await analyseVideo({ videoPath: "fixtures/videos/vfr-variable.mp4", inspectionId: "demo", areaLabel: "wall" }, stub);
console.log("status:", r.status);
console.log("frames:", r.frames.length, "planned:", r.coverage.samplesPlanned, "classified:", r.coverage.samplesClassified);
console.log("timestampsMs:", r.frames.map(f => f.timestampMs).join(","));
