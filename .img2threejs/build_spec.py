"""Author the Vapor073 pod-lineup sculpt spec from the starter template + image analysis.

Keeps every reconstruction decision in the spec (not only in site code)."""
import copy, json
from pathlib import Path

HERE = Path(__file__).parent
spec = json.loads((HERE / 'starter-spec.json').read_text(encoding='utf-8'))
T_COMP = copy.deepcopy(next(c for c in spec['componentTree'] if c['id'] == 'root'))
T_MAT = copy.deepcopy(spec['materials'][0])


def rgba(h, a=1.0):
    h = h.lstrip('#'); return f"rgba({int(h[0:2],16)}, {int(h[2:4],16)}, {int(h[4:6],16)}, {a})"


def pbr(mid):
    p = HERE / f'pbr-{mid}.json'
    if not p.exists():
        return None
    d = json.loads(p.read_text(encoding='utf-8'))
    return {"version": "1", "sourceImage": d['sourceImage'], "extractor": "extract_pbr_evidence.py",
            "method": "reference-pixel-extraction", "verdict": d['verdict'], "usable": d['ok'] and d['verdict'] == 'pass',
            "confidence": d['confidence'], "estimatedFidelity": d['estimatedFidelity'], "targetThreshold": 0.7,
            "palette": d['palette'], "maps": d['maps'], "hardLimit": d.get('limitation', 'single-image inference')}


# ---------------- materials ----------------
MATS = [
    # id, name, crop-evidence, class, base, secondary, rough, metal, extras
    ('lumma20-metal', 'Lumma 20K anodized green', 'lumma20-body', 'metal', '#a9bf8c', ['#4b5d3c', '#dfe9cc'], .35, .6, {}),
    ('lumma40-pearl', 'Lumma 40K pearl violet', 'lumma40-body', 'plastic', '#8e63ef', ['#3c1f8a', '#c7aaff'], .3, .3, {'clearcoat': .6}),
    ('tank-green', 'Tinted tank polymer (green)', 'lumma20-tank', 'glass', '#6f9a64', ['#cfe8b8'], .15, 0, {'transmission': .6, 'ior': 1.45}),
    ('tank-violet', 'Tinted tank polymer (violet)', 'lumma40-tank', 'glass', '#7a4dff', ['#d4c2ff'], .15, 0, {'transmission': .6, 'ior': 1.45}),
    ('te30-satin', 'TE30K satin white/silver', 'te30-body', 'plastic', '#e6e6ef', ['#b9bac8', '#fbfbff'], .35, .15, {}),
    ('screen-glass', 'Gloss display glass', 'te30-screen', 'glass', '#09090f', ['#eaf8ff'], .08, 0, {'clearcoat': 1}),
    ('ice40-satin', 'Icekng satin white', 'ice40-body', 'plastic', '#f1eefb', ['#7c4dff', '#b9a4ff', '#5b21b6'], .4, 0, {}),
    ('ice40-rail', 'Icekng indigo rail', 'ice40-rail', 'plastic', '#2a1a7a', ['#1d1160', '#3a24a8'], .3, .1, {}),
    ('led-emissive', 'Cyan LED emissive', 'ice40-rail', 'glass', '#9ff0ff', ['#38e1ff'], .2, 0, {'emissive': '#38e1ff'}),
    ('v155-matte', 'Ignite matte black', 'v155-body', 'plastic', '#1b1b23', ['#0a0a0e', '#363642'], .6, .2, {}),
    ('mouthpiece-black', 'Gloss black polymer', 'mouthpiece-black', 'plastic', '#0b0b10', ['#2b2b33'], .25, 0, {}),
    ('mouthpiece-lilac', 'Pale lilac polymer', 'ice40-body', 'plastic', '#ece8f8', ['#ffffff'], .35, 0, {}),
]
materials = []
for mid, name, crop, cls, base, sec, rough, metal, ex in MATS:
    m = copy.deepcopy(T_MAT)
    m.update(id=mid, name=name, baseColor=base, color=base,
             type='physical' if (ex.get('transmission') or ex.get('clearcoat')) else 'standard',
             shaderModel='MeshPhysicalMaterial' if (ex.get('transmission') or ex.get('clearcoat')) else 'MeshStandardMaterial')
    m['albedo'] = {'dominant': base, 'secondary': sec, 'samplingNotes': f'Sampled from crop crops/{crop}.png; neon rim light excluded from albedo.'}
    m['colorVariation'] = {'palette': [base] + sec, 'pattern': 'linear-gradient-across-width', 'amplitude': .12, 'heightCorrelation': 0}
    m['roughness'] = {'base': rough, 'variation': .05, 'map': 'independent-procedural-field', 'localResponse': 'lower on the vertical highlight band, higher at the base edge'}
    m['metalness'] = {'base': metal, 'variation': 0}
    for k, v in ex.items():
        m[k] = v
    m['ambientOcclusion'] = {'cavityStrength': .3, 'contactShadowBias': .4, 'notes': 'Darken mouthpiece socket seam, tank/body seam and screen/rail recesses.'}
    m['wear'] = {'edgeWear': .05, 'scratches': [], 'chips': []}
    m['dirt'] = {'amount': .02, 'cavityBias': .5, 'color': '#1a1622'}
    m['localOverrides'] = []
    ref = pbr(crop)
    if ref:
        m['referencePbr'] = ref
    m['notes'] = 'Image-derived; stylized product shell. Back face mirrored from front (hidden in reference).'
    materials.append(m)

byid = {m['id']: m for m in materials}
byid['lumma20-metal']['localOverrides'] = [{'id': 'lumma-print', 'kind': 'decal', 'region': 'front face upper body', 'color': '#ffffff', 'roughness': .3, 'notes': 'DINNER Lady wordmark + vertical LUMA'}]
byid['lumma40-pearl']['localOverrides'] = [{'id': 'lumma40-print', 'kind': 'decal', 'region': 'front face upper body', 'color': '#ffffff', 'roughness': .25, 'notes': 'DINNER Lady wordmark + vertical LUMA'}]
byid['te30-satin']['localOverrides'] = [{'id': 'elfbar-print', 'kind': 'decal', 'region': 'front face, vertical', 'color': '#1d1d26', 'roughness': .35, 'notes': 'ELFBAR vertical + TE30K'}]
byid['screen-glass']['localOverrides'] = [{'id': 'screen-digits', 'kind': 'emissive', 'region': 'screen right half', 'color': '#eaf8ff', 'roughness': .08, 'notes': '"100" battery + "100" liquid readouts, cyan icons'}]
byid['ice40-satin']['localOverrides'] = [{'id': 'brush-strokes', 'kind': 'decal', 'region': 'front face diagonal band', 'color': '#7c4dff', 'roughness': .38, 'notes': '5 violet/lavender strokes bottom-left to top-right'},
                                         {'id': 'icekng-print', 'kind': 'decal', 'region': 'front face', 'color': '#6a48e0', 'roughness': .4, 'notes': 'ELFBAR vertical + ICEKNG'}]
byid['v155-matte']['localOverrides'] = [{'id': 'ignite-print', 'kind': 'decal', 'region': 'front face full height', 'color': '#f5f5fa', 'roughness': .4, 'notes': 'IGNITE vertical wordmark + V155'},
                                        {'id': 'neon-rim', 'kind': 'gloss', 'region': 'lateral edges', 'color': '#ff3fa4', 'roughness': .2, 'notes': 'rim light reflection (scene lighting, not albedo)'}]
spec['materials'] = materials


# ---------------- components ----------------
def comp(cid, name, level, parent, primitive, topo, mat, dims, pos, recipe, feats=(), role='body', importance=.8, extra=None):
    c = copy.deepcopy(T_COMP)
    c.update(id=cid, name=name, level=level, role=role, importance=importance, confidence=.75, primitive=primitive,
             topologyClass=topo, parent=parent, material=mat, materialLayers=[mat], fidelityTier='form')
    c['topologyRationale'] = {'assembled-solid': 'Rigid moulded shell; one continuous filleted volume per part.',
                              'continuous-sculpt': 'Lofted superellipse tank: continuous taper, not a box.',
                              'conforming-shell': 'Flush inset panel thinner than 3% of body depth.'}.get(topo, 'Rigid part.')
    c['dimensions'] = {'width': dims[0], 'height': dims[1], 'depth': dims[2], 'units': 'relative-to-device-height', 'confidence': .7}
    c['transform'] = {'position': pos, 'rotation': [0, 0, 0], 'scale': [1, 1, 1]}
    c['geometryDescriptor']['edgeTreatment'] = {'type': 'fillet', 'bevelRadius': round(min(dims[0], dims[2]) * .25, 3), 'segments': 6}
    c['geometryDescriptor']['topologyIntent'] = 'rounded-rect extrude with fillet' if primitive != 'lathe' else 'lofted superellipse rings'
    c['attachment'] = None if parent is None else {'parentSocket': f'{parent}-top' if 'mouth' in cid or 'tank' in cid else f'{parent}-front',
                                                   'contactType': 'socket' if 'mouth' in cid else ('embed' if level != 'macro' else 'overlap'),
                                                   'localStart': [0, -dims[1] / 2, 0], 'localEnd': [0, dims[1] / 2, 0],
                                                   'embedDepth': .01, 'gapTolerance': .002, 'notes': 'flush; no floating parts'}
    c['colorMaterialRecipe'] = recipe
    c['localFeatures'] = [{'id': f, 'description': f} for f in feats]
    c['evidenceRefs'] = [f'view-{cid.split("-")[0]}']
    c['actionProfile']['animationRole'] = 'root' if parent is None else 'rigid-child'
    c['actionProfile']['sockets'] = [{'id': f'{cid}-top', 'localPosition': [0, dims[1] / 2, 0]}, {'id': f'{cid}-front', 'localPosition': [0, 0, dims[2] / 2]}] if level == 'macro' else []
    if extra:
        c.update(extra)
    return c


def rec(cls, dom, sec, stops=None, conf=.8):
    r = {'dominantAlbedo': rgba(dom), 'secondaryAlbedo': rgba(sec), 'materialClass': cls, 'materialClassConfidence': conf}
    if stops:
        r['colorGradient'] = {'type': 'linear', 'axis': 'x', 'stops': [{'position': p, 'color': rgba(c)} for p, c in stops]}
    return r


C = []
# P1 / P2 LUMA family (x spacing only for review layout; site places each pod individually)
for key, x, mat, tank, dom, lo, hi in (('lumma20', -2, 'lumma20-metal', 'tank-green', '#a9bf8c', '#4b5d3c', '#dfe9cc'),
                                       ('lumma40', -1, 'lumma40-pearl', 'tank-violet', '#8e63ef', '#3c1f8a', '#c7aaff')):
    cls = 'metal' if key == 'lumma20' else 'plastic'
    C.append(comp(f'{key}-body', f'{key} body', 'macro', None, 'extrude', 'assembled-solid', mat, [.48, .58, .30], [x, .29, 0],
                  rec(cls, dom, hi, [(0, lo), (.3, hi), (.62, dom), (1, lo)]), feats=[f'{key}-print' if key == 'lumma40' else 'lumma-print'], importance=1))
    C.append(comp(f'{key}-tank', f'{key} tank', 'meso', f'{key}-body', 'lathe', 'continuous-sculpt', tank, [.40, .40, .25], [0, .49, 0],
                  rec('glass', '#6f9a64' if key == 'lumma20' else '#7a4dff', '#ffffff'), importance=.9))
    C.append(comp(f'{key}-chimney', f'{key} chimney', 'micro', f'{key}-tank', 'cylinder', 'assembled-solid', 'mouthpiece-black', [.07, .30, .07], [0, 0, 0],
                  rec('plastic', '#0b0b10', '#2b2b33'), feats=['tank-chimney'] if key == 'lumma20' else ['tank-chimney-40'], role='detail', importance=.6))
    C.append(comp(f'{key}-seam', f'{key} shoulder seam', 'micro', f'{key}-body', 'torus', 'assembled-solid', mat, [.48, .012, .30], [0, .29, 0],
                  rec(cls, lo, dom), feats=['shoulder-seam'] if key == 'lumma20' else ['shoulder-seam-40'], role='detail', importance=.5))
# P3
C.append(comp('te30-body', 'TE30K body', 'macro', None, 'extrude', 'assembled-solid', 'te30-satin', [.46, .82, .24], [0, .41, 0],
              rec('plastic', '#e6e6ef', '#fbfbff', [(0, '#b9bac8'), (.28, '#fbfbff'), (.64, '#e6e6ef'), (1, '#a5a6b6')]), feats=['elfbar-print'], importance=1))
C.append(comp('te30-mouth', 'TE30K mouthpiece', 'meso', 'te30-body', 'extrude', 'assembled-solid', 'mouthpiece-black', [.16, .17, .14], [0, .9, 0], rec('plastic', '#0b0b10', '#2b2b33')))
C.append(comp('te30-screen', 'TE30K display', 'meso', 'te30-body', 'extrude', 'conforming-shell', 'screen-glass', [.32, .19, .006], [0, .2, .12], rec('glass', '#09090f', '#eaf8ff'), feats=['screen-digits'], importance=.95))
# P4
C.append(comp('ice40-body', 'Icekng body', 'macro', None, 'extrude', 'assembled-solid', 'ice40-satin', [.50, .80, .28], [1, .4, 0],
              rec('plastic', '#f1eefb', '#7c4dff', [(0, '#c9c3e3'), (.3, '#ffffff'), (.7, '#f1eefb'), (1, '#c9c3e3')]), feats=['brush-strokes', 'icekng-print'], importance=1))
C.append(comp('ice40-mouth', 'Icekng mouthpiece', 'meso', 'ice40-body', 'extrude', 'assembled-solid', 'mouthpiece-lilac', [.20, .16, .16], [0, .88, 0], rec('plastic', '#ece8f8', '#ffffff')))
C.append(comp('ice40-rail', 'Icekng LED rail', 'meso', 'ice40-body', 'extrude', 'assembled-solid', 'ice40-rail', [.06, .70, .2], [.24, 0, 0], rec('plastic', '#2a1a7a', '#3a24a8'), importance=.9))
C.append(comp('ice40-leds', 'Icekng LED rhombus group', 'micro', 'ice40-rail', 'box', 'assembled-solid', 'led-emissive', [.035, .035, .01], [.03, 0, 0], rec('glass', '#9ff0ff', '#38e1ff'), feats=['led-rhombus-x4'], role='detail', importance=.85))
# P5
C.append(comp('v155-body', 'Ignite V155 body', 'macro', None, 'extrude', 'assembled-solid', 'v155-matte', [.36, .82, .22], [2, .41, 0],
              rec('plastic', '#1b1b23', '#363642', [(0, '#0a0a0e'), (.3, '#363642'), (.6, '#1b1b23'), (1, '#060609')]), feats=['ignite-print'], importance=1))
C.append(comp('v155-mouth', 'Ignite mouthpiece', 'meso', 'v155-body', 'extrude', 'assembled-solid', 'mouthpiece-black', [.18, .17, .14], [0, .9, 0], rec('plastic', '#0b0b10', '#2b2b33')))
spec['componentTree'] = C

spec['repetitionSystems'] = [{'id': 'led-rhombus-array', 'componentRef': 'ice40-leds', 'pattern': 'linear', 'axis': 'y', 'count': 4, 'spacing': .11,
                              'geometry': 'rhombus (box rotated 45deg about Z)', 'instances': 4, 'buildsGeometry': True, 'realization': 'instanced-mesh',
                              'jitter': {'position': 0, 'rotation': 0, 'scale': 0}, 'evidenceRefs': ['view-ice40']}]

# ---------------- assessment fixes ----------------
ps = spec['preSpecAssessment']
ps['complexity']['scores'] = {'silhouetteComplexity': 1, 'componentCount': 2, 'hierarchyDepth': 2, 'repetitionDensity': 1, 'materialLayerCount': 2, 'localDetailDensity': 2, 'occlusionRisk': 1}
spec['assumptions'] = list(spec.get('assumptions') or []) + [
    'Depth (Z) per body estimated from shading falloff: P1/P2 0.30H, P3 0.24H, P4 0.28H, P5 0.22H.',
    'Back faces carry no graphics; mirrored front shell.',
    'Mouthpiece cross-section: tapered rounded rectangle.',
    'Output is stylized/approximate, not dimensionally accurate.']
ps['unknownsToResolveBeforeImplementation'] = []
ps['detailInventory']['details'] = [
    {'id': 'tank-chimney', 'kind': 'contour', 'note': 'chimney visible through translucent tank', 'mapsTo': {'ref': 'tank-chimney'}},
    {'id': 'shoulder-seam', 'kind': 'seam', 'note': 'tank/body join', 'mapsTo': {'ref': 'shoulder-seam'}},
    {'id': 'screen-digits', 'kind': 'emissive', 'note': '"100"/"100" readout', 'mapsTo': {'ref': 'screen-digits'}},
    {'id': 'brush-strokes', 'kind': 'decal', 'note': 'violet strokes', 'mapsTo': {'ref': 'brush-strokes'}},
    {'id': 'led-rhombus-x4', 'kind': 'emissive', 'note': 'four rhombus LEDs', 'mapsTo': {'ref': 'led-rhombus-x4'}},
    {'id': 'brand-marks', 'kind': 'linework', 'note': 'printed brand marks', 'mapsTo': {'ref': 'ignite-print'}},
    {'id': 'rim-reflections', 'kind': 'gloss', 'note': 'neon rim highlight on edges', 'mapsTo': {'ref': 'neon-rim'}}]
spec['preSpecAssessment'] = ps

spec['featureReviewTargets'] = [
    {'id': 'lumma-tank-silhouette', 'name': 'LUMA tapered translucent tank over rounded body', 'tier': 'critical', 'passIds': ['blockout', 'structural-pass', 'form-refinement'], 'minimumScore': .75, 'mustPass': True, 'componentRefs': ['lumma20-body', 'lumma20-tank', 'lumma40-body', 'lumma40-tank'], 'evidenceRefs': ['view-lumma20', 'view-lumma40']},
    {'id': 'box-pod-proportions', 'name': 'Box pod width/height/depth ratios + tapered mouthpieces', 'tier': 'critical', 'passIds': ['blockout', 'structural-pass'], 'minimumScore': .75, 'mustPass': True, 'componentRefs': ['te30-body', 'ice40-body', 'v155-body', 'te30-mouth', 'ice40-mouth', 'v155-mouth'], 'evidenceRefs': ['view-te30', 'view-ice40', 'view-v155']},
    {'id': 'te30-display', 'name': 'TE30K lower-front display with two readouts', 'tier': 'critical', 'passIds': ['structural-pass', 'material-pass'], 'minimumScore': .7, 'mustPass': True, 'componentRefs': ['te30-screen'], 'evidenceRefs': ['view-te30']},
    {'id': 'ice40-strokes-leds', 'name': 'Icekng violet brush strokes + rail with 4 rhombus LEDs', 'tier': 'critical', 'passIds': ['structural-pass', 'material-pass'], 'minimumScore': .7, 'mustPass': True, 'componentRefs': ['ice40-body', 'ice40-rail', 'ice40-leds'], 'evidenceRefs': ['view-ice40']},
    {'id': 'finish-palette', 'name': 'Per-model finish: anodized green, pearl violet, satin white, matte black', 'tier': 'critical', 'passIds': ['material-pass', 'lighting-pass'], 'minimumScore': .7, 'mustPass': True, 'componentRefs': ['lumma20-body', 'lumma40-body', 'te30-body', 'ice40-body', 'v155-body'], 'evidenceRefs': ['view-lumma20', 'view-v155']},
    {'id': 'brand-marks', 'name': 'Brand wordmarks orientation (horizontal LUMA, vertical ELFBAR/IGNITE)', 'tier': 'important', 'passIds': ['material-pass'], 'minimumScore': .6, 'mustPass': False, 'componentRefs': ['lumma20-body', 'te30-body', 'v155-body'], 'evidenceRefs': ['view-te30']},
]
spec['viewEvidence'] = [{'id': f'view-{k}', 'view': 'front', 'imageRegion': {'x': x / 768, 'y': y / 1376, 'width': w / 768, 'height': h / 1376, 'units': 'normalized'},
                         'observations': [o], 'confidence': .75} for k, (x, y, w, h), o in [
    ('lumma20', (60, 770, 150, 320), 'green metallic body, translucent tank, chimney'),
    ('lumma40', (180, 810, 170, 420), 'violet pearl body, translucent tank'),
    ('te30', (315, 795, 160, 330), 'white box, black mouthpiece, display lower front'),
    ('ice40', (450, 870, 175, 330), 'white box, violet strokes, side LED rail'),
    ('v155', (585, 795, 180, 340), 'black slim box, IGNITE vertical')]] + [{'id': 'full-object', 'view': 'primary', 'imageRegion': {'x': 0, 'y': .55, 'width': 1, 'height': .35, 'units': 'normalized'}, 'observations': ['five pods on pedestals'], 'confidence': .8}]
spec['silhouette'] = {'boundingShape': 'five upright capsules/boxes, height ~ 2-2.8x width', 'aspectRatios': [{'pod': 'lumma', 'hw': 2.1}, {'pod': 'te30', 'hw': 2.2}, {'pod': 'ice40', 'hw': 2.0}, {'pod': 'v155', 'hw': 2.8}],
                      'symmetry': 'bilateral (front-back plane)', 'dominantCurves': ['tank taper', 'body shoulder fillet'], 'negativeSpaces': ['gap between tank and chimney'], 'landmarks': ['mouthpiece tip', 'screen', 'LED rail']}
spec['lightingFromPhoto'] = [
    {'id': 'key', 'type': 'directional', 'color': '#e9e4ff', 'intensity': 2.2, 'direction': [-.4, -.6, -.7], 'castShadow': False, 'notes': 'soft overhead studio key'},
    {'id': 'fill', 'type': 'hemisphere', 'color': '#5d5cff', 'groundColor': '#08070f', 'intensity': .6, 'notes': 'deep indigo ambient'},
    {'id': 'rim-left', 'type': 'point', 'color': '#38e1ff', 'intensity': 3, 'position': [-2, .5, -1], 'notes': 'cyan neon rim (poster left)'},
    {'id': 'rim-right', 'type': 'point', 'color': '#ff3fa4', 'intensity': 3, 'position': [2, .5, -1], 'notes': 'magenta neon rim (poster right)'},
    {'id': 'exposure', 'type': 'renderer', 'toneMapping': 'ACESFilmic', 'exposure': 1.05, 'notes': 'ACES filmic tone mapping, exposure 1.05, sRGB output'},
    {'id': 'contact', 'type': 'contact shadow', 'notes': 'soft radial ground shadow / contact shadow disc under each pod (pedestal glow plane)'},
    {'id': 'env', 'type': 'environment', 'source': 'RoomEnvironment (PMREM)', 'intensity': .8, 'notes': 'reflections for anodized/pearl/glass'}]
spec['performanceBudget'].update(targetTriangles=40000, maxDrawCalls=60, fpsTarget=60)
for bp in spec['buildPasses']:
    bp['componentRefs'] = [c['id'] for c in C if bp['id'] != 'blockout' or c['level'] == 'macro']
(HERE / 'object-sculpt-spec.json').write_text(json.dumps(spec, ensure_ascii=False, indent=2), encoding='utf-8')
print('spec written', len(C), 'components', len(materials), 'materials')
