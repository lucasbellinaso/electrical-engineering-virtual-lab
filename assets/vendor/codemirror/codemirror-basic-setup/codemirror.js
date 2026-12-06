import { keymap, highlightSpecialChars, drawSelection, highlightActiveLine, dropCursor, rectangularSelection, crosshairCursor, lineNumbers, highlightActiveLineGutter } from "../codemirror-view/index.js";
import { EditorState } from "../codemirror-state/index.js";
import { defaultHighlightStyle, syntaxHighlighting, indentOnInput, bracketMatching, foldGutter, foldKeymap } from "../codemirror-language/index.js";
import { defaultKeymap, history, historyKeymap } from "../codemirror-commands/commands.js";
import { searchKeymap, highlightSelectionMatches } from "../codemirror-search/search.js";
import { autocompletion, completionKeymap, closeBrackets, closeBracketsKeymap } from "../codemirror-autocomplete/index.js";
import { lintKeymap } from "../codemirror-lint/lint.js";
export const basicSetup = (()=>[
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightSpecialChars(),
        history(),
        foldGutter(),
        drawSelection(),
        dropCursor(),
        EditorState.allowMultipleSelections.of(true),
        indentOnInput(),
        syntaxHighlighting(defaultHighlightStyle, {
            fallback: true
        }),
        bracketMatching(),
        closeBrackets(),
        autocompletion(),
        rectangularSelection(),
        crosshairCursor(),
        highlightActiveLine(),
        highlightSelectionMatches(),
        keymap.of([
            ...closeBracketsKeymap,
            ...defaultKeymap,
            ...searchKeymap,
            ...historyKeymap,
            ...foldKeymap,
            ...completionKeymap,
            ...lintKeymap
        ])
    ])();
export const minimalSetup = (()=>[
        highlightSpecialChars(),
        history(),
        drawSelection(),
        syntaxHighlighting(defaultHighlightStyle, {
            fallback: true
        }),
        keymap.of([
            ...defaultKeymap,
            ...historyKeymap
        ])
    ])();
export { EditorView } from "../codemirror-view/index.js";
