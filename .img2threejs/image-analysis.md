# Image analysis — Vapor 073 pod lineup (assets/vapor073-poster.jpg, 768×1376)

Region of interest: lower third of the poster, y≈770–1230, five disposable vape pods on pedestals.
Subject = a family of five rigid hand-held product shells. One shared construction grammar:
**body shell + mouthpiece**, plus per-model identity parts.

## L1 Identification
- Work type: disposable vape pod (rigid product shell). Class: hand-held consumer device. `primaryDomain: object`. Confidence 0.9.
- Five members: P1 green tank-style pod, P2 violet tank-style pod (same shape family as P1), P3 white/silver box pod with display, P4 white box pod with violet paint strokes + side diamond LEDs, P5 black slim box pod.

## L2 Form & silhouette (height H = full device height incl. mouthpiece)
- P1/P2: **lofted rounded-rectangle body** (width ≈ 0.48H, depth ≈ 0.30H, corner radius ≈ 0.45·width at the base, shoulders rounded) for the lower 58%; upper 42% is a **tapered translucent tank** (lofted superellipse, narrowing to ≈ 0.55 of body width) ending in a flattened mouthpiece lip. Bilateral symmetry about the front-back plane.
- P3: **rounded cuboid** (W 0.46H, D 0.24H, edge radius ≈ 0.05H), black **tapered mouthpiece** cuboid on top (≈ 0.17H tall, 0.35W wide).
- P4: rounded cuboid (W 0.50H, D 0.28H, edge radius ≈ 0.07H), pale **tapered mouthpiece** (0.16H), a recessed dark **side rail** on the +X lateral face carrying four rhombus LEDs.
- P5: slim rounded cuboid (W 0.36H, D 0.22H, edge radius ≈ 0.03H), black tapered mouthpiece (0.17H). Shown tilted ≈ 20° in the poster (pose, not geometry).
- Shape language: geometric with soft fillets (P3–P5), soft geometric/organic blend (P1/P2).

## L3 Decomposition
- macro: `body`, `mouthpiece` (all); `tank` (P1/P2); `screen` (P3); `side-rail` (P4).
- meso: tank inner `chimney` tube (P1/P2), body `shoulder seam` ring (P1/P2), screen bezel (P3), 4× `led-rhombus` (P4), `airflow slot` at base (all, hidden).
- micro: printed logo marks (DINNER Lady / LUMA, ELFBAR + TE30K, ELFBAR + ICEKNG, IGNITE + V155), screen digits "100/100", brush-stroke paint pattern (P4).

## L4 Spatial relationships
- <mouthpiece, attached-to (socket), body top>; <tank, attached-to (overlap seam), body shoulder> (P1/P2); <chimney, inside, tank>; <screen, embedded-in (flush), body front lower third> (P3); <side-rail, embedded-in, body +X face> (P4); <led-rhombus ×4, embedded-in, side-rail>.

## L5 Materials (PBR) — observation / (inference)
- P1 body: mid-value desaturated green, metallic sheen along the vertical axis → metalness ≈0.6, roughness ≈0.35 (anodized aluminium, inference).
- P2 body: vivid violet, satin pearlescent → metalness ≈0.3, roughness ≈0.3, clearcoat.
- P1/P2 tank: semi-translucent tinted polymer, visible inner chimney → transmission ≈0.6, roughness ≈0.15, ior 1.45.
- P3 body: near-white, low saturation, soft vertical specular band → dielectric, roughness ≈0.35, metalness ≈0.15 (silver tint at the edges).
- P3 screen: black gloss glass, roughness ≈0.08; digits emissive cool white.
- P4 body: white dielectric satin, roughness ≈0.4; paint strokes are albedo-only (decal, no relief).
- P4 rail: deep indigo, roughness 0.3; LEDs emissive cyan-white.
- P5 body: near-black matte → roughness ≈0.6, metalness 0.2; white printed logo.
- Mouthpieces: black glossy polymer (P3, P5), pale lilac-white polymer (P4), tank-integrated (P1/P2).

## L6 Color & finish
- P1 gradient across width: dark green #4b5d3c (edge) → light #dfe9cc (≈30%) → mid #a9bf8c (≈62%) → dark (edge). Finish metallic.
- P2: #3c1f8a → #c7aaff → #8e63ef → #3c1f8a. Finish satin/pearl.
- P3: #b9bac8 → #fbfbff → #e6e6ef → #a5a6b6. Finish satin.
- P4 strokes: violet #7c4dff, lavender #b9a4ff, deep #5b21b6.
- P5: #0a0a0e → #363642 → #060609; neon rim reflections (cyan left, magenta right) come from scene lighting, not albedo.

## L7 Identity-defining features
1. P1/P2 tapered translucent tank with visible chimney (the silhouette identifier of the LUMA line).
2. P3 black screen in the lower front with two "100" readouts.
3. P4 violet brush strokes + four rhombus LEDs on the lateral rail.
4. P5 large vertical "IGNITE" wordmark, all-black slim body.
5. Brand marks per model (vertical letter orientation on P3/P4/P5, horizontal on P1/P2).

## L8 Uncertainty
- Back faces of every pod are **hidden**; assume mirrored front (stylized).
- Exact depth (Z) is **undetermined** from a single frontal view; depths above are estimated from shading falloff.
- Mouthpiece cross-sections are **uncertain** (perspective + bloom).
- Output is declared **stylized/approximate**, not dimensionally accurate.
