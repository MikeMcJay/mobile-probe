import type { UiNode, UiTreeDiff } from '../types.js';
/**
 * Parses an Android `uiautomator dump` XML string into a compact list of
 * meaningful UI nodes with short handles (`e1`, `e2`, ...).
 */
export declare function parseAndroidUiXml(xml: string): UiNode[];
/**
 * Parses iOS `idb ui describe-all --json` output into compact UiNode[].
 */
export declare function parseIosIdbJson(rawJson: string): UiNode[];
/**
 * Parses WebDriverAgent `/source` XML into compact UiNode[].
 */
export declare function parseWdaXml(xml: string): UiNode[];
/**
 * Formats a UiNode into a single compact token-efficient line.
 * Example: `e7 TextView "Calendar" #icon @46,306 247x328 [click]`
 */
export declare function formatCompactNode(node: UiNode): string;
export interface CompactUiDiff {
    added: string[];
    removed: string[];
    changed: string[];
    unchangedCount: number;
    hasChanges: boolean;
}
/**
 * Converts a structured UiTreeDiff into a low-token compact form suitable for
 * LLM tool responses.
 */
export declare function compactUiDiff(diff: UiTreeDiff): CompactUiDiff;
/**
 * Computes a compact structured diff between two UI tree snapshots.
 */
export declare function diffUiTrees(before: UiNode[], after: UiNode[]): UiTreeDiff;
