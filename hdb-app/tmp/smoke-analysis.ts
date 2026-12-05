import { analyseVideo } from "../src/analysis.js";
import { RecordedResponseAdapter } from "../src/adapter-factory.js";
import type { ClassificationAdapter, EvaluateImageInput, EvaluateImageResult } from "../src/types.js";

const calls: string[] = [];
const stub: ClassificationAdapter = {
  async evaluateImage(input: EvaluateImageInput): Promise<EvaluateImageResult> {
    calls.push(input.imageRef);
    return {
      imageRef: input.imageRef,
      imageSha256: input.imageSha256,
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

const result = await analyseVideo(
  { videoPath: "fixtures/videos/rotated-90.mp4", inspectionId: "demo", areaLabel: "wall" },
  stub,
);
console.log("status:", result.status); if (result.error) console.log("ERROR:", JSON.stringify(result.error));
console.log("probe:", JSON.stringify(result.metadata.probe, null, 0).slice(0, 400));
console.log("frames:", result.frames.map(f => ({ id: f.frameId, ts: f.timestampMs, w: f.width, h: f.height, bytes: f.bytes })));
console.log("coverage:", JSON.stringify(result.coverage));
console.log("findings:", result.findings.map(f => ({ cat: f.category, ts: f.timestampMs, route: f.route, p: f.pPositive })));
console.log("modelCalls:", result.usage.modelCalls, "evaluated:", calls.length);
