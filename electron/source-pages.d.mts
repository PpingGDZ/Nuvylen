export interface SourceScope {origin:string;directory:string}
export interface SourcePageRule extends SourceScope {referer:string}
export type SourceScopeMode='auto'|'host'|'directory'|'custom';
export function normalizeSourceUrl(value:string):string;
export function sourceScope(value:string):SourceScope|null;
export function matchSourcePage(rules:SourcePageRule[],value:string):SourcePageRule|undefined;
export function sourceRuleKey(rule:SourceScope):string;
export function normalizeSourceRule(rule:SourcePageRule):SourcePageRule;
export function sourceRuleFromInput(input:{downloadUrl:string;referer:string;mode?:SourceScopeMode;directory?:string}):SourcePageRule;
export function sourceRuleConflict(rules:SourcePageRule[],rule:SourcePageRule):SourcePageRule|undefined;
