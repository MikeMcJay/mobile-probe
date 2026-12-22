import assert from 'node:assert/strict';
import test from 'node:test';
import sharp from 'sharp';
import { diffImageBuffers, toGrayscaleFrame } from '../src/diff/frame-diff.js';
import { computeFrameChangePct, waitUntilSettled } from '../src/diff/settle.js';
import { compactUiDiff, diffUiTrees, parseAndroidUiXml, parseWdaXml } from '../src/diff/ui-diff.js';
import { IosWdaDriver } from '../src/drivers/ios-wda.js';

/** Generates a textured grayscale PNG (like a simplified map) shifted by (shiftX, shiftY). */
async function makeSyntheticMapPng(
  width: number,
  height: number,
  shiftX = 0,
  shiftY = 0
): Promise<Buffer> {
  const buf = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const mx = x - shiftX;
      const my = y - shiftY;
      // Non-repeating grid + diagonal road pattern so translation is unambiguous
      const roadH = Math.abs((my % 90) - 45) < 4 ? 220 : 0;
      const roadV = Math.abs((mx % 110) - 55) < 4 ? 190 : 0;
      const park = mx > 120 && mx < 220 && my > 140 && my < 240 ? 140 : 0;
      const block = ((Math.floor(mx / 55) * 37 + Math.floor(my / 45) * 73) & 0x7f) + 40;
      const idx = (y * width + x) * 3;
      const base = Math.min(255, Math.max(roadH, roadV, park, block));
      buf[idx] = base;
      buf[idx + 1] = base;
      buf[idx + 2] = base;
    }
  }
  return sharp(buf, { raw: { width, height, channels: 3 } }).png().toBuffer();
}

test('diffImageBuffers reports no change for identical frames', async () => {
  const img = await makeSyntheticMapPng(360, 480, 0, 0);
  const res = await diffImageBuffers(img, img, {}, { expectedDirection: 'left' });
  assert.equal(res.changedPct, 0);
  assert.equal(res.motion.dx, 0);
  assert.equal(res.motion.dy, 0);
  assert.equal(res.movedExpectedDir, false);
});

test('diffImageBuffers detects horizontal pan matching swipe_left', async () => {
  const before = await makeSyntheticMapPng(360, 480, 0, 0);
  // Content shifted 40px to the left (dx = -40) when user swipes left
  const after = await makeSyntheticMapPng(360, 480, -40, 0);
  const res = await diffImageBuffers(before, after, {}, { expectedDirection: 'left' });
  assert.ok(res.changedPct > 20, `expected >20% changed, got ${res.changedPct}`);
  assert.ok(
    Math.abs(res.motion.dx - -40) <= 6,
    `expected dx near -40, got ${res.motion.dx}`
  );
  assert.ok(Math.abs(res.motion.dy) <= 6, `expected dy near 0, got ${res.motion.dy}`);
  assert.equal(res.movedExpectedDir, true);
});

test('diffImageBuffers rejects wrong direction', async () => {
  const before = await makeSyntheticMapPng(360, 480, 0, 0);
  const after = await makeSyntheticMapPng(360, 480, 40, 0);
  const res = await diffImageBuffers(before, after, {}, { expectedDirection: 'left' });
  assert.equal(res.movedExpectedDir, false);
});

test('parseAndroidUiXml compacts nodes and diffUiTrees detects changes', () => {
  const beforeXml = `
    <hierarchy rotation="0">
      <node class="android.widget.FrameLayout" bounds="[0,0][1080,2400]" clickable="false" scrollable="false" enabled="true" checked="false" focused="false">
        <node class="android.widget.Button" text="Search" resource-id="com.example:id/search" bounds="[40,100][300,200]" clickable="true" scrollable="false" enabled="true" checked="false" focused="false" />
        <node class="android.widget.TextView" text="Old Label" bounds="[40,300][400,360]" clickable="false" scrollable="false" enabled="true" checked="false" focused="false" />
      </node>
    </hierarchy>
  `;
  const afterXml = `
    <hierarchy rotation="0">
      <node class="android.widget.FrameLayout" bounds="[0,0][1080,2400]" clickable="false" scrollable="false" enabled="true" checked="false" focused="false">
        <node class="android.widget.Button" text="Search here" resource-id="com.example:id/search" bounds="[40,100][340,200]" clickable="true" scrollable="false" enabled="true" checked="false" focused="false" />
        <node class="android.widget.TextView" text="New Label" bounds="[40,300][400,360]" clickable="false" scrollable="false" enabled="true" checked="false" focused="false" />
      </node>
    </hierarchy>
  `;

  const before = parseAndroidUiXml(beforeXml);
  const after = parseAndroidUiXml(afterXml);

  // Empty FrameLayout container should have been stripped
  assert.equal(before.length, 2);
  assert.equal(before[0].id, 'e1');
  assert.equal(before[0].role, 'Button');

  const diff = diffUiTrees(before, after);
  assert.equal(diff.hasChanges, true);
  assert.equal(diff.added.length, 1);
  assert.equal(diff.removed.length, 1);
  assert.equal(diff.changed.length, 1);
  assert.equal(diff.changed[0].changes.text.after, 'Search here');
});

test('parseWdaXml extracts visible labeled nodes and shortens role names', () => {
  const xml = `
    <XCUIElementTypeApplication type="XCUIElementTypeApplication" name="Maps" x="0" y="0" width="390" height="844" visible="true" enabled="true">
      <XCUIElementTypeOther type="XCUIElementTypeOther" x="0" y="0" width="390" height="844" visible="true" enabled="true">
        <XCUIElementTypeButton type="XCUIElementTypeButton" name="search_btn" label="Search" x="16" y="60" width="358" height="44" visible="true" enabled="true" />
        <XCUIElementTypeStaticText type="XCUIElementTypeStaticText" value="Hidden" x="0" y="0" width="100" height="20" visible="false" enabled="true" />
      </XCUIElementTypeOther>
    </XCUIElementTypeApplication>
  `;
  const nodes = parseWdaXml(xml);
  assert.equal(nodes.length, 2);
  assert.equal(nodes[0].role, 'Application');
  assert.equal(nodes[0].resourceId, 'Maps');
  assert.equal(nodes[1].role, 'Button');
  assert.equal(nodes[1].contentDesc, 'Search');
  assert.equal(nodes[1].resourceId, 'search_btn');
});

test('IosWdaDriver interacts with WDA endpoints and reuses session', async () => {
  const calls: Array<{ method: string; url: string; body?: unknown }> = [];
  const fakePng = await makeSyntheticMapPng(60, 60, 0, 0);

  const mockFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ method, url, body });

    if (url.endsWith('/status')) {
      return new Response(
        JSON.stringify({
          sessionId: 'sess-123',
          value: { ready: true, os: { name: 'iOS', version: '18.2' } },
        }),
        { status: 200 }
      );
    }
    if (url.endsWith('/screenshot')) {
      return new Response(JSON.stringify({ value: fakePng.toString('base64') }), {
        status: 200,
      });
    }
    if (url.endsWith('/source')) {
      return new Response(
        JSON.stringify({
          value:
            '<XCUIElementTypeButton type="XCUIElementTypeButton" label="Go" x="10" y="20" width="80" height="40" visible="true" enabled="true" />',
        }),
        { status: 200 }
      );
    }
    if (url.includes('/session/sess-123/actions')) {
      return new Response(JSON.stringify({ value: null }), { status: 200 });
    }
    if (url.includes('/session/sess-123/wda/pressButton')) {
      return new Response(JSON.stringify({ value: null }), { status: 200 });
    }
    return new Response('not found', { status: 404 });
  };

  const driver = new IosWdaDriver({
    baseUrl: 'http://127.0.0.1:8100',
    fetchImpl: mockFetch,
  });

  const devices = await driver.listDevices();
  assert.equal(devices.length, 1);
  assert.equal(devices[0].kind, 'physical');
  assert.equal(devices[0].platform, 'ios');

  const png = await driver.captureScreen(devices[0].id);
  assert.equal(png.equals(fakePng), true);

  const tree = await driver.getUiTree(devices[0].id);
  assert.equal(tree.length, 1);
  assert.equal(tree[0].contentDesc, 'Go');

  await driver.tap(devices[0].id, 100, 200);
  await driver.swipe(devices[0].id, 300, 400, 100, 400, 250);
  await driver.pressKey(devices[0].id, 'home');

  const statusCalls = calls.filter((c) => c.url.endsWith('/status'));
  // 1 for listDevices + 1 to pick up sessionId on first action (reused afterward)
  assert.equal(statusCalls.length, 2);
});

test('waitUntilSettled stops once consecutive frames match', async () => {
  const pngA = await makeSyntheticMapPng(120, 120, 0, 0);
  const pngB = await makeSyntheticMapPng(120, 120, -15, 0);
  const pngC = await makeSyntheticMapPng(120, 120, -25, 0);

  const frameA = await toGrayscaleFrame(pngA);
  const frameB = await toGrayscaleFrame(pngB);
  const frameC = await toGrayscaleFrame(pngC);

  assert.ok(computeFrameChangePct(frameA, frameB) > 10);
  assert.equal(computeFrameChangePct(frameC, frameC), 0);

  const sequence = [
    { png: pngA, frame: frameA },
    { png: pngB, frame: frameB },
    { png: pngC, frame: frameC },
    { png: pngC, frame: frameC },
  ];

  let idx = 0;
  let fakeTime = 0;
  const result = await waitUntilSettled(
    async () => sequence[Math.min(idx++, sequence.length - 1)],
    { timeoutMs: 1000, intervalMs: 100, thresholdPct: 0.5 },
    async (ms) => {
      fakeTime += ms;
    },
    () => fakeTime
  );

  assert.equal(result.settled, true);
  assert.equal(result.framesCaptured, 4);
  assert.equal(result.settledInMs, 300);
  assert.equal(result.lastDiffPct, 0);
});

test('waitUntilSettled reports unsettled when timeout expires', async () => {
  const pngA = await makeSyntheticMapPng(120, 120, 0, 0);
  const pngB = await makeSyntheticMapPng(120, 120, -20, 0);
  const frameA = await toGrayscaleFrame(pngA);
  const frameB = await toGrayscaleFrame(pngB);

  let idx = 0;
  let fakeTime = 0;
  const result = await waitUntilSettled(
    async () => (idx++ % 2 === 0 ? { png: pngA, frame: frameA } : { png: pngB, frame: frameB }),
    { timeoutMs: 250, intervalMs: 100, thresholdPct: 0.5 },
    async (ms) => {
      fakeTime += ms;
    },
    () => fakeTime
  );

  assert.equal(result.settled, false);
  assert.equal(result.settledInMs, 300);
  assert.ok(result.lastDiffPct > 10);
});

test('waitUntilSettled captures at least 2 frames even when first capture exceeds timeout', async () => {
  const pngA = await makeSyntheticMapPng(120, 120, 0, 0);
  const frameA = await toGrayscaleFrame(pngA);

  let fakeTime = 0;
  let calls = 0;
  const result = await waitUntilSettled(
    async () => {
      calls++;
      fakeTime += 2000;
      return { png: pngA, frame: frameA };
    },
    { timeoutMs: 500, intervalMs: 0, thresholdPct: 0.5 },
    async () => {},
    () => fakeTime
  );

  assert.equal(calls, 2);
  assert.equal(result.framesCaptured, 2);
  assert.equal(result.settled, true);
  assert.equal(result.lastDiffPct, 0);
});

test('compactUiDiff formats added, removed, and changed nodes into compact strings', () => {
  const before = parseAndroidUiXml(`
    <hierarchy rotation="0">
      <node class="android.widget.Button" text="Search" resource-id="com.example:id/search" bounds="[40,100][300,200]" clickable="true" scrollable="false" enabled="true" checked="false" focused="false" />
      <node class="android.widget.TextView" text="Old" bounds="[40,300][400,360]" clickable="false" scrollable="false" enabled="true" checked="false" focused="false" />
    </hierarchy>
  `);
  const after = parseAndroidUiXml(`
    <hierarchy rotation="0">
      <node class="android.widget.Button" text="Search here" resource-id="com.example:id/search" bounds="[40,100][340,200]" clickable="true" scrollable="false" enabled="true" checked="false" focused="false" />
      <node class="android.widget.TextView" text="New" bounds="[40,300][400,360]" clickable="false" scrollable="false" enabled="true" checked="false" focused="false" />
    </hierarchy>
  `);

  const compact = compactUiDiff(diffUiTrees(before, after));
  assert.equal(compact.hasChanges, true);
  assert.equal(compact.added.length, 1);
  assert.equal(compact.removed.length, 1);
  assert.equal(compact.changed.length, 1);
  assert.equal(compact.added[0], 'e2 TextView "New" @40,300 360x60');
  assert.ok(compact.changed[0].includes('Button#search'));
  assert.ok(compact.changed[0].includes('text:"Search"→"Search here"'));
});

test('disambiguateKeys prevents collisions when duplicate resourceIds exist', () => {
  const nodes = parseWdaXml(`
    <App>
      <XCUIElementTypeButton type="XCUIElementTypeButton" name="Sweet Pea" label="Sweet Pea" x="315" y="199" width="80" height="95" visible="true" enabled="true" />
      <XCUIElementTypeButton type="XCUIElementTypeButton" name="Sweet Pea" label="Sweet Pea" value="Widget" x="25" y="303" width="371" height="199" visible="true" enabled="true" />
    </App>
  `);
  assert.equal(nodes.length, 2);
  assert.equal(nodes[0].key, 'Button#Sweet Pea');
  assert.equal(nodes[1].key, 'Button#Sweet Pea~2');

  const diff = diffUiTrees(nodes, nodes);
  assert.equal(diff.hasChanges, false);
  assert.equal(diff.unchangedCount, 2);
});
