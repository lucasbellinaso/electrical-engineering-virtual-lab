;
import { ViewPlugin, ViewUpdate, contentAttributes } from "./extension.js";
const plugin = ViewPlugin.fromClass(class {
    height = 1000;
    attrs = {
        style: "padding-bottom: 1000px"
    };
    update(update) {
        let { view } = update;
        let height = view.viewState.editorHeight - view.defaultLineHeight - view.documentPadding.top - 0.5;
        if (height >= 0 && height != this.height) {
            this.height = height;
            this.attrs = {
                style: `padding-bottom: ${height}px`
            };
        }
    }
});
export function scrollPastEnd() {
    return [
        plugin,
        contentAttributes.of((view)=>view.plugin(plugin)?.attrs || null)
    ];
}
