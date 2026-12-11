import type { Editor } from "grapesjs";
import juice from "juice";
import { makeGrapesHtmlPortable } from "../portableHtml";
import {
  writeHtmlBuilderFragment,
  type HtmlBuilderSource,
} from "../../../../../../utils/htmlBuilderFragment/format";
import { canvasSource, getAcceptedCode, readCode } from "./codeTransaction";

export type HtmlSaveSession = {
  value: string;
  source: HtmlBuilderSource;
  lastSaved: string;
  pending?: Promise<void>;
};

export type SaveHtml = (html: string) => void | Promise<boolean | void>;

function serializeCanvas(editor: Editor, session: HtmlSaveSession) {
  const accepted = getAcceptedCode(editor);
  if (accepted) return writeHtmlBuilderFragment(readCode(editor, accepted));
  const source = canvasSource(editor, false);
  if (source.html === session.source.html && source.css === session.source.css)
    return session.value;
  return makeGrapesHtmlPortable(juice.inlineContent(source.html, source.css));
}

export async function saveCanvas(
  editor: Editor,
  session: HtmlSaveSession,
  onChange: SaveHtml,
) {
  const html = serializeCanvas(editor, session);
  if (html === session.lastSaved) return false;

  const result = onChange(html);
  if (!result) {
    session.lastSaved = html;
    return true;
  }

  session.pending = result.then((success) => {
    if (success === false) throw new Error("Could not save HTML. Try again.");
    session.lastSaved = html;
  });
  try {
    await session.pending;
    return true;
  } finally {
    session.pending = undefined;
  }
}
