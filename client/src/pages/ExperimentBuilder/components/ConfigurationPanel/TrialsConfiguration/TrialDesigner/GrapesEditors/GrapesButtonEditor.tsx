import GrapesHtmlEditor from "./GrapesHtmlEditor";
import type { SaveHtml } from "./GrapesHtmlEditor/saveCanvas";

type Props = {
  isOpen: boolean;
  onClose: () => void;
  value?: string;
  onChange: SaveHtml;
  onAutoSave?: SaveHtml;
  title?: string;
};

export default function GrapesButtonEditor(props: Props) {
  return (
    <GrapesHtmlEditor
      title="Button Editor (GrapesJS)"
      {...props}
      autoSave={!!props.onAutoSave}
      buttonMode
    />
  );
}
