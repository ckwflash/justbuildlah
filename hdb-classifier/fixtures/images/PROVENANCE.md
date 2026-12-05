# Feasibility image provenance

All five photos are genuine public photographs from Wikimedia Commons, downloaded
2026-12-05 via the Commons API (`prop=imageinfo`) / standard thumb URLs. None is a
photo of an actual HDB flat interior — each was chosen to exercise one
classification behaviour, and the visual content is described honestly below.
SHA256 values are of the exact committed files.

| Committed file | Source file (Commons) | Author | License | Original URL | SHA256 (of committed file) |
| --- | --- | --- | --- | --- | --- |
| `feasibility-clear-damage.jpg` | [Peeling paint 1.jpg](https://commons.wikimedia.org/wiki/File:Peeling_paint_1.jpg) | Daniel Schwen | CC BY-SA 4.0 | https://upload.wikimedia.org/wikipedia/commons/1/17/Peeling_paint_1.jpg | `8c29c801b3a98931a51b8afe3e71ffe2c50e5917948aac966dfa1765f4cad4f8` |
| `feasibility-peeling-bathroom.jpg` | [Paint peeling off bathroom wall.jpg](https://commons.wikimedia.org/wiki/File:Paint_peeling_off_bathroom_wall.jpg) | Doggo19292 | CC BY-SA 4.0 | https://upload.wikimedia.org/wikipedia/commons/1/11/Paint_peeling_off_bathroom_wall.jpg | `e1c8f1ffb28a59a86ed48a22a8ed9837792e31b325bd062e0f22dc8797e6692a` |
| `feasibility-grout-shadow.jpg` | [Ceramic tiles 01.jpg](https://commons.wikimedia.org/wiki/File:Ceramic_tiles_01.jpg) | Houss 2020 | CC0 | https://upload.wikimedia.org/wikipedia/commons/4/48/Ceramic_tiles_01.jpg | `73d14f408193037a26ea84afaa863abd8ddd0bfb3ac26296533aa11afd9af365` |
| `feasibility-clean-surface.jpg` | [Door in a white room (Unsplash).jpg](https://commons.wikimedia.org/wiki/File:Door_in_a_white_room_(Unsplash).jpg) | Philipp Berndt (pre-2017 Unsplash) | CC0 | https://upload.wikimedia.org/wikipedia/commons/f/fd/Door_in_a_white_room_(Unsplash).jpg | `4c8e0c200d60e2cdc522ed99366160f19a57d5e78eb212f2a30cb0b718cf7b7a` |
| `feasibility-blurred.jpg` | [An example of an out of focus photograph.jpg](https://commons.wikimedia.org/wiki/File:An_example_of_an_out_of_focus_photograph.jpg) | Artem Katranzhi | CC BY-SA 2.0 | https://upload.wikimedia.org/wikipedia/commons/5/5f/An_example_of_an_out_of_focus_photograph.jpg | `d367c27694595a3d555647215e5fe9a36f8f5d100f0afbce9d1a18cf2c506ea3` |

Downloaded size: the clear-damage, peeling-bathroom and blurred files are the
original Commons files as uploaded; the grout-shadow and clean-surface files are
the 1280px thumbnails (`.../thumb/<path>/<File>.jpg/1280px-<File>.jpg`) to keep
the fixture set compact.

Honest visual description and role of each image:

- `feasibility-clear-damage.jpg` — peeling and cracked beige paint on an exterior
  wall, with large flakes lifted off the surface. Role: clear multi-defect
  positive (crack + chip + peeling all expected to score high).
- `feasibility-peeling-bathroom.jpg` — blue painted door/wall with large sheets of
  paint peeled away. Role: single-candidate positive (peeling), with crack and
  stain expected as confident negatives.
- `feasibility-grout-shadow.jpg` — an intact decorative glazed-tile wall (Tozeur
  train station style) with a regular grout grid, pattern borders and slight
  weathering spots near the bottom edge. Role: the confusing negative — grout
  lines, pattern edges and weathered spots look defect-like but are not damage.
  Not pristine: the weathered spots are why a borderline `needs_closer_look` on
  chip is an acceptable honest outcome, while crack/peeling/stain should stay
  negative.
- `feasibility-clean-surface.jpg` — a bright, evenly lit empty room with
  white-painted walls and white double doors. Role: clean negative — an
  undamaged, well-illuminated interior surface. It is a European-style room, not
  an HDB flat; no HDB-specific fixtures appear.
- `feasibility-blurred.jpg` — a fully out-of-focus photograph (a plane at an
  airport). Role: unusable-input gate — quality must reject the frame regardless
  of subject. It is NOT a blurred wall; that is deliberate, to prove the quality
  gate rejects on focus alone.

History note (kept for audit, review round 1): the grout-shadow slot previously
held "Cracked wall.jpg" (Almanta, CC BY-SA 4.0) and the clean-surface slot held
"White wall texture.jpg" (DMISad, CC BY-SA 4.0). On visual inspection the former
showed chipped/peeling finish (a positive, not a confusing negative) and the
latter was a dark, poorly lit texture shot that the live quality question
rejected (p assessable 0.503 < 0.80). Both were replaced by the CC0 images above;
the superseded live transcripts were removed from `fixtures/live-outputs/` so no
transcript contradicts the committed image set.
