export function stringifyScriptJson(
  value: unknown,
  space?: number,
): string | undefined {
  // Keep HTML supplied as data inside the artifact's script element.
  return JSON.stringify(value, null, space)?.replace(
    /<(?=\/?script\b|!--)/gi,
    "\\u003c",
  );
}
