export { language, Language, LRLanguage, sublanguageProp, defineLanguageFacet, syntaxTree, ensureSyntaxTree, languageDataProp, ParseContext, LanguageSupport, LanguageDescription, syntaxTreeAvailable, syntaxParserRunning, forceParsing, DocInput } from "./language.js";
export { IndentContext, getIndentUnit, indentString, indentOnInput, indentService, getIndentation, indentRange, indentUnit, TreeIndentContext, indentNodeProp, delimitedIndent, continuedIndent, flatIndent } from "./indent.js";
export { foldService, foldNodeProp, foldInside, foldable, foldCode, unfoldCode, toggleFold, foldAll, unfoldAll, foldKeymap, codeFolding, foldGutter, foldedRanges, foldEffect, unfoldEffect, foldState } from "./fold.js";
export { HighlightStyle, syntaxHighlighting, highlightingFor, defaultHighlightStyle } from "./highlight.js";
export { bracketMatching, matchBrackets, bracketMatchingHandle } from "./matchbrackets.js";
export { StreamLanguage } from "./stream-parser.js";
export { StringStream } from "./stringstream.js";
export { bidiIsolates } from "./isolate.js";
