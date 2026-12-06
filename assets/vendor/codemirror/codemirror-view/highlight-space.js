;
import { ViewPlugin } from "./extension.js";
import { MatchDecorator } from "./matchdecorator.js";
import { Decoration } from "./decoration.js";
function matcher(decorator) {
    return ViewPlugin.define((view)=>({
            decorations: decorator.createDeco(view),
            update (u) {
                this.decorations = decorator.updateDeco(u, this.decorations);
            }
        }), {
        decorations: (v)=>v.decorations
    });
}
const tabDeco = Decoration.mark({
    class: "cm-highlightTab"
});
const spaceDeco = Decoration.mark({
    class: "cm-highlightSpace"
});
const whitespaceHighlighter = matcher(new MatchDecorator({
    regexp: /\t| /g,
    decoration: (match)=>match[0] == "\t" ? tabDeco : spaceDeco,
    boundary: /\S/
}));
export function highlightWhitespace() {
    return whitespaceHighlighter;
}
const trailingHighlighter = matcher(new MatchDecorator({
    regexp: /\s+$/g,
    decoration: Decoration.mark({
        class: "cm-trailingSpace"
    })
}));
export function highlightTrailingWhitespace() {
    return trailingHighlighter;
}
