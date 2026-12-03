export interface FileTypeTask {
  contentType?:string;
  fileName?:string;
  outputPath?:string;
  title?:string;
  output?:string;
}
export type MediaCategory='video'|'audio'|'file';
export function mediaCategory(task?:FileTypeTask):MediaCategory;
export function isPlayableMedia(task?:FileTypeTask):boolean;
