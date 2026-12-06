import { Tile, CompositeTile, DocTile, LineTile, MarkTile, BlockWrapperTile, WidgetTile, WidgetBufferTile, TextTile, TileFlag, TilePointer } from "./tile.js";
import { ChangedRange } from "./extension.js";
import { getAttrs, combineAttrs } from "./attributes.js";
import { MarkDecoration, PointDecoration, LineDecoration, WidgetType, BlockWrapper } from "./decoration.js";
import { RangeSet, Text as DocText } from "../codemirror-state/index.js";
import { EditorView } from "./editorview.js";
;
import browser from "./browser.js";
const LOG_builder = false;
export var Reused = /*#__PURE__*/ function(Reused) {
    Reused[Reused["Full"] = 1] = "Full";
    Reused[Reused["DOM"] = 2] = "DOM";
    return Reused;
}({});
var C = /*#__PURE__*/ function(C) {
    C[C["Chunk"] = 512] = "Chunk";
    C[C["Bucket"] = 6] = "Bucket";
    C[C["WrapperReset"] = 10000] = "WrapperReset";
    return C;
}(C || {});
class OpenWrapper {
    from;
    to;
    wrapper;
    rank;
    constructor(from, to, wrapper, rank){
        this.from = from;
        this.to = to;
        this.wrapper = wrapper;
        this.rank = rank;
    }
}
class TileBuilder {
    cache;
    root;
    blockWrappers;
    curLine = null;
    lastBlock = null;
    afterWidget = null;
    pos = 0;
    wrappers = [];
    wrapperPos = 0;
    constructor(cache, root, blockWrappers){
        this.cache = cache;
        this.root = root;
        this.blockWrappers = blockWrappers;
    }
    addText(text, marks, openStart, tile) {
        this.flushBuffer();
        let parent = this.ensureMarks(marks, openStart);
        let prev = parent.lastChild;
        if (prev && prev.isText() && !(prev.flags & TileFlag.Composition) && prev.length + text.length < 512) {
            this.cache.reused.set(prev, 2);
            let tile = parent.children[parent.children.length - 1] = new TextTile(prev.dom, prev.text + text);
            tile.parent = parent;
        } else {
            parent.append(tile || TextTile.of(text, this.cache.find(TextTile)?.dom));
        }
        this.pos += text.length;
        this.afterWidget = null;
    }
    addComposition(composition, context) {
        let line = this.curLine;
        if (line.dom != context.line.dom) {
            line.setDOM(this.cache.reused.has(context.line) ? freeNode(context.line.dom) : context.line.dom);
            this.cache.reused.set(context.line, 2);
        }
        let head = line;
        for(let i = context.marks.length - 1; i >= 0; i--){
            let mark = context.marks[i];
            let last = head.lastChild;
            if (last instanceof MarkTile && last.mark.eq(mark.mark)) {
                if (last.dom != mark.dom) last.setDOM(freeNode(mark.dom));
                head = last;
            } else {
                if (this.cache.reused.get(mark)) {
                    let tile = Tile.get(mark.dom);
                    if (tile) tile.setDOM(freeNode(mark.dom));
                }
                let nw = MarkTile.of(mark.mark, mark.dom);
                head.append(nw);
                head = nw;
            }
            this.cache.reused.set(mark, 2);
        }
        let oldTile = Tile.get(composition.text);
        if (oldTile) this.cache.reused.set(oldTile, 2);
        let text = new TextTile(composition.text, composition.text.nodeValue);
        text.flags |= TileFlag.Composition;
        head.append(text);
    }
    addInlineWidget(widget, marks, openStart) {
        let noSpace = this.afterWidget && widget.flags & TileFlag.PointWidget && (this.afterWidget.flags & TileFlag.PointWidget) == (widget.flags & TileFlag.PointWidget);
        if (!noSpace) this.flushBuffer();
        let parent = this.ensureMarks(marks, openStart);
        if (!noSpace && !(widget.flags & TileFlag.Before)) parent.append(this.getBuffer(1));
        parent.append(widget);
        this.pos += widget.length;
        this.afterWidget = widget;
    }
    addMark(tile, marks, openStart) {
        this.flushBuffer();
        let parent = this.ensureMarks(marks, openStart);
        parent.append(tile);
        this.pos += tile.length;
        this.afterWidget = null;
    }
    addBlockWidget(widget) {
        this.getBlockPos().append(widget);
        this.pos += widget.length;
        this.lastBlock = widget;
        this.endLine();
    }
    continueWidget(length) {
        let widget = this.afterWidget || this.lastBlock;
        widget.length += length;
        this.pos += length;
    }
    addLineStart(attrs, dom) {
        if (!attrs) attrs = lineBaseAttrs;
        let tile = LineTile.start(attrs, dom || this.cache.find(LineTile)?.dom, !!dom);
        this.getBlockPos().append(this.lastBlock = this.curLine = tile);
    }
    addLine(tile) {
        this.getBlockPos().append(tile);
        this.pos += tile.length;
        this.lastBlock = tile;
        this.endLine();
    }
    addBreak() {
        this.lastBlock.flags |= TileFlag.BreakAfter;
        this.endLine();
        this.pos++;
    }
    addLineStartIfNotCovered(attrs) {
        if (!this.blockPosCovered()) this.addLineStart(attrs);
    }
    ensureLine(attrs) {
        if (!this.curLine) this.addLineStart(attrs);
    }
    ensureMarks(marks, openStart) {
        let parent = this.curLine;
        for(let i = marks.length - 1; i >= 0; i--){
            let mark = marks[i], last;
            if (openStart > 0 && (last = parent.lastChild) && last instanceof MarkTile && last.mark.eq(mark)) {
                parent = last;
                openStart--;
            } else {
                let tile = MarkTile.of(mark, this.cache.find(MarkTile, (m)=>m.mark.eq(mark))?.dom);
                parent.append(tile);
                parent = tile;
                openStart = 0;
            }
        }
        return parent;
    }
    endLine() {
        if (this.curLine) {
            this.flushBuffer();
            let last = this.curLine.lastChild;
            if (!last || !hasContent(this.curLine, false) || last.dom.nodeName != "BR" && last.isWidget() && !(browser.ios && hasContent(this.curLine, true))) this.curLine.append(this.cache.findWidget(BreakWidget, 0, TileFlag.After) || new WidgetTile(BreakWidget.toDOM(), 0, BreakWidget, TileFlag.After));
            this.curLine = this.afterWidget = null;
        }
    }
    updateBlockWrappers() {
        if (this.wrapperPos > this.pos + 10000) {
            this.blockWrappers.goto(this.pos);
            this.wrappers.length = 0;
        }
        for(let i = this.wrappers.length - 1; i >= 0; i--)if (this.wrappers[i].to < this.pos) this.wrappers.splice(i, 1);
        for(let cur = this.blockWrappers; cur.value && cur.from <= this.pos; cur.next())if (cur.to >= this.pos) {
            let wrap = new OpenWrapper(cur.from, cur.to, cur.value, cur.rank), i = this.wrappers.length;
            while(i > 0 && (this.wrappers[i - 1].rank - wrap.rank || this.wrappers[i - 1].to - wrap.to) < 0)i--;
            this.wrappers.splice(i, 0, wrap);
        }
        this.wrapperPos = this.pos;
    }
    getBlockPos() {
        this.updateBlockWrappers();
        let parent = this.root;
        for (let wrap of this.wrappers){
            let last = parent.lastChild;
            if (wrap.from < this.pos && last instanceof BlockWrapperTile && last.wrapper.eq(wrap.wrapper)) {
                parent = last;
            } else {
                let tile = BlockWrapperTile.of(wrap.wrapper, this.cache.find(BlockWrapperTile, (t)=>t.wrapper.eq(wrap.wrapper))?.dom);
                parent.append(tile);
                parent = tile;
            }
        }
        return parent;
    }
    blockPosCovered() {
        let last = this.lastBlock;
        return last != null && !last.breakAfter && (!last.isWidget() || (last.flags & (TileFlag.After | TileFlag.IncEnd)) > 0);
    }
    getBuffer(side) {
        let flags = TileFlag.Synced | (side < 0 ? TileFlag.Before : TileFlag.After);
        let found = this.cache.find(WidgetBufferTile, undefined, 1);
        if (found) found.flags = flags;
        return found || new WidgetBufferTile(flags);
    }
    flushBuffer() {
        if (this.afterWidget && !(this.afterWidget.flags & TileFlag.After)) {
            this.afterWidget.parent.append(this.getBuffer(-1));
            this.afterWidget = null;
        }
    }
}
class TextStream {
    cursor;
    skipCount = 0;
    text = "";
    textOff = 0;
    constructor(doc){
        this.cursor = doc.iter();
    }
    skip(len) {
        if (this.textOff + len <= this.text.length) {
            this.textOff += len;
        } else {
            this.skipCount += len - (this.text.length - this.textOff);
            this.text = "";
            this.textOff = 0;
        }
    }
    next(maxLen) {
        if (this.textOff == this.text.length) {
            let { value, lineBreak, done } = this.cursor.next(this.skipCount);
            this.skipCount = 0;
            if (done) throw new Error("Ran out of text content when drawing inline views");
            this.text = value;
            let len = this.textOff = Math.min(maxLen, value.length);
            return lineBreak ? null : value.slice(0, len);
        }
        let end = Math.min(this.text.length, this.textOff + maxLen);
        let chars = this.text.slice(this.textOff, end);
        this.textOff = end;
        return chars;
    }
}
const buckets = [
    WidgetTile,
    LineTile,
    TextTile,
    MarkTile,
    WidgetBufferTile,
    BlockWrapperTile,
    DocTile
];
for(let i = 0; i < buckets.length; i++)buckets[i].bucket = i;
class TileCache {
    view;
    buckets = buckets.map(()=>[]);
    index = buckets.map(()=>0);
    reused = new Map;
    constructor(view){
        this.view = view;
    }
    add(tile) {
        let i = tile.constructor.bucket, bucket = this.buckets[i];
        if (bucket.length < 6) bucket.push(tile);
        else bucket[this.index[i] = (this.index[i] + 1) % 6] = tile;
    }
    find(cls, test, type = 2) {
        let i = cls.bucket;
        let bucket = this.buckets[i], off = this.index[i];
        for(let j = bucket.length - 1; j >= 0; j--){
            let index = (j + off) % bucket.length, tile = bucket[index];
            if ((!test || test(tile)) && !this.reused.has(tile)) {
                bucket.splice(index, 1);
                if (index < off) this.index[i]--;
                this.reused.set(tile, type);
                return tile;
            }
        }
        return null;
    }
    findWidget(widget, length, flags) {
        let widgets = this.buckets[0];
        if (widgets.length) for(let i = 0, pass = 0;; i++){
            if (i == widgets.length) {
                if (pass) return null;
                pass = 1;
                i = 0;
            }
            let tile = widgets[i];
            if (!this.reused.has(tile) && (pass == 0 ? tile.widget.compare(widget) : tile.widget.constructor == widget.constructor && widget.updateDOM(tile.dom, this.view, tile.widget))) {
                widgets.splice(i, 1);
                if (i < this.index[0]) this.index[0]--;
                if (tile.widget == widget && tile.length == length && (tile.flags & (TileFlag.Widget | TileFlag.BreakAfter)) == flags) {
                    this.reused.set(tile, 1);
                    return tile;
                } else {
                    this.reused.set(tile, 2);
                    return new WidgetTile(tile.dom, length, widget, tile.flags & ~(TileFlag.Widget | TileFlag.BreakAfter) | flags);
                }
            }
        }
    }
    reuse(tile) {
        this.reused.set(tile, 1);
        return tile;
    }
    maybeReuse(tile, type = 2) {
        if (this.reused.has(tile)) return undefined;
        this.reused.set(tile, type);
        return tile.dom;
    }
    clear() {
        for(let i = 0; i < this.buckets.length; i++)this.buckets[i].length = this.index[i] = 0;
    }
}
export class TileUpdate {
    view;
    decorations;
    disallowBlockEffectsFor;
    text;
    builder;
    old;
    openWidget = false;
    openMarks = 0;
    cache;
    reuseWalker;
    constructor(view, old, blockWrappers, decorations, disallowBlockEffectsFor){
        this.view = view;
        this.decorations = decorations;
        this.disallowBlockEffectsFor = disallowBlockEffectsFor;
        this.cache = new TileCache(view);
        this.text = new TextStream(view.state.doc);
        this.builder = new TileBuilder(this.cache, new DocTile(view, view.contentDOM), RangeSet.iter(blockWrappers));
        this.cache.reused.set(old, 2);
        this.old = new TilePointer(old);
        this.reuseWalker = {
            skip: (tile, from, to)=>{
                this.cache.add(tile);
                if (tile.isComposite()) return false;
            },
            enter: (tile)=>this.cache.add(tile),
            leave: ()=>{},
            break: ()=>{}
        };
    }
    run(changes, composition) {
        LOG_builder && console.log("Build with changes", JSON.stringify(changes));
        LOG_builder && composition && console.log("Composition=", JSON.stringify(composition.range), composition.text.nodeValue);
        LOG_builder && console.log("<<< " + this.old.tile);
        let compositionContext = composition && this.getCompositionContext(composition.text);
        for(let posA = 0, posB = 0, i = 0;;){
            let next = i < changes.length ? changes[i++] : null;
            let skipA = next ? next.fromA : this.old.root.length;
            if (skipA > posA) {
                LOG_builder && console.log("Preserve", posA, "to", skipA);
                let len = skipA - posA;
                this.preserve(len, !i, !next);
                posA = skipA;
                posB += len;
            }
            if (!next) break;
            if (composition && next.fromA <= composition.range.fromA && next.toA >= composition.range.toA) {
                LOG_builder && console.log("Emit composition", posB, "to", next.toB, "over", posA, "to", next.toA);
                this.forward(next.fromA, composition.range.fromA, composition.range.fromA < composition.range.toA ? 1 : -1);
                this.emit(posB, composition.range.fromB);
                this.cache.clear();
                this.builder.addComposition(composition, compositionContext);
                this.text.skip(composition.range.toB - composition.range.fromB);
                this.forward(composition.range.fromA, next.toA);
                this.emit(composition.range.toB, next.toB);
            } else {
                LOG_builder && console.log("Emit", posB, "to", next.toB, "over", posA, "to", next.toA);
                this.forward(next.fromA, next.toA);
                this.emit(posB, next.toB);
            }
            posB = next.toB;
            posA = next.toA;
        }
        LOG_builder && console.log(">>> " + this.builder.root);
        if (this.builder.curLine) this.builder.endLine();
        return this.builder.root;
    }
    preserve(length, incStart, incEnd) {
        let activeMarks = getMarks(this.old), openMarks = this.openMarks;
        this.old.advance(length, incEnd ? 1 : -1, {
            skip: (tile, from, to)=>{
                if (tile.isWidget()) {
                    if (this.openWidget) {
                        this.builder.continueWidget(to - from);
                    } else {
                        let widget = to > 0 || from < tile.length ? WidgetTile.of(tile.widget, this.view, to - from, tile.flags & TileFlag.Widget, this.cache.maybeReuse(tile)) : this.cache.reuse(tile);
                        if (widget.flags & TileFlag.Block) {
                            widget.flags &= ~TileFlag.BreakAfter;
                            this.builder.addBlockWidget(widget);
                        } else {
                            this.builder.ensureLine(null);
                            this.builder.addInlineWidget(widget, activeMarks, openMarks);
                            openMarks = activeMarks.length;
                        }
                    }
                } else if (tile.isText()) {
                    this.builder.ensureLine(null);
                    if (!from && to == tile.length && !this.cache.reused.has(tile)) {
                        this.builder.addText(tile.text, activeMarks, openMarks, this.cache.reuse(tile));
                    } else {
                        this.cache.add(tile);
                        this.builder.addText(tile.text.slice(from, to), activeMarks, openMarks);
                    }
                    openMarks = activeMarks.length;
                } else if (tile.isLine()) {
                    tile.flags &= ~TileFlag.BreakAfter;
                    this.cache.reused.set(tile, 1);
                    this.builder.addLine(tile);
                } else if (tile instanceof WidgetBufferTile) {
                    this.cache.add(tile);
                } else if (tile instanceof MarkTile) {
                    this.builder.ensureLine(null);
                    this.builder.addMark(tile, activeMarks, openMarks);
                    this.cache.reused.set(tile, 1);
                    openMarks = activeMarks.length;
                } else {
                    return false;
                }
                this.openWidget = false;
            },
            enter: (tile)=>{
                if (tile.isLine()) {
                    this.builder.addLineStart(tile.attrs, this.cache.maybeReuse(tile));
                } else {
                    this.cache.add(tile);
                    if (tile instanceof MarkTile) activeMarks.unshift(tile.mark);
                }
                this.openWidget = false;
            },
            leave: (tile)=>{
                if (tile.isLine()) {
                    if (activeMarks.length) activeMarks.length = openMarks = 0;
                } else if (tile instanceof MarkTile) {
                    activeMarks.shift();
                    openMarks = Math.min(openMarks, activeMarks.length);
                }
            },
            break: ()=>{
                this.builder.addBreak();
                this.openWidget = false;
            }
        });
        this.text.skip(length);
    }
    emit(from, to) {
        let pendingLineAttrs = null;
        let b = this.builder, markCount = 0;
        let openEnd = RangeSet.spans(this.decorations, from, to, {
            point: (from, to, deco, active, openStart, index)=>{
                if (deco instanceof PointDecoration) {
                    if (this.disallowBlockEffectsFor[index]) {
                        if (deco.block) throw new RangeError("Block decorations may not be specified via plugins");
                        if (to > this.view.state.doc.lineAt(from).to) throw new RangeError("Decorations that replace line breaks may not be specified via plugins");
                    }
                    markCount = active.length;
                    if (openStart > active.length) {
                        b.continueWidget(to - from);
                    } else {
                        let widget = deco.widget || (deco.block ? NullWidget.block : NullWidget.inline);
                        let flags = widgetFlags(deco);
                        let tile = this.cache.findWidget(widget, to - from, flags) || WidgetTile.of(widget, this.view, to - from, flags);
                        if (deco.block) {
                            if (deco.startSide > 0) b.addLineStartIfNotCovered(pendingLineAttrs);
                            b.addBlockWidget(tile);
                        } else {
                            b.ensureLine(pendingLineAttrs);
                            b.addInlineWidget(tile, active, openStart);
                        }
                    }
                    pendingLineAttrs = null;
                } else {
                    pendingLineAttrs = addLineDeco(pendingLineAttrs, deco);
                }
                if (to > from) this.text.skip(to - from);
            },
            span: (from, to, active, openStart)=>{
                for(let pos = from; pos < to;){
                    let chars = this.text.next(Math.min(512, to - pos));
                    if (chars == null) {
                        b.addLineStartIfNotCovered(pendingLineAttrs);
                        b.addBreak();
                        pos++;
                    } else {
                        b.ensureLine(pendingLineAttrs);
                        b.addText(chars, active, pos == from ? openStart : active.length);
                        pos += chars.length;
                    }
                    pendingLineAttrs = null;
                }
            }
        });
        b.addLineStartIfNotCovered(pendingLineAttrs);
        this.openWidget = openEnd > markCount;
        this.openMarks = openEnd;
    }
    forward(from, to, side = 1) {
        if (to - from <= 10) {
            this.old.advance(to - from, side, this.reuseWalker);
        } else {
            this.old.advance(5, -1, this.reuseWalker);
            this.old.advance(to - from - 10, -1);
            this.old.advance(5, side, this.reuseWalker);
        }
    }
    getCompositionContext(text) {
        let marks = [], line = null;
        for(let parent = text.parentNode;; parent = parent.parentNode){
            let tile = Tile.get(parent);
            if (parent == this.view.contentDOM) break;
            if (tile instanceof MarkTile) marks.push(tile);
            else if (tile?.isLine()) line = tile;
            else if (tile instanceof BlockWrapperTile) {} else if (parent.nodeName == "DIV" && !line && parent != this.view.contentDOM) line = new LineTile(parent, lineBaseAttrs);
            else if (!line) marks.push(MarkTile.of(new MarkDecoration({
                tagName: parent.nodeName.toLowerCase(),
                attributes: getAttrs(parent)
            }), parent));
        }
        return {
            line: line,
            marks
        };
    }
}
function hasContent(tile, requireText) {
    let scan = (tile)=>{
        for (let ch of tile.children)if ((requireText ? ch.isText() : ch.length) || scan(ch)) return true;
        return false;
    };
    return scan(tile);
}
function widgetFlags(deco) {
    let flags = deco.isReplace ? (deco.startSide < 0 ? TileFlag.IncStart : 0) | (deco.endSide > 0 ? TileFlag.IncEnd : 0) : deco.startSide > 0 ? TileFlag.After : TileFlag.Before;
    if (deco.block) flags |= TileFlag.Block;
    return flags;
}
const lineBaseAttrs = {
    class: "cm-line"
};
function addLineDeco(value, deco) {
    let attrs = deco.spec.attributes, cls = deco.spec.class;
    if (!attrs && !cls) return value;
    if (!value) value = {
        class: "cm-line"
    };
    if (attrs) combineAttrs(attrs, value);
    if (cls) value.class += " " + cls;
    return value;
}
function getMarks(ptr) {
    let found = [];
    for(let i = ptr.parents.length; i > 1; i--){
        let tile = i == ptr.parents.length ? ptr.tile : ptr.parents[i].tile;
        if (tile instanceof MarkTile) found.push(tile.mark);
    }
    return found;
}
function freeNode(node) {
    let tile = Tile.get(node);
    if (tile) tile.setDOM(node.cloneNode());
    return node;
}
class NullWidget extends WidgetType {
    tag;
    constructor(tag){
        super(), this.tag = tag;
    }
    eq(other) {
        return other.tag == this.tag;
    }
    toDOM() {
        return document.createElement(this.tag);
    }
    updateDOM(elt) {
        return elt.nodeName.toLowerCase() == this.tag;
    }
    get isHidden() {
        return true;
    }
    static inline = new NullWidget("span");
    static block = new NullWidget("div");
}
const BreakWidget = new class extends WidgetType {
    toDOM() {
        return document.createElement("br");
    }
    get isHidden() {
        return true;
    }
    get editable() {
        return true;
    }
};
