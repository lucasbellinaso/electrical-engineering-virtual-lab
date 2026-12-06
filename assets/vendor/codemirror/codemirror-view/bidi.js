import { EditorSelection, SelectionRange, Line, findClusterBreak } from "../codemirror-state/index.js";
export var Direction = /*#__PURE__*/ function(Direction) {
    Direction[Direction["LTR"] = 0] = "LTR";
    Direction[Direction["RTL"] = 1] = "RTL";
    return Direction;
}({});
const LTR = 0, RTL = 1;
var T = /*#__PURE__*/ function(T) {
    T[T["L"] = 1] = "L";
    T[T["R"] = 2] = "R";
    T[T["AL"] = 4] = "AL";
    T[T["EN"] = 8] = "EN";
    T[T["AN"] = 16] = "AN";
    T[T["ET"] = 64] = "ET";
    T[T["CS"] = 128] = "CS";
    T[T["NI"] = 256] = "NI";
    T[T["NSM"] = 512] = "NSM";
    T[T["Strong"] = 7] = "Strong";
    T[T["Num"] = 24] = "Num";
    return T;
}(T || {});
function dec(str) {
    let result = [];
    for(let i = 0; i < str.length; i++)result.push(1 << +str[i]);
    return result;
}
const LowTypes = dec("88888888888888888888888888888888888666888888787833333333337888888000000000000000000000000008888880000000000000000000000000088888888888888888888888888888888888887866668888088888663380888308888800000000000000000000000800000000000000000000000000000008");
const ArabicTypes = dec("4444448826627288999999999992222222222222222222222222222222222222222222222229999999999999999999994444444444644222822222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222999999949999999229989999223333333333");
const Brackets = Object.create(null), BracketStack = [];
for (let p of [
    "()",
    "[]",
    "{}"
]){
    let l = p.charCodeAt(0), r = p.charCodeAt(1);
    Brackets[l] = r;
    Brackets[r] = -l;
}
var Bracketed = /*#__PURE__*/ function(Bracketed) {
    Bracketed[Bracketed["OppositeBefore"] = 1] = "OppositeBefore";
    Bracketed[Bracketed["EmbedInside"] = 2] = "EmbedInside";
    Bracketed[Bracketed["OppositeInside"] = 4] = "OppositeInside";
    Bracketed[Bracketed["MaxDepth"] = 189] = "MaxDepth";
    return Bracketed;
}(Bracketed || {});
function charType(ch) {
    return ch <= 0xf7 ? LowTypes[ch] : 0x590 <= ch && ch <= 0x5f4 ? 2 : 0x600 <= ch && ch <= 0x6f9 ? ArabicTypes[ch - 0x600] : 0x6ee <= ch && ch <= 0x8ac ? 4 : 0x2000 <= ch && ch <= 0x200c ? 256 : 0xfb50 <= ch && ch <= 0xfdff ? 4 : 1;
}
const BidiRE = /[\u0590-\u05f4\u0600-\u06ff\u0700-\u08ac\ufb50-\ufdff]/;
export class BidiSpan {
    from;
    to;
    level;
    get dir() {
        return this.level % 2 ? RTL : LTR;
    }
    constructor(from, to, level){
        this.from = from;
        this.to = to;
        this.level = level;
    }
    side(end, dir) {
        return this.dir == dir == end ? this.to : this.from;
    }
    forward(forward, dir) {
        return forward == (this.dir == dir);
    }
    static find(order, index, level, assoc) {
        let maybe = -1;
        for(let i = 0; i < order.length; i++){
            let span = order[i];
            if (span.from <= index && span.to >= index) {
                if (span.level == level) return i;
                if (maybe < 0 || (assoc != 0 ? assoc < 0 ? span.from < index : span.to > index : order[maybe].level > span.level)) maybe = i;
            }
        }
        if (maybe < 0) throw new RangeError("Index out of range");
        return maybe;
    }
}
export function isolatesEq(a, b) {
    if (a.length != b.length) return false;
    for(let i = 0; i < a.length; i++){
        let iA = a[i], iB = b[i];
        if (iA.from != iB.from || iA.to != iB.to || iA.direction != iB.direction || !isolatesEq(iA.inner, iB.inner)) return false;
    }
    return true;
}
const types = [];
function computeCharTypes(line, rFrom, rTo, isolates, outerType) {
    for(let iI = 0; iI <= isolates.length; iI++){
        let from = iI ? isolates[iI - 1].to : rFrom, to = iI < isolates.length ? isolates[iI].from : rTo;
        let prevType = iI ? 256 : outerType;
        for(let i = from, prev = prevType, prevStrong = prevType; i < to; i++){
            let type = charType(line.charCodeAt(i));
            if (type == 512) type = prev;
            else if (type == 8 && prevStrong == 4) type = 16;
            types[i] = type == 4 ? 2 : type;
            if (type & 7) prevStrong = type;
            prev = type;
        }
        for(let i = from, prev = prevType, prevStrong = prevType; i < to; i++){
            let type = types[i];
            if (type == 128) {
                if (i < to - 1 && prev == types[i + 1] && prev & 24) type = types[i] = prev;
                else types[i] = 256;
            } else if (type == 64) {
                let end = i + 1;
                while(end < to && types[end] == 64)end++;
                let replace = i && prev == 8 || end < rTo && types[end] == 8 ? prevStrong == 1 ? 1 : 8 : 256;
                for(let j = i; j < end; j++)types[j] = replace;
                i = end - 1;
            } else if (type == 8 && prevStrong == 1) {
                types[i] = 1;
            }
            prev = type;
            if (type & 7) prevStrong = type;
        }
    }
}
function processBracketPairs(line, rFrom, rTo, isolates, outerType) {
    let oppositeType = outerType == 1 ? 2 : 1;
    for(let iI = 0, sI = 0, context = 0; iI <= isolates.length; iI++){
        let from = iI ? isolates[iI - 1].to : rFrom, to = iI < isolates.length ? isolates[iI].from : rTo;
        for(let i = from, ch, br, type; i < to; i++){
            if (br = Brackets[ch = line.charCodeAt(i)]) {
                if (br < 0) {
                    for(let sJ = sI - 3; sJ >= 0; sJ -= 3){
                        if (BracketStack[sJ + 1] == -br) {
                            let flags = BracketStack[sJ + 2];
                            let type = flags & 2 ? outerType : !(flags & 4) ? 0 : flags & 1 ? oppositeType : outerType;
                            if (type) types[i] = types[BracketStack[sJ]] = type;
                            sI = sJ;
                            break;
                        }
                    }
                } else if (BracketStack.length == 189) {
                    break;
                } else {
                    BracketStack[sI++] = i;
                    BracketStack[sI++] = ch;
                    BracketStack[sI++] = context;
                }
            } else if ((type = types[i]) == 2 || type == 1) {
                let embed = type == outerType;
                context = embed ? 0 : 1;
                for(let sJ = sI - 3; sJ >= 0; sJ -= 3){
                    let cur = BracketStack[sJ + 2];
                    if (cur & 2) break;
                    if (embed) {
                        BracketStack[sJ + 2] |= 2;
                    } else {
                        if (cur & 4) break;
                        BracketStack[sJ + 2] |= 4;
                    }
                }
            }
        }
    }
}
function processNeutrals(rFrom, rTo, isolates, outerType) {
    for(let iI = 0, prev = outerType; iI <= isolates.length; iI++){
        let from = iI ? isolates[iI - 1].to : rFrom, to = iI < isolates.length ? isolates[iI].from : rTo;
        for(let i = from; i < to;){
            let type = types[i];
            if (type == 256) {
                let end = i + 1;
                for(;;){
                    if (end == to) {
                        if (iI == isolates.length) break;
                        end = isolates[iI++].to;
                        to = iI < isolates.length ? isolates[iI].from : rTo;
                    } else if (types[end] == 256) {
                        end++;
                    } else {
                        break;
                    }
                }
                let beforeL = prev == 1;
                let afterL = (end < rTo ? types[end] : outerType) == 1;
                let replace = beforeL == afterL ? beforeL ? 1 : 2 : outerType;
                for(let j = end, jI = iI, fromJ = jI ? isolates[jI - 1].to : rFrom; j > i;){
                    if (j == fromJ) {
                        j = isolates[--jI].from;
                        fromJ = jI ? isolates[jI - 1].to : rFrom;
                    }
                    types[--j] = replace;
                }
                i = end;
            } else {
                prev = type;
                i++;
            }
        }
    }
}
function emitSpans(line, from, to, level, baseLevel, isolates, order) {
    let ourType = level % 2 ? 2 : 1;
    if (level % 2 == baseLevel % 2) {
        for(let iCh = from, iI = 0; iCh < to;){
            let sameDir = true, isNum = false;
            if (iI == isolates.length || iCh < isolates[iI].from) {
                let next = types[iCh];
                if (next != ourType) {
                    sameDir = false;
                    isNum = next == 16;
                }
            }
            let recurse = !sameDir && ourType == 1 ? [] : null;
            let localLevel = sameDir ? level : level + 1;
            let iScan = iCh;
            run: for(;;){
                if (iI < isolates.length && iScan == isolates[iI].from) {
                    if (isNum) break run;
                    let iso = isolates[iI];
                    if (!sameDir) for(let upto = iso.to, jI = iI + 1;;){
                        if (upto == to) break run;
                        if (jI < isolates.length && isolates[jI].from == upto) upto = isolates[jI++].to;
                        else if (types[upto] == ourType) break run;
                        else break;
                    }
                    iI++;
                    if (recurse) {
                        recurse.push(iso);
                    } else {
                        if (iso.from > iCh) order.push(new BidiSpan(iCh, iso.from, localLevel));
                        let dirSwap = iso.direction == LTR != !(localLevel % 2);
                        computeSectionOrder(line, dirSwap ? level + 1 : level, baseLevel, iso.inner, iso.from, iso.to, order);
                        iCh = iso.to;
                    }
                    iScan = iso.to;
                } else if (iScan == to || (sameDir ? types[iScan] != ourType : types[iScan] == ourType)) {
                    break;
                } else {
                    iScan++;
                }
            }
            if (recurse) emitSpans(line, iCh, iScan, level + 1, baseLevel, recurse, order);
            else if (iCh < iScan) order.push(new BidiSpan(iCh, iScan, localLevel));
            iCh = iScan;
        }
    } else {
        for(let iCh = to, iI = isolates.length; iCh > from;){
            let sameDir = true, isNum = false;
            if (!iI || iCh > isolates[iI - 1].to) {
                let next = types[iCh - 1];
                if (next != ourType) {
                    sameDir = false;
                    isNum = next == 16;
                }
            }
            let recurse = !sameDir && ourType == 1 ? [] : null;
            let localLevel = sameDir ? level : level + 1;
            let iScan = iCh;
            run: for(;;){
                if (iI && iScan == isolates[iI - 1].to) {
                    if (isNum) break run;
                    let iso = isolates[--iI];
                    if (!sameDir) for(let upto = iso.from, jI = iI;;){
                        if (upto == from) break run;
                        if (jI && isolates[jI - 1].to == upto) upto = isolates[--jI].from;
                        else if (types[upto - 1] == ourType) break run;
                        else break;
                    }
                    if (recurse) {
                        recurse.push(iso);
                    } else {
                        if (iso.to < iCh) order.push(new BidiSpan(iso.to, iCh, localLevel));
                        let dirSwap = iso.direction == LTR != !(localLevel % 2);
                        computeSectionOrder(line, dirSwap ? level + 1 : level, baseLevel, iso.inner, iso.from, iso.to, order);
                        iCh = iso.from;
                    }
                    iScan = iso.from;
                } else if (iScan == from || (sameDir ? types[iScan - 1] != ourType : types[iScan - 1] == ourType)) {
                    break;
                } else {
                    iScan--;
                }
            }
            if (recurse) emitSpans(line, iScan, iCh, level + 1, baseLevel, recurse, order);
            else if (iScan < iCh) order.push(new BidiSpan(iScan, iCh, localLevel));
            iCh = iScan;
        }
    }
}
function computeSectionOrder(line, level, baseLevel, isolates, from, to, order) {
    let outerType = level % 2 ? 2 : 1;
    computeCharTypes(line, from, to, isolates, outerType);
    processBracketPairs(line, from, to, isolates, outerType);
    processNeutrals(from, to, isolates, outerType);
    emitSpans(line, from, to, level, baseLevel, isolates, order);
}
export function computeOrder(line, direction, isolates) {
    if (!line) return [
        new BidiSpan(0, 0, direction == RTL ? 1 : 0)
    ];
    if (direction == LTR && !isolates.length && !BidiRE.test(line)) return trivialOrder(line.length);
    if (isolates.length) while(line.length > types.length)types[types.length] = 256;
    let order = [], level = direction == LTR ? 0 : 1;
    computeSectionOrder(line, level, level, isolates, 0, line.length, order);
    return order;
}
export function trivialOrder(length) {
    return [
        new BidiSpan(0, length, 0)
    ];
}
export let movedOver = "";
export function moveVisually(line, order, dir, start, forward) {
    let startIndex = start.head - line.from;
    let spanI = BidiSpan.find(order, startIndex, start.bidiLevel ?? -1, start.assoc);
    let span = order[spanI], spanEnd = span.side(forward, dir);
    if (startIndex == spanEnd) {
        let nextI = spanI += forward ? 1 : -1;
        if (nextI < 0 || nextI >= order.length) return null;
        span = order[spanI = nextI];
        startIndex = span.side(!forward, dir);
        spanEnd = span.side(forward, dir);
    }
    let nextIndex = findClusterBreak(line.text, startIndex, span.forward(forward, dir));
    if (nextIndex < span.from || nextIndex > span.to) nextIndex = spanEnd;
    movedOver = line.text.slice(Math.min(startIndex, nextIndex), Math.max(startIndex, nextIndex));
    let nextSpan = spanI == (forward ? order.length - 1 : 0) ? null : order[spanI + (forward ? 1 : -1)];
    if (nextSpan && nextIndex == spanEnd && nextSpan.level + (forward ? 0 : 1) < span.level) return EditorSelection.cursor(nextSpan.side(!forward, dir) + line.from, nextSpan.forward(forward, dir) ? 1 : -1, nextSpan.level);
    return EditorSelection.cursor(nextIndex + line.from, span.forward(forward, dir) ? -1 : 1, span.level);
}
export function autoDirection(text, from, to) {
    for(let i = from; i < to; i++){
        let type = charType(text.charCodeAt(i));
        if (type == 1) return LTR;
        if (type == 2 || type == 4) return RTL;
    }
    return LTR;
}
