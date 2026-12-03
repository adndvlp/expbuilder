import type { CsvRow } from "../Csv/useCsvData";

export type ComponentType =
  | "ImageComponent"
  | "VideoComponent"
  | "AudioComponent"
  | "HtmlComponent"
  | "TextComponent"
  | "ButtonResponseComponent"
  | "KeyboardResponseComponent"
  | "SliderResponseComponent"
  | "InputResponseComponent"
  | "SketchpadComponent"
  | "SurveyComponent"
  | "AudioResponseComponent"
  | "FileUploadResponseComponent"
  | "ClickResponseComponent";

export type TrialComponent = {
  id: string;
  type: ComponentType;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
  zIndex?: number;
  // Button style fields (synced from config, like x/y/rotation)
  buttonColor?: string;
  buttonTextColor?: string;
  buttonFontSize?: number;
  buttonBorderRadius?: number;
  buttonBorderColor?: string;
  buttonBorderWidth?: number;
  // Text style fields
  textFontColor?: string;
  textFontSize?: number;
  textFontFamily?: string;
  textFontWeight?: string;
  textFontStyle?: string;
  textAlign?: string;
  textBackgroundColor?: string;
  textBorderRadius?: number;
  textBorderColor?: string;
  textBorderWidth?: number;
  // InputResponse style fields (synced from config)
  inputFontColor?: string;
  inputFontSize?: number;
  inputFontFamily?: string;
  inputBgColor?: string;
  inputBorderColor?: string;
  inputBorderWidth?: number;
  inputBorderRadius?: number;
  inputWidth?: number;
  inputHeight?: number;
  config: Record<string, any>;
};

export type PreviewViewport = {
  width: number;
  height: number;
};

export const DEFAULT_PREVIEW_VIEWPORT: PreviewViewport = {
  width: 1024,
  height: 768,
};

export type KonvaTrialDesignerProps = {
  isOpen: boolean;
  onClose: () => void;
  onSave: (config: any) => unknown;
  onAutoSave?: KonvaTrialDesignerProps["onSave"];
  isAutoSaving?: boolean;
  initialConfig?: any;
  parameters: any[];
  columnMapping: Record<string, any>;
  csvColumns: string[];
  csvPreviewRow?: CsvRow;
  pluginName: string;
  uploadedFiles?: any[];
};
