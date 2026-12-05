/**
 * Versioned question set for the HDB Checker visible-surface classifier.
 *
 * One quality `choice` question and four independent `noul` category questions,
 * evaluated in one Decisions API call against a shared image. Questions cannot
 * see each other's answers; routing combines them in application code.
 *
 * Versioned so that audit records name exactly which question wording and
 * thresholds produced a given classification.
 */

export const QUESTION_SET_VERSION = "hdb-surface-q1";
export const SCHEMA_VERSION = "classification-schema-1";
export const THRESHOLDS_VERSION = "thresholds-t1";

/** Quality must be assessable with probability >= 0.80 (spec default). */
export const QUALITY_ASSESSABLE_MIN = 0.8;
/** Category positive probability < 0.35 = no positive observation. */
export const NO_POSITIVE_MAX = 0.35;
/** Category positive probability >= 0.80 = candidate. */
export const CANDIDATE_MIN = 0.8;

export const QUALITY_QUESTION_ID = "surface_quality";

export const CATEGORY_QUESTION_IDS = [
  "visible_crack",
  "visible_chip",
  "peeling_finish",
  "water_stain_appearance",
] as const;

export type CategoryQuestionId = (typeof CATEGORY_QUESTION_IDS)[number];

export type QuestionId = typeof QUALITY_QUESTION_ID | CategoryQuestionId;

const SHARED_GUARDRAIL =
  "Judge only what is visible in the supplied image. Do not infer causes, " +
  "severity, compliance with construction standards or anything outside the " +
  "frame. Shadows, tile grout joints, tile patterns, reflections, cables, " +
  "dirt and normal material texture are common look-alikes.";

export const QUALITY_QUESTION = {
  type: "choice",
  instructions: `You are assessing one photograph of an HDB flat interior surface (wall, ceiling, tile or fixture) for a defect-detection system. Decide how usable this image is for defect classification. ${SHARED_GUARDRAIL}`,
  criteria: {
    assessable:
      "The image clearly shows the surface with enough sharpness and lighting that visible damage could be recognised. Small blur, slight glare or an ordinary well-lit phone photo is still assessable.",
    unclear:
      "The image is too blurred, dark, overexposed or busy to reliably recognise visible damage, but some surface is still visible.",
    blocked:
      "No useful surface is visible at all: the frame is fully obscured, black, or shows no interior surface.",
  },
} as const;

export const CATEGORY_QUESTIONS: Record<
  CategoryQuestionId,
  { type: "noul"; instructions: string; criteria: { true_description: string; false_description: string } }
> = {
  visible_crack: {
    type: "noul",
    instructions: `Does this image show a visibly irregular crack-like break in a wall, ceiling or tile? Consider joints, grout lines, tile patterns, shadows and cables as look-alikes. ${SHARED_GUARDRAIL}`,
    criteria: {
      true_description:
        "An irregular, non-straight break line in the surface material itself, visibly different from manufactured joints or shadows.",
      false_description:
        "Straight or patterned grout joints, tile edges, shadows, cables, or surface patterns that follow a regular geometry.",
    },
  },
  visible_chip: {
    type: "noul",
    instructions: `Does this image show a visibly broken or missing piece of a finish, such as a chipped tile edge or damaged corner? Consider dirt, reflections and lighting as look-alikes. ${SHARED_GUARDRAIL}`,
    criteria: {
      true_description:
        "A visibly broken, missing or dented piece of the surface finish with an irregular edge or exposed material.",
      false_description:
        "Dirt specks, glare, reflections, sticker marks or printed texture that are not a physical break in the finish.",
    },
  },
  peeling_finish: {
    type: "noul",
    instructions: `Does this image show visibly lifted, flaking, peeling or blistering paint or finish? Consider lighting gradients and surface texture as look-alikes. ${SHARED_GUARDRAIL}`,
    criteria: {
      true_description:
        "Paint or finish visibly lifting, flaking, bubbling or peeling away from the underlying surface.",
      false_description:
        "Smooth painted walls, lighting gradients, shadows or normal texture without lifted material.",
    },
  },
  water_stain_appearance: {
    type: "noul",
    instructions: `Does this image show discoloration consistent with a visible water stain, such as tide marks or brownish staining? This asks about appearance only; make no claim about active moisture or its cause. ${SHARED_GUARDRAIL}`,
    criteria: {
      true_description:
        "Discoloration consistent with a water stain: brownish, tidemarked or irregular stain-like patches on the surface.",
      false_description:
        "Uniform paint colour variation, shadows, dirt or reflections without stain-like discoloration.",
    },
  },
};

/** The complete question map as sent in one `decisions.create` call. */
export function buildQuestions(): Record<string, unknown> {
  return {
    [QUALITY_QUESTION_ID]: QUALITY_QUESTION,
    ...CATEGORY_QUESTIONS,
  };
}

export const THRESHOLDS = {
  qualityAssessableMin: QUALITY_ASSESSABLE_MIN,
  noPositiveMax: NO_POSITIVE_MAX,
  candidateMin: CANDIDATE_MIN,
} as const;
