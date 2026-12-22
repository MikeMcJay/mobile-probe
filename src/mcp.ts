import { readFile } from 'node:fs/promises';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { diffImageBuffers } from './diff/frame-diff.js';
import { compactUiDiff } from './diff/ui-diff.js';
import { listAllDevices } from './drivers/index.js';
import { ProbeSession } from './session.js';
import { VERSION } from './version.js';

const rectSchema = z
  .object({
    x: z.number(),
    y: z.number(),
    width: z.number().positive(),
    height: z.number().positive(),
  })
  .optional();

export async function startMcpServer(): Promise<void> {
  const session = new ProbeSession();
  const server = new McpServer({
    name: 'mobile-probe',
    version: VERSION,
  });

  server.tool(
    'list_devices',
    'List connected Android (emulator/physical) and iOS (simulator) devices.',
    {
      platform: z.enum(['android', 'ios']).optional(),
    },
    async ({ platform }) => {
      const devices = await listAllDevices(platform);
      return {
        content: [{ type: 'text', text: JSON.stringify(devices, null, 2) }],
      };
    }
  );

  server.tool(
    'snapshot',
    'Capture and cache the current device frame in memory and return a compact UI tree with short handles (no image tokens).',
    {
      deviceId: z.string().optional(),
      platform: z.enum(['android', 'ios']).optional(),
      includeUi: z.boolean().optional().default(true),
    },
    async ({ deviceId, platform, includeUi }) => {
      const result = await session.snapshot(deviceId, platform, includeUi);
      return {
        content: [{ type: 'text', text: JSON.stringify(result) }],
      };
    }
  );

  server.tool(
    'swipe_and_measure',
    'Perform a swipe gesture and return a compact JSON motion/diff report (ideal for verifying Google Maps, lists, and canvases without uploading screenshots).',
    {
      direction: z.enum(['up', 'down', 'left', 'right']),
      deviceId: z.string().optional(),
      platform: z.enum(['android', 'ios']).optional(),
      durationMs: z.number().int().positive().optional(),
      settleMs: z.number().int().nonnegative().optional(),
      waitForSettle: z.boolean().optional().default(true),
      settleTimeoutMs: z.number().int().positive().optional(),
      settleIntervalMs: z.number().int().positive().optional(),
      settleThresholdPct: z.number().nonnegative().optional(),
      region: rectSchema,
      includeUiDiff: z.boolean().optional().default(false),
      compactUi: z.boolean().optional().default(true),
    },
    async ({
      direction,
      deviceId,
      platform,
      durationMs,
      settleMs,
      waitForSettle,
      settleTimeoutMs,
      settleIntervalMs,
      settleThresholdPct,
      region,
      includeUiDiff,
      compactUi,
    }) => {
      const result = await session.swipeDirection(direction, {
        deviceId,
        platform,
        durationMs,
        settleMs,
        waitForSettle,
        settleTimeoutMs,
        settleIntervalMs,
        settleThresholdPct,
        region,
        includeUiDiff,
      });
      const payload =
        compactUi && result.uiDiff
          ? { ...result, uiDiff: compactUiDiff(result.uiDiff) }
          : result;
      return {
        content: [{ type: 'text', text: JSON.stringify(payload) }],
      };
    }
  );

  server.tool(
    'tap_and_diff',
    'Tap coordinates and return a compact JSON diff of changed screen region and UI tree.',
    {
      x: z.number(),
      y: z.number(),
      deviceId: z.string().optional(),
      platform: z.enum(['android', 'ios']).optional(),
      settleMs: z.number().int().nonnegative().optional(),
      waitForSettle: z.boolean().optional().default(true),
      settleTimeoutMs: z.number().int().positive().optional(),
      settleIntervalMs: z.number().int().positive().optional(),
      settleThresholdPct: z.number().nonnegative().optional(),
      region: rectSchema,
      includeUiDiff: z.boolean().optional().default(true),
      compactUi: z.boolean().optional().default(true),
    },
    async ({
      x,
      y,
      deviceId,
      platform,
      settleMs,
      waitForSettle,
      settleTimeoutMs,
      settleIntervalMs,
      settleThresholdPct,
      region,
      includeUiDiff,
      compactUi,
    }) => {
      const result = await session.tapAndDiff(x, y, {
        deviceId,
        platform,
        settleMs,
        waitForSettle,
        settleTimeoutMs,
        settleIntervalMs,
        settleThresholdPct,
        region,
        includeUiDiff,
      });
      const payload =
        compactUi && result.uiDiff
          ? { ...result, uiDiff: compactUiDiff(result.uiDiff) }
          : result;
      return {
        content: [{ type: 'text', text: JSON.stringify(payload) }],
      };
    }
  );

  server.tool(
    'diff_images',
    'Compare two local image files and return changed pixel %, changed bounds, and estimated motion vector (dx, dy) without sending images to the LLM.',
    {
      beforePath: z.string(),
      afterPath: z.string(),
      expectedDirection: z.enum(['up', 'down', 'left', 'right']).optional(),
      region: rectSchema,
    },
    async ({ beforePath, afterPath, expectedDirection, region }) => {
      const [beforeBuf, afterBuf] = await Promise.all([
        readFile(beforePath),
        readFile(afterPath),
      ]);
      const result = await diffImageBuffers(
        beforeBuf,
        afterBuf,
        { region },
        { expectedDirection }
      );
      return {
        content: [{ type: 'text', text: JSON.stringify(result) }],
      };
    }
  );

  server.tool(
    'inspect_region',
    'Opt-in fallback: return a cropped and downscaled PNG of the current frame (or region) only when structured diffs are ambiguous.',
    {
      deviceId: z.string().optional(),
      platform: z.enum(['android', 'ios']).optional(),
      region: rectSchema,
      maxWidth: z.number().int().positive().max(1280).optional().default(640),
    },
    async ({ deviceId, platform, region, maxWidth }) => {
      const { png, width, height, deviceId: resolvedId } =
        await session.inspectRegion(deviceId, platform, region, maxWidth);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({ deviceId: resolvedId, width, height }),
          },
          {
            type: 'image',
            data: png.toString('base64'),
            mimeType: 'image/png',
          },
        ],
      };
    }
  );

  const transport = new StdioServerTransport();
  await server.connect(transport);
}
