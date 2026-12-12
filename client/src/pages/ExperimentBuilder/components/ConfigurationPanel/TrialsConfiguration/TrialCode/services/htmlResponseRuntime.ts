import { isHtmlParameterType } from "../../../../../utils/htmlImageReferences";

export const buttonFieldsKey = "__expbuilderButtonFields";

export function htmlResponseRuntime(
  plugin: string,
  parameters: { key: string; type?: unknown; metadataType?: unknown }[],
  buttonFieldsVariable?: string,
) {
  const htmlKeys = parameters.filter(({ type, metadataType }) =>
    isHtmlParameterType(metadataType ?? type),
  ).map(({ key }) => key);
  if (!htmlKeys.length && !buttonFieldsVariable && plugin !== "plugin-survey")
    return undefined;
  return { plugin, htmlKeys, buttonFieldsVariable };
}

export type HtmlResponseRuntime = NonNullable<ReturnType<typeof htmlResponseRuntime>>;
