import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compileRealityScene,
  SAMPLE_REALITY_COMPILER_JSON,
  serializeWorldToRealityJson,
} from './realityCompiler';
import {
  addNotebookCell,
  createNotebookFromTemplate,
  exportNotebookAsIpynb,
  moveNotebookCell,
  NOTEBOOK_TEMPLATES,
  parseIpynbFile,
  parsePlotPayloads,
  removeNotebookCell,
} from './scientificNotebook';

test('RealityCompiler validates sample JSON schema and computes bounding/draw-call stats', () => {
  const result = compileRealityScene(SAMPLE_REALITY_COMPILER_JSON);
  assert.equal(result.ok, true);
  assert.ok(result.compiledWorld);
  assert.equal(result.compiledWorld.objects.length, 3);
  assert.equal(result.compiledWorld.relations.length, 2);
  assert.ok(result.stats.estimatedDrawCalls >= 11);
  assert.ok(result.stats.boundingRadius > 0);

  const roundTrip = compileRealityScene(serializeWorldToRealityJson(result.compiledWorld));
  assert.equal(roundTrip.ok, true);
  assert.equal(roundTrip.compiledWorld?.title, result.compiledWorld.title);
});

test('RealityCompiler rejects malformed JSON, missing fields, cycles, dangling relations, and script injections', () => {
  const badSyntax = compileRealityScene('{ bad json');
  assert.equal(badSyntax.ok, false);
  assert.equal(badSyntax.compiledWorld, null);

  const cyclic = compileRealityScene({
    schemaVersion: '1.0',
    title: 'Cycle World',
    domain: 'Test',
    environment: { backgroundHex: '#060B16' },
    objects: [
      {
        id: 'a',
        name: 'Node A',
        parentId: 'b',
        visual: { shape: 'box', materialPreset: 'metallic', color: '#38BDF8', position: [0, 1, 0] },
      },
      {
        id: 'b',
        name: 'Node B',
        parentId: 'a',
        visual: { shape: 'box', materialPreset: 'metallic', color: '#10B981', position: [2, 1, 0] },
      },
    ],
    relations: [{ id: 'r1', fromId: 'a', toId: 'missing-node', label: 'bad' }],
  });
  assert.equal(cyclic.ok, false);
  assert.ok(cyclic.diagnostics.some((d) => d.message.includes('Cyclic parentId')));
  assert.ok(cyclic.diagnostics.some((d) => d.path.includes('toId')));

  const xssScene = compileRealityScene({
    schemaVersion: '1.0',
    title: '<script>alert(1)</script>',
    domain: 'Test',
    objects: [
      {
        id: 'n1',
        name: 'Node',
        visual: { shape: 'sphere', materialPreset: 'emissive', color: '#38BDF8', position: [0, 1, 0] },
      },
    ],
  });
  assert.equal(xssScene.ok, false);
  assert.ok(xssScene.diagnostics.some((d) => d.message.includes('Rejected executable script')));
});

test('ScientificNotebook templates, cell operations, nbformat export/import, and plot sanitization work deterministically', () => {
  const initial = createNotebookFromTemplate(NOTEBOOK_TEMPLATES[0].id);
  assert.equal(initial.length, 2);

  const added = addNotebookCell(initial, 'code', 'print(2 + 2)');
  assert.equal(added.length, 3);
  const moved = moveNotebookCell(added, added[2].id, 'up');
  assert.equal(moved[1].id, added[2].id);
  const trimmed = removeNotebookCell(moved, moved[1].id);
  assert.equal(trimmed.length, 2);

  const ipynb = exportNotebookAsIpynb('IRT Study', trimmed);
  const reimported = parseIpynbFile(ipynb);
  assert.equal(reimported.ok, true);
  if (reimported.ok) {
    assert.equal(reimported.cells.length, 2);
  }

  const sanitizedPlots = parsePlotPayloads([
    {
      kind: 'line',
      title: 'Valid Curve',
      series: [{ name: 's1', color: '#38BDF8', points: [{ x: 0, y: 1 }, { x: 1, y: Number.NaN }, { x: 2, y: 3 }] }],
    },
    {
      kind: 'png_base64',
      title: 'Injected PNG',
      pngBase64: '<script>bad</script>',
    },
    {
      kind: 'png_base64',
      title: 'Safe PNG',
      pngBase64: 'iVBORw0KGgoAAAANSUhEUg==',
    },
  ]);
  assert.equal(sanitizedPlots.length, 2);
  assert.equal(sanitizedPlots[0].series[0].points.length, 2);
  assert.equal(sanitizedPlots[1].kind, 'png_base64');
});
