import { XMLParser } from 'fast-xml-parser';
const xmlParser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '',
    parseAttributeValue: false,
});
/**
 * Parses an Android `uiautomator dump` XML string into a compact list of
 * meaningful UI nodes with short handles (`e1`, `e2`, ...).
 */
export function parseAndroidUiXml(xml) {
    const parsed = xmlParser.parse(xml);
    const nodes = [];
    let counter = 1;
    const visit = (raw) => {
        if (!raw || typeof raw !== 'object')
            return;
        if (Array.isArray(raw)) {
            for (const item of raw)
                visit(item);
            return;
        }
        const obj = raw;
        const cls = typeof obj.class === 'string' ? obj.class : undefined;
        const boundsStr = typeof obj.bounds === 'string' ? obj.bounds : undefined;
        const text = nonEmptyString(obj.text);
        const contentDesc = nonEmptyString(obj['content-desc']);
        const resourceId = nonEmptyString(obj['resource-id']);
        const clickable = obj.clickable === 'true';
        const scrollable = obj.scrollable === 'true';
        const enabled = obj.enabled === 'true';
        const checked = obj.checked === 'true';
        const focused = obj.focused === 'true';
        // Strip noisy container-only nodes with no text/id/interaction flags
        const isMeaningful = Boolean(text) ||
            Boolean(contentDesc) ||
            Boolean(resourceId) ||
            clickable ||
            scrollable ||
            focused;
        if (cls && boundsStr && isMeaningful) {
            const bounds = parseAndroidBounds(boundsStr);
            if (bounds && bounds.width > 0 && bounds.height > 0) {
                const role = shortenClassName(cls);
                const key = buildNodeKey(role, resourceId, contentDesc, text, bounds);
                nodes.push({
                    id: `e${counter++}`,
                    key,
                    role,
                    ...(text ? { text } : {}),
                    ...(contentDesc ? { contentDesc } : {}),
                    ...(resourceId ? { resourceId } : {}),
                    bounds,
                    ...(clickable ? { clickable: true } : {}),
                    ...(scrollable ? { scrollable: true } : {}),
                    ...(!enabled ? { enabled: false } : {}),
                    ...(checked ? { checked: true } : {}),
                    ...(focused ? { focused: true } : {}),
                });
            }
        }
        if (obj.node)
            visit(obj.node);
        if (obj.hierarchy)
            visit(obj.hierarchy);
    };
    visit(parsed);
    return disambiguateKeys(nodes);
}
/**
 * Parses iOS `idb ui describe-all --json` output into compact UiNode[].
 */
export function parseIosIdbJson(rawJson) {
    const data = JSON.parse(rawJson);
    const items = Array.isArray(data) ? data : [data];
    const nodes = [];
    let counter = 1;
    for (const item of items) {
        if (!item || typeof item !== 'object')
            continue;
        const obj = item;
        const frame = obj.frame;
        const role = nonEmptyString(obj.type) ?? 'Element';
        const text = nonEmptyString(obj.AXValue) ?? nonEmptyString(obj.title);
        const contentDesc = nonEmptyString(obj.AXLabel);
        const resourceId = nonEmptyString(obj.AXUniqueId);
        const bounds = frame &&
            typeof frame.x === 'number' &&
            typeof frame.y === 'number' &&
            typeof frame.width === 'number' &&
            typeof frame.height === 'number'
            ? {
                x: Math.round(frame.x),
                y: Math.round(frame.y),
                width: Math.round(frame.width),
                height: Math.round(frame.height),
            }
            : null;
        if (!bounds || (bounds.width <= 0 && bounds.height <= 0))
            continue;
        if (!text && !contentDesc && !resourceId)
            continue;
        const key = buildNodeKey(role, resourceId, contentDesc, text, bounds);
        nodes.push({
            id: `e${counter++}`,
            key,
            role,
            ...(text ? { text } : {}),
            ...(contentDesc ? { contentDesc } : {}),
            ...(resourceId ? { resourceId } : {}),
            bounds,
            ...(obj.enabled === false ? { enabled: false } : {}),
        });
    }
    return disambiguateKeys(nodes);
}
/**
 * Parses WebDriverAgent `/source` XML into compact UiNode[].
 */
export function parseWdaXml(xml) {
    const parsed = xmlParser.parse(xml);
    const nodes = [];
    let counter = 1;
    const visit = (raw, tagName) => {
        if (!raw || typeof raw !== 'object')
            return;
        if (Array.isArray(raw)) {
            for (const item of raw)
                visit(item, tagName);
            return;
        }
        const obj = raw;
        const x = typeof obj.x === 'string' ? Number(obj.x) : NaN;
        const y = typeof obj.y === 'string' ? Number(obj.y) : NaN;
        const width = typeof obj.width === 'string' ? Number(obj.width) : NaN;
        const height = typeof obj.height === 'string' ? Number(obj.height) : NaN;
        const hasBounds = Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(width) && Number.isFinite(height);
        const role = nonEmptyString(obj.type) ?? tagName;
        const text = nonEmptyString(obj.value);
        const contentDesc = nonEmptyString(obj.label);
        const resourceId = nonEmptyString(obj.name);
        const visible = obj.visible !== 'false';
        const enabled = obj.enabled !== 'false';
        if (visible &&
            role &&
            hasBounds &&
            width > 0 &&
            height > 0 &&
            (text || contentDesc || resourceId)) {
            const bounds = {
                x: Math.round(x),
                y: Math.round(y),
                width: Math.round(width),
                height: Math.round(height),
            };
            const shortRole = role.replace(/^XCUIElementType/, '') || role;
            const key = buildNodeKey(shortRole, resourceId, contentDesc, text, bounds);
            nodes.push({
                id: `e${counter++}`,
                key,
                role: shortRole,
                ...(text ? { text } : {}),
                ...(contentDesc ? { contentDesc } : {}),
                ...(resourceId ? { resourceId } : {}),
                bounds,
                ...(!enabled ? { enabled: false } : {}),
            });
        }
        for (const [k, v] of Object.entries(obj)) {
            if (v && typeof v === 'object') {
                visit(v, k);
            }
        }
    };
    visit(parsed);
    return disambiguateKeys(nodes);
}
/**
 * Formats a UiNode into a single compact token-efficient line.
 * Example: `e7 TextView "Calendar" #icon @46,306 247x328 [click]`
 */
export function formatCompactNode(node) {
    const parts = [node.id, node.role];
    const label = node.text ?? node.contentDesc;
    if (label)
        parts.push(JSON.stringify(label));
    if (node.resourceId) {
        const shortId = node.resourceId.includes(':id/')
            ? node.resourceId.split(':id/')[1]
            : node.resourceId;
        parts.push(`#${shortId}`);
    }
    const { x, y, width, height } = node.bounds;
    parts.push(`@${x},${y} ${width}x${height}`);
    const flags = [];
    if (node.clickable)
        flags.push('click');
    if (node.scrollable)
        flags.push('scroll');
    if (node.focused)
        flags.push('focus');
    if (node.checked)
        flags.push('check');
    if (node.enabled === false)
        flags.push('disabled');
    if (flags.length > 0)
        parts.push(`[${flags.join(',')}]`);
    return parts.join(' ');
}
/**
 * Converts a structured UiTreeDiff into a low-token compact form suitable for
 * LLM tool responses.
 */
export function compactUiDiff(diff) {
    const changed = diff.changed.map((item) => {
        const shortKey = item.key.includes(':id/')
            ? `${item.role}#${item.key.split(':id/')[1]}`
            : item.key;
        const fields = Object.entries(item.changes).map(([field, val]) => {
            if (field === 'bounds') {
                const b = val.before;
                const a = val.after;
                return `bounds:${b.x},${b.y}→${a.x},${a.y}`;
            }
            return `${field}:${JSON.stringify(val.before)}→${JSON.stringify(val.after)}`;
        });
        return `${item.id} ${shortKey} (${fields.join(', ')})`;
    });
    return {
        added: diff.added.map(formatCompactNode),
        removed: diff.removed.map(formatCompactNode),
        changed,
        unchangedCount: diff.unchangedCount,
        hasChanges: diff.hasChanges,
    };
}
/**
 * Computes a compact structured diff between two UI tree snapshots.
 */
export function diffUiTrees(before, after) {
    const beforeMap = new Map();
    for (const node of before) {
        beforeMap.set(node.key, node);
    }
    const afterMap = new Map();
    for (const node of after) {
        afterMap.set(node.key, node);
    }
    const added = [];
    const removed = [];
    const changed = [];
    let unchangedCount = 0;
    for (const node of after) {
        const prev = beforeMap.get(node.key);
        if (!prev) {
            added.push(node);
            continue;
        }
        const changes = {};
        if (prev.text !== node.text)
            changes.text = { before: prev.text, after: node.text };
        if (prev.contentDesc !== node.contentDesc) {
            changes.contentDesc = { before: prev.contentDesc, after: node.contentDesc };
        }
        if (!rectsEqual(prev.bounds, node.bounds)) {
            changes.bounds = { before: prev.bounds, after: node.bounds };
        }
        if (prev.enabled !== node.enabled) {
            changes.enabled = { before: prev.enabled ?? true, after: node.enabled ?? true };
        }
        if (prev.checked !== node.checked) {
            changes.checked = { before: prev.checked ?? false, after: node.checked ?? false };
        }
        if (prev.focused !== node.focused) {
            changes.focused = { before: prev.focused ?? false, after: node.focused ?? false };
        }
        if (Object.keys(changes).length > 0) {
            changed.push({ id: node.id, key: node.key, role: node.role, changes });
        }
        else {
            unchangedCount++;
        }
    }
    for (const node of before) {
        if (!afterMap.has(node.key)) {
            removed.push(node);
        }
    }
    return {
        added,
        removed,
        changed,
        unchangedCount,
        hasChanges: added.length > 0 || removed.length > 0 || changed.length > 0,
    };
}
function parseAndroidBounds(boundsStr) {
    const match = boundsStr.match(/^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$/);
    if (!match)
        return null;
    const x1 = Number(match[1]);
    const y1 = Number(match[2]);
    const x2 = Number(match[3]);
    const y2 = Number(match[4]);
    return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
}
function shortenClassName(cls) {
    const parts = cls.split('.');
    return parts[parts.length - 1] || cls;
}
function buildNodeKey(role, resourceId, contentDesc, text, bounds) {
    if (resourceId)
        return `${role}#${resourceId}`;
    if (contentDesc)
        return `${role}@${contentDesc}`;
    if (text)
        return `${role}:${text}`;
    return `${role}[${bounds.x},${bounds.y},${bounds.width},${bounds.height}]`;
}
function disambiguateKeys(nodes) {
    const counts = new Map();
    return nodes.map((node) => {
        const seen = (counts.get(node.key) ?? 0) + 1;
        counts.set(node.key, seen);
        if (seen === 1)
            return node;
        return { ...node, key: `${node.key}~${seen}` };
    });
}
function nonEmptyString(v) {
    return typeof v === 'string' && v.trim().length > 0 ? v : undefined;
}
function rectsEqual(a, b) {
    return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}
