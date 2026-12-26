// Compatibility for legacy callers that import node predicates from domutils.
export * from 'domutils-upstream';
export { isTag, isCDATA, isText, isComment, isDocument, hasChildren, isDirective } from 'domhandler';
