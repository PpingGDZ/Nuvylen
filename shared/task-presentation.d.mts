import type {FileTypeTask} from './file-types.mjs';
export function taskFileName(task?:FileTypeTask):string;
export function fileExtension(task?:FileTypeTask):string;
export function compactFileName(name:string,limit?:number):string;
