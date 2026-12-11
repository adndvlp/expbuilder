import type { Loop, Trial } from "../../components/ConfigurationPanel/types";
import type {
  LoopTimelineLoadOptions,
  TimelineItem,
} from "../../contexts/TrialsContext";

export type GetTrialFn = (id: string | number) => Promise<Trial | null>;
export type GetLoopTimelineFn = (
  loopId: string | number,
  options?: LoopTimelineLoadOptions,
) => Promise<TimelineItem[]>;
export type GetLoopFn = (id: string | number) => Promise<Loop | null>;

export type UploadedFile = {
  url?: string;
  name?: string;
  type?: string;
};

export type TrialCodegenOptions = {
  apiBaseUrl?: string;
  fetchImpl?: typeof fetch;
  validateMedia?: boolean;
};

export type GeneratedTrialResult = {
  code: string;
  mappedJson: Record<string, any>[];
};

export type PluginParameterDefinition = {
  key: string;
  type?: unknown;
  metadataType?: string;
  default?: unknown;
};

export type TrialWithCode = {
  trialName: string;
  pluginName?: string;
  timelineProps: string;
  mappedJson?: Record<string, any>[];
  branches?: (string | number)[];
  branchConditions?: unknown[];
  customOnFinish?: string;
  isLoop?: boolean;
  id?: string | number;
  type?: string;
  name?: string;
  plugin?: string;
  order?: number;
};
