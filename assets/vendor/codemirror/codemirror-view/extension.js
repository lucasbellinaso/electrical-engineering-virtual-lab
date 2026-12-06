import { EditorState, Transaction, ChangeSet, ChangeDesc, Facet, Line, StateEffect, SelectionRange, RangeSet, EditorSelection } from "../codemirror-state/index.js";
import { StyleModule } from "../style-mod/style-mod.js";
import { Decoration, BlockWrapper } from "./decoration.js";
import { EditorView } from "./editorview.js";
;
import { autoDirection } from "./bidi.js";
;
;
export const clickAddsSelectionRange = Facet.define();
export const dragMovesSelection = Facet.define();
export const mouseSelectionStyle = Facet.define();
export const exceptionSink = Facet.define();
export const updateListener = Facet.define();
export const inputHandler = Facet.define();
export const focusChangeEffect = Facet.define();
export const clipboardInputFilter = Facet.define();
export const clipboardOutputFilter = Facet.define();
export const perLineTextDirection = Facet.define({
    combine: (values)=>values.some((x)=>x)
});
export const nativeSelectionHidden = Facet.define({
    combine: (values)=>values.some((x)=>x)
});
export const scrollHandler = Facet.define();
export class ScrollTarget {
    range;
    y;
    x;
    yMargin;
    xMargin;
    isSnapshot;
    constructor(range, y, x, yMargin, xMargin, isSnapshot = false){
        this.range = range;
        this.y = y;
        this.x = x;
        this.yMargin = yMargin;
        this.xMargin = xMargin;
        this.isSnapshot = isSnapshot;
    }
    map(changes) {
        return changes.empty ? this : new ScrollTarget(this.range.map(changes), this.y, this.x, this.yMargin, this.xMargin, this.isSnapshot);
    }
    clip(state) {
        return this.range.to <= state.doc.length ? this : new ScrollTarget(EditorSelection.cursor(state.doc.length), this.y, this.x, this.yMargin, this.xMargin, this.isSnapshot);
    }
}
export const scrollIntoView = StateEffect.define({
    map: (t, ch)=>t.map(ch)
});
export const setEditContextFormatting = StateEffect.define();
export function logException(state, exception, context) {
    let handler = state.facet(exceptionSink);
    if (handler.length) handler[0](exception);
    else if (window.onerror && window.onerror(String(exception), context, undefined, undefined, exception)) {} else if (context) console.error(context + ":", exception);
    else console.error(exception);
}
export const editable = Facet.define({
    combine: (values)=>values.length ? values[0] : true
});
let nextPluginID = 0;
export const viewPlugin = Facet.define({
    combine (plugins) {
        return plugins.filter((p, i)=>{
            for(let j = 0; j < i; j++)if (plugins[j].plugin == p.plugin) return false;
            return true;
        });
    }
});
export class ViewPlugin {
    id;
    create;
    domEventHandlers;
    domEventObservers;
    extension;
    baseExtensions;
    constructor(id, create, domEventHandlers, domEventObservers, buildExtensions){
        this.id = id;
        this.create = create;
        this.domEventHandlers = domEventHandlers;
        this.domEventObservers = domEventObservers;
        this.baseExtensions = buildExtensions(this);
        this.extension = this.baseExtensions.concat(viewPlugin.of({
            plugin: this,
            arg: undefined
        }));
    }
    of(arg) {
        return this.baseExtensions.concat(viewPlugin.of({
            plugin: this,
            arg
        }));
    }
    static define(create, spec) {
        const { eventHandlers, eventObservers, provide, decorations: deco } = spec || {};
        return new ViewPlugin(nextPluginID++, create, eventHandlers, eventObservers, (plugin)=>{
            let ext = [];
            if (deco) ext.push(decorations.of((view)=>{
                let pluginInst = view.plugin(plugin);
                return pluginInst ? deco(pluginInst) : Decoration.none;
            }));
            if (provide) ext.push(provide(plugin));
            return ext;
        });
    }
    static fromClass(cls, spec) {
        return ViewPlugin.define((view, arg)=>new cls(view, arg), spec);
    }
}
export class PluginInstance {
    spec;
    mustUpdate = null;
    value = null;
    constructor(spec){
        this.spec = spec;
    }
    get plugin() {
        return this.spec && this.spec.plugin;
    }
    update(view) {
        if (!this.value) {
            if (this.spec) {
                try {
                    this.value = this.spec.plugin.create(view, this.spec.arg);
                } catch (e) {
                    logException(view.state, e, "CodeMirror plugin crashed");
                    this.deactivate();
                }
            }
        } else if (this.mustUpdate) {
            let update = this.mustUpdate;
            this.mustUpdate = null;
            if (this.value.update) {
                try {
                    this.value.update(update);
                } catch (e) {
                    logException(update.state, e, "CodeMirror plugin crashed");
                    if (this.value.destroy) try {
                        this.value.destroy();
                    } catch (_) {}
                    this.deactivate();
                }
            }
        }
        return this;
    }
    destroy(view) {
        if (this.value?.destroy) {
            try {
                this.value.destroy();
            } catch (e) {
                logException(view.state, e, "CodeMirror plugin crashed");
            }
        }
    }
    deactivate() {
        this.spec = this.value = null;
    }
}
export const editorAttributes = Facet.define();
export const contentAttributes = Facet.define();
export const decorations = Facet.define();
export const blockWrappers = Facet.define();
export const outerDecorations = Facet.define();
export const atomicRanges = Facet.define();
export const bidiIsolatedRanges = Facet.define();
export function getIsolatedRanges(view, line) {
    let isolates = view.state.facet(bidiIsolatedRanges);
    if (!isolates.length) return isolates;
    let sets = isolates.map((i)=>i instanceof Function ? i(view) : i);
    let result = [];
    RangeSet.spans(sets, line.from, line.to, {
        point () {},
        span (fromDoc, toDoc, active, open) {
            let from = fromDoc - line.from, to = toDoc - line.from;
            let level = result;
            for(let i = active.length - 1; i >= 0; i--, open--){
                let direction = active[i].spec.bidiIsolate, update;
                if (direction == null) direction = autoDirection(line.text, from, to);
                if (open > 0 && level.length && (update = level[level.length - 1]).to == from && update.direction == direction) {
                    update.to = to;
                    level = update.inner;
                } else {
                    let add = {
                        from,
                        to,
                        direction,
                        inner: []
                    };
                    level.push(add);
                    level = add.inner;
                }
            }
        }
    });
    return result;
}
export const scrollMargins = Facet.define();
export function getScrollMargins(view) {
    let left = 0, right = 0, top = 0, bottom = 0;
    for (let source of view.state.facet(scrollMargins)){
        let m = source(view);
        if (m) {
            if (m.left != null) left = Math.max(left, m.left);
            if (m.right != null) right = Math.max(right, m.right);
            if (m.top != null) top = Math.max(top, m.top);
            if (m.bottom != null) bottom = Math.max(bottom, m.bottom);
        }
    }
    return {
        left,
        right,
        top,
        bottom
    };
}
export const styleModule = Facet.define();
export var UpdateFlag = /*#__PURE__*/ function(UpdateFlag) {
    UpdateFlag[UpdateFlag["Focus"] = 1] = "Focus";
    UpdateFlag[UpdateFlag["Height"] = 2] = "Height";
    UpdateFlag[UpdateFlag["Viewport"] = 4] = "Viewport";
    UpdateFlag[UpdateFlag["ViewportMoved"] = 8] = "ViewportMoved";
    UpdateFlag[UpdateFlag["Geometry"] = 16] = "Geometry";
    return UpdateFlag;
}({});
export class ChangedRange {
    fromA;
    toA;
    fromB;
    toB;
    constructor(fromA, toA, fromB, toB){
        this.fromA = fromA;
        this.toA = toA;
        this.fromB = fromB;
        this.toB = toB;
    }
    join(other) {
        return new ChangedRange(Math.min(this.fromA, other.fromA), Math.max(this.toA, other.toA), Math.min(this.fromB, other.fromB), Math.max(this.toB, other.toB));
    }
    addToSet(set) {
        let i = set.length, me = this;
        for(; i > 0; i--){
            let range = set[i - 1];
            if (range.fromA > me.toA) continue;
            if (range.toA < me.fromA) break;
            me = me.join(range);
            set.splice(i - 1, 1);
        }
        set.splice(i, 0, me);
        return set;
    }
    static extendWithRanges(diff, ranges) {
        if (ranges.length == 0) return diff;
        let result = [];
        outer: for(let dI = 0, rI = 0, off = 0;;){
            let nextD = dI < diff.length ? diff[dI].fromB : 1e9;
            let nextR = rI < ranges.length ? ranges[rI] : 1e9;
            let fromB = Math.min(nextD, nextR);
            if (fromB == 1e9) break;
            let fromA = fromB + off, toB = fromB, toA = fromA;
            for(;;){
                if (rI < ranges.length && ranges[rI] <= toB) {
                    let end = ranges[rI + 1];
                    rI += 2;
                    toB = Math.max(toB, end);
                    for(let i = dI; i < diff.length && diff[i].fromB <= toB; i++)off = diff[i].toA - diff[i].toB;
                    toA = Math.max(toA, end + off);
                } else if (dI < diff.length && diff[dI].fromB <= toB) {
                    let next = diff[dI++];
                    toB = Math.max(toB, next.toB);
                    toA = Math.max(toA, next.toA);
                    off = next.toA - next.toB;
                } else {
                    break;
                }
            }
            result.push(new ChangedRange(fromA, toA, fromB, toB));
        }
        return result;
    }
}
export class ViewUpdate {
    view;
    state;
    transactions;
    changes;
    startState;
    flags = 0;
    changedRanges;
    constructor(view, state, transactions){
        this.view = view;
        this.state = state;
        this.transactions = transactions;
        this.startState = view.state;
        this.changes = ChangeSet.empty(this.startState.doc.length);
        for (let tr of transactions)this.changes = this.changes.compose(tr.changes);
        let changedRanges = [];
        this.changes.iterChangedRanges((fromA, toA, fromB, toB)=>changedRanges.push(new ChangedRange(fromA, toA, fromB, toB)));
        this.changedRanges = changedRanges;
    }
    static create(view, state, transactions) {
        return new ViewUpdate(view, state, transactions);
    }
    get viewportChanged() {
        return (this.flags & 4) > 0;
    }
    get viewportMoved() {
        return (this.flags & 8) > 0;
    }
    get heightChanged() {
        return (this.flags & 2) > 0;
    }
    get geometryChanged() {
        return this.docChanged || (this.flags & (16 | 2)) > 0;
    }
    get focusChanged() {
        return (this.flags & 1) > 0;
    }
    get docChanged() {
        return !this.changes.empty;
    }
    get selectionSet() {
        return this.transactions.some((tr)=>tr.selection);
    }
    get empty() {
        return this.flags == 0 && this.transactions.length == 0;
    }
}
