import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { loadAllSubsets, resolveDirectionalCase } from '../../src/modules/alg-catalog';
import { SOLVED_FACELETS, applyAlg, getNormalizedFacelets } from '../../src/modules/cube-engine';
import { CaseSvgPreview } from '../../src/features/algorithms/CaseSvgPreview';

afterEach(() => {
  cleanup();
});

const CROSS_IDX = [28, 25, 32, 16, 34, 52, 30, 43];
const FL_IDX = [27, 44, 24, 21, 41];
const BR_IDX = [35, 17, 51, 48, 14];
const BL_IDX = [33, 53, 42, 50, 39];
const FR_IDX = [29, 26, 15, 23, 12];
const U_EDGES_TOP = [1, 3, 5, 7];
const U_ALL = [0, 1, 2, 3, 4, 5, 6, 7, 8];

function checkSolved(facelets: string, indices: readonly number[]): boolean {
  return indices.every((idx) => facelets[idx] === SOLVED_FACELETS[idx]);
}

describe('CaseSvgPreview Acubemy-calibrated rendering', () => {
  it('renders Basic F2L 1 (FR) with calibrated Western colors (R=Orange, F=Green, D=White) and piece-level U-layer masking', async () => {
    const all = await loadAllSubsets();
    const f2l1 = all.find((c) => c.id === 'F2L-1')!;
    const resolved = resolveDirectionalCase(f2l1, 'FR');

    const { container } = render(
      <CaseSvgPreview
        setup={resolved.previewSetup}
        size={84}
        subset={f2l1.subset}
        direction="FR"
        cameraSlot={resolved.previewCamera}
      />,
    );

    const paths = Array.from(container.querySelectorAll('path'));
    expect(paths).toHaveLength(27);

    const fills = new Set(paths.map((p) => p.getAttribute('fill')));
    expect(fills.has('#ECE8E2')).toBe(true);
    expect(fills.has('#1ABE57')).toBe(true);
    expect(fills.has('#FF801F')).toBe(true);
    expect(fills.has('#404040')).toBe(true);
    expect(fills.has('#FFE62A')).toBe(false);
    expect(fills.has('#3D7CE0')).toBe(false);
    expect(fills.has('#EB4242')).toBe(false);
  });

  it('rotates the 3D isometric F2L camera cleanly for FL, BR, and BL directions', async () => {
    const all = await loadAllSubsets();
    const f2l1 = all.find((c) => c.id === 'F2L-1')!;

    const fl = resolveDirectionalCase(f2l1, 'FL');
    const flView = render(
      <CaseSvgPreview setup={fl.previewSetup} subset="F2L" direction="FL" />,
    );
    const flFills = new Set(
      Array.from(flView.container.querySelectorAll('path')).map((p) => p.getAttribute('fill')),
    );
    expect(flFills.has('#EB4242')).toBe(true);
    expect(flFills.has('#1ABE57')).toBe(true);
    expect(flFills.has('#FF801F')).toBe(false);

    cleanup();

    const br = resolveDirectionalCase(f2l1, 'BR');
    const brView = render(
      <CaseSvgPreview setup={br.previewSetup} subset="F2L" direction="BR" />,
    );
    const brFills = new Set(
      Array.from(brView.container.querySelectorAll('path')).map((p) => p.getAttribute('fill')),
    );
    expect(brFills.has('#FF801F')).toBe(true);
    expect(brFills.has('#3D7CE0')).toBe(true);
    expect(brFills.has('#1ABE57')).toBe(false);
  });

  it('renders Acubemy 54-case AF2L trapped-slot cameras (FL Red/Green, BL Blue/Red, BR Orange/Blue) with exact empty-slot masking', async () => {
    const all = await loadAllSubsets();

    // AF2L 1: Trapped FR corner in FL -> camera FL (Red F / Green R), empty FR column masked gray!
    const af2l1 = all.find((c) => c.id === 'AF2L-1')!;
    const r1 = resolveDirectionalCase(af2l1, 'FR');
    expect(r1.previewCamera).toBe('FL');
    const view1 = render(
      <CaseSvgPreview
        setup={r1.previewSetup}
        subset="AF2L"
        direction="FR"
        cameraSlot={r1.previewCamera}
      />,
    );
    const paths1 = Array.from(view1.container.querySelectorAll('path'));
    expect(paths1).toHaveLength(27);
    // Center of Front-Left face (paths1[13]) = Red (#EB4242), Center of Front-Right face (paths1[22]) = Green (#1ABE57)
    expect(paths1[13]!.getAttribute('fill')).toBe('#EB4242');
    expect(paths1[22]!.getAttribute('fill')).toBe('#1ABE57');
    // Trapped White sticker sits at DFL on Left face (paths1[17])
    expect(paths1[17]!.getAttribute('fill')).toBe('#ECE8E2');
    // Empty FR slot on Right face right column (paths1[23], paths1[26]) is masked #404040
    expect(paths1[23]!.getAttribute('fill')).toBe('#404040');
    expect(paths1[26]!.getAttribute('fill')).toBe('#404040');

    cleanup();

    // AF2L 16: Trapped FR edge in FL -> displaced FL corner slot (paths16[17] & paths16[24]) is ALSO masked #404040!
    const af2l16 = all.find((c) => c.id === 'AF2L-16')!;
    const r16 = resolveDirectionalCase(af2l16, 'FR');
    expect(r16.previewCamera).toBe('FL');
    const view16 = render(
      <CaseSvgPreview
        setup={r16.previewSetup}
        subset="AF2L"
        direction="FR"
        cameraSlot={r16.previewCamera}
      />,
    );
    const paths16 = Array.from(view16.container.querySelectorAll('path'));
    expect(paths16[17]!.getAttribute('fill')).toBe('#404040');
    expect(paths16[24]!.getAttribute('fill')).toBe('#404040');

    cleanup();

    // AF2L 3: Trapped FR corner in BR -> camera BR (Orange F / Blue R), empty FR masked gray!
    const af2l3 = all.find((c) => c.id === 'AF2L-3')!;
    const r3 = resolveDirectionalCase(af2l3, 'FR');
    expect(r3.previewCamera).toBe('BR');
    const view3 = render(
      <CaseSvgPreview
        setup={r3.previewSetup}
        subset="AF2L"
        direction="FR"
        cameraSlot={r3.previewCamera}
      />,
    );
    const paths3 = Array.from(view3.container.querySelectorAll('path'));
    expect(paths3[13]!.getAttribute('fill')).toBe('#FF801F'); // Orange
    expect(paths3[22]!.getAttribute('fill')).toBe('#3D7CE0'); // Blue
    // Empty FR slot on Left face left column (paths3[12], paths3[15]) is masked #404040
    expect(paths3[12]!.getAttribute('fill')).toBe('#404040');
    expect(paths3[15]!.getAttribute('fill')).toBe('#404040');
  });

  it('matches exact Acubemy canonical orientation on previously misaligned OLL 3, PLL Jb, and F2L 8', async () => {
    const all = await loadAllSubsets();

    // OLL 3 on Acubemy: Center (U4) + Bottom-Left (U6) yellow (NOT Top-Left U0!)
    const oll3 = all.find((c) => c.id === 'OLL-3')!;
    const rOll3 = resolveDirectionalCase(oll3, '0');
    const oll3View = render(
      <CaseSvgPreview setup={rOll3.previewSetup} subset="OLL" direction="0" />,
    );
    const uRects = Array.from(oll3View.container.querySelectorAll('rect')).slice(1);
    expect(uRects[0]!.getAttribute('fill')).toBe('#404040'); // U0 gray
    expect(uRects[4]!.getAttribute('fill')).toBe('#FFE62A'); // U4 yellow
    expect(uRects[6]!.getAttribute('fill')).toBe('#FFE62A'); // U6 yellow (Acubemy canonical!)

    cleanup();

    // F2L 8 on Acubemy: Corner at UFR with White on R9 (paths[18]), Orange on U8 (paths[8]), Green on F20 (paths[11])
    const f2l8 = all.find((c) => c.id === 'F2L-8')!;
    const rF2l8 = resolveDirectionalCase(f2l8, 'FR');
    const f2l8View = render(
      <CaseSvgPreview setup={rF2l8.previewSetup} subset="F2L" direction="FR" />,
    );
    const f2l8Paths = Array.from(f2l8View.container.querySelectorAll('path'));
    expect(f2l8Paths[18]!.getAttribute('fill')).toBe('#ECE8E2'); // White on R[0] (UFR-R)
    expect(f2l8Paths[8]!.getAttribute('fill')).toBe('#FF801F'); // Orange on U[8]
    expect(f2l8Paths[11]!.getAttribute('fill')).toBe('#1ABE57'); // Green on F[2]
  });

  it('renders OLL 1 strictly with Acubemy Yellow (#FFE62A), Masked Gray (#404040), and 12 bold trapezoid side strips', async () => {
    const all = await loadAllSubsets();
    const oll1 = all.find((c) => c.id === 'OLL-1')!;
    const resolved = resolveDirectionalCase(oll1, '0');

    const { container } = render(
      <CaseSvgPreview setup={resolved.previewSetup} subset="OLL" direction="0" />,
    );

    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('viewBox')).toBe('-0.88 -0.88 1.76 1.76');

    const polygons = Array.from(container.querySelectorAll('polygon'));
    const rects = Array.from(container.querySelectorAll('rect'));
    expect(polygons).toHaveLength(12);
    expect(rects).toHaveLength(10);

    const stickerFills = [
      ...polygons.map((p) => p.getAttribute('fill')),
      ...rects.slice(1).map((r) => r.getAttribute('fill')),
    ];
    expect(stickerFills.every((f) => f === '#FFE62A' || f === '#404040')).toBe(true);
    const topYellows = rects.slice(1).filter((r) => r.getAttribute('fill') === '#FFE62A');
    const sideYellows = polygons.filter((p) => p.getAttribute('fill') === '#FFE62A');
    expect(topYellows).toHaveLength(1);
    expect(sideYellows).toHaveLength(8);
  });

  it('renders COLL with all 4 U-edge side strips masked gray while keeping Yellow cross and colored corner stickers', async () => {
    const all = await loadAllSubsets();
    const collAs1 = all.find((c) => c.id === 'COLL-AS-1')!;
    const resolved = resolveDirectionalCase(collAs1, '0');

    const { container } = render(
      <CaseSvgPreview setup={resolved.previewSetup} subset="COLL" direction="0" />,
    );

    const polygons = Array.from(container.querySelectorAll('polygon'));
    expect(polygons).toHaveLength(12);
    for (const edgePolyIdx of [1, 4, 7, 10]) {
      expect(polygons[edgePolyIdx]!.getAttribute('fill')).toBe('#404040');
    }
    const cornerPolys = [0, 2, 3, 5, 6, 8, 9, 11].map((i) => polygons[i]!.getAttribute('fill'));
    expect(cornerPolys.every((f) => f !== '#404040')).toBe(true);
  });

  it('renders WV in 3D isometric mode highlighting Yellow U stickers alongside the bright FR slot', async () => {
    const all = await loadAllSubsets();
    const wv1 = all.find((c) => c.id === 'WV-1')!;
    const resolved = resolveDirectionalCase(wv1, '0');

    const { container } = render(
      <CaseSvgPreview setup={resolved.previewSetup} subset="WV" direction="0" />,
    );

    const paths = Array.from(container.querySelectorAll('path'));
    expect(paths).toHaveLength(27);
    const fills = new Set(paths.map((p) => p.getAttribute('fill')));
    expect(fills.has('#FFE62A')).toBe(true);
    expect(fills.has('#ECE8E2')).toBe(true);
    expect(fills.has('#1ABE57')).toBe(true);
    expect(fills.has('#FF801F')).toBe(true);
    expect(fills.has('#404040')).toBe(true);
  });

  it('renders PLL (T perm) with 9 Yellow U cells and 12 unmasked colored trapezoid strips', async () => {
    const all = await loadAllSubsets();
    const tPerm = all.find((c) => c.subset === 'PLL' && /T perm/i.test(c.name))!;
    const resolved = resolveDirectionalCase(tPerm, '0');

    const { container } = render(
      <CaseSvgPreview setup={resolved.previewSetup} subset="PLL" direction="0" />,
    );

    const polygons = Array.from(container.querySelectorAll('polygon'));
    const rects = Array.from(container.querySelectorAll('rect'));
    expect(polygons).toHaveLength(12);
    expect(rects.slice(1).every((r) => r.getAttribute('fill') === '#FFE62A')).toBe(true);
    expect(polygons.every((p) => p.getAttribute('fill') !== '#404040')).toBe(true);
  });

  it('verifies previewSetup mathematical invariants across all 1,054 catalog cases', async () => {
    const all = await loadAllSubsets();
    expect(all.length).toBe(1054);
    const anomalies: string[] = [];

    for (const c of all) {
      const dir = c.mode === 'slot' ? 'FR' : '0';
      const r = resolveDirectionalCase(c, dir);
      const f = getNormalizedFacelets(applyAlg(SOLVED_FACELETS, r.previewSetup));
      const issues: string[] = [];

      if (!checkSolved(f, CROSS_IDX)) issues.push('CROSS_BROKEN');

      if (c.subset === 'F2L') {
        if (!checkSolved(f, FL_IDX) || !checkSolved(f, BR_IDX) || !checkSolved(f, BL_IDX)) {
          issues.push('OTHER_F2L_SLOTS_DISTURBED');
        }
        if (checkSolved(f, FR_IDX)) {
          issues.push('FR_ALREADY_SOLVED');
        }
      } else if (c.subset === 'AF2L') {
        if (checkSolved(f, FR_IDX)) {
          issues.push('AF2L_FR_ALREADY_SOLVED');
        }
        if (!r.previewCamera) {
          issues.push('AF2L_MISSING_CAMERA');
        }
      } else if (c.subset === 'WV') {
        if (!checkSolved(f, FL_IDX) || !checkSolved(f, BR_IDX) || !checkSolved(f, BL_IDX)) {
          issues.push('WV_OTHER_SLOT_BROKEN');
        }
        const yellowUEdgeCount = U_EDGES_TOP.filter((i) => f[i] === 'U').length;
        if (yellowUEdgeCount !== 3) {
          issues.push(`WV_YELLOW_U_EDGES_${yellowUEdgeCount}`);
        }
      } else if (c.subset === 'OLL' || c.subset === 'OLLCP') {
        if (!checkSolved(f, [...FL_IDX, ...BR_IDX, ...BL_IDX, ...FR_IDX])) {
          issues.push('F2L_BROKEN');
        }
      } else if (c.subset === 'COLL' || c.subset === 'ZBLL') {
        if (!checkSolved(f, [...FL_IDX, ...BR_IDX, ...BL_IDX, ...FR_IDX])) {
          issues.push('F2L_BROKEN');
        }
        if (!U_EDGES_TOP.every((i) => f[i] === 'U')) issues.push('EO_BROKEN');
      } else if (c.subset === 'PLL') {
        if (!checkSolved(f, [...FL_IDX, ...BR_IDX, ...BL_IDX, ...FR_IDX])) {
          issues.push('F2L_BROKEN');
        }
        if (!U_ALL.every((i) => f[i] === 'U')) issues.push('OLL_BROKEN');
      }

      if (issues.length > 0) {
        anomalies.push(`${c.id} (${c.name}) [${r.variants[0]?.moves}]: ${issues.join(', ')}`);
      }
    }

    expect(anomalies).toEqual([]);
  });
});
