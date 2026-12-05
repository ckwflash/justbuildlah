# Holdout split — SEALED, EMPTY TEMPLATE (no real clips yet) (no real clips yet)

Real owner clips are NOT available (data collection blocker, see ../VERIFICATION.md
and hdb-eval/README.md "Data blockers"). This directory must hold only REAL
annotated clips recorded with consent, one directory per clip:

    data/holdout/<clipId>/
      clip.mp4              # the video file
      annotation.json       # sealed human annotation (schema: src/annotation-schema.ts)
      evidence/             # human-captured evidence frames referenced by the annotation

Rules:
  - Annotations are written BEFORE any model output for the clip is seen
    (spec HDB-CHECKER-SPEC.md:159). The seal (annotationSeal) enforces this:
    the runner refuses unsealed or post-hoc edited annotations.
  - Every clip records provenance (project_recorded | donated | public_licensed)
    and consent (recorded_consent | donor_consent | licence_verified).
  - A clip's physical space (physicalSpace.spaceId) must NOT appear in the
    holdout split; the freeze/holdout commands enforce this leakage guard.
  - Scripted synthetic fixtures never go here — they live in testdata/ only.
