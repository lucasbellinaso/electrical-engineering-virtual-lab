import { Prec, EditorState, StateEffect } from "../codemirror-state/index.js";
import { keymap } from "../codemirror-view/index.js";
import { Option } from "./completion.js";
import { completionState, State } from "./state.js";
import { setSelectedEffect } from "./tooltip.js";
import { completionConfig } from "./config.js";
import { completionPlugin, moveCompletionSelection, acceptCompletion, startCompletion, closeCompletion, commitCharacters } from "./view.js";
import { baseTheme } from "./theme.js";
export { snippet, snippetCompletion, nextSnippetField, prevSnippetField, hasNextSnippetField, hasPrevSnippetField, clearSnippet, snippetKeymap } from "./snippet.js";
export { CompletionContext, pickedCompletion, completeFromList, ifIn, ifNotIn, insertCompletionText } from "./completion.js";
export { startCompletion, closeCompletion, acceptCompletion, moveCompletionSelection } from "./view.js";
export { completeAnyWord } from "./word.js";
export { closeBrackets, closeBracketsKeymap, deleteBracketPair, insertBracket } from "./closebrackets.js";
export function autocompletion(config = {}) {
    return [
        commitCharacters,
        completionState,
        completionConfig.of(config),
        completionPlugin,
        completionKeymapExt,
        baseTheme
    ];
}
export const completionKeymap = [
    {
        key: "Ctrl-Space",
        run: startCompletion
    },
    {
        mac: "Alt-`",
        run: startCompletion
    },
    {
        mac: "Alt-i",
        run: startCompletion
    },
    {
        key: "Escape",
        run: closeCompletion
    },
    {
        key: "ArrowDown",
        run: moveCompletionSelection(true)
    },
    {
        key: "ArrowUp",
        run: moveCompletionSelection(false)
    },
    {
        key: "PageDown",
        run: moveCompletionSelection(true, "page")
    },
    {
        key: "PageUp",
        run: moveCompletionSelection(false, "page")
    },
    {
        key: "Enter",
        run: acceptCompletion
    }
];
const completionKeymapExt = Prec.highest(keymap.computeN([
    completionConfig
], (state)=>state.facet(completionConfig).defaultKeymap ? [
        completionKeymap
    ] : []));
export function completionStatus(state) {
    let cState = state.field(completionState, false);
    return cState && cState.active.some((a)=>a.isPending) ? "pending" : cState && cState.active.some((a)=>a.state != State.Inactive) ? "active" : null;
}
const completionArrayCache = new WeakMap;
export function currentCompletions(state) {
    let open = state.field(completionState, false)?.open;
    if (!open || open.disabled) return [];
    let completions = completionArrayCache.get(open.options);
    if (!completions) completionArrayCache.set(open.options, completions = open.options.map((o)=>o.completion));
    return completions;
}
export function selectedCompletion(state) {
    let open = state.field(completionState, false)?.open;
    return open && !open.disabled && open.selected >= 0 ? open.options[open.selected].completion : null;
}
export function selectedCompletionIndex(state) {
    let open = state.field(completionState, false)?.open;
    return open && !open.disabled && open.selected >= 0 ? open.selected : null;
}
export function setSelectedCompletion(index) {
    return setSelectedEffect.of(index);
}
