export type UploadedFile = { name: string; url: string; type: string };

export type ChoiceItem = {
  value: string;
  text: string;
  imageLink?: string;
  imageLinkColumn?: string;
};

export type ChoiceField = "text" | "imageLink" | "imageLinkColumn";

export type RateValue = {
  value: string;
  text: string;
};

export type Question = {
  type: string;
  name: string;
  title?: string | Record<string, string>;
  inputType?: string;
  min?: string | number;
  max?: string | number;
  minValueExpression?: string;
  maxValueExpression?: string;
  choices?: (string | ChoiceItem)[];
  rateValues?: RateValue[];
  isRequired?: boolean;
  rateMin?: number;
  rateMax?: number;
  minRateDescription?: string;
  maxRateDescription?: string;
  rows?: number;
  displayMode?: "auto" | "buttons";
  // Image type properties
  imageLink?: string;
  imageLinkColumn?: string;
  imageWidth?: string | number;
  imageHeight?: string | number;
  imageFit?: "none" | "contain" | "cover" | "fill";
  contentMode?: "auto" | "image" | "video" | "youtube";
  // HTML type properties
  html?: string | Record<string, string>;
};
