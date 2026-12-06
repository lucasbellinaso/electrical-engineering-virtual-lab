import { Text } from "../codemirror-state/index.js";
;
var C = /*#__PURE__*/ function(C) {
    C[C["Range"] = 50000] = "Range";
    C[C["MinCacheLen"] = 1000] = "MinCacheLen";
    C[C["MaxList"] = 2000] = "MaxList";
    return C;
}(C || {});
function wordRE(wordChars) {
    let escaped = wordChars.replace(/[\]\-\\]/g, "\\$&");
    try {
        return new RegExp(`[\\p{Alphabetic}\\p{Number}_${escaped}]+`, "ug");
    } catch  {
        return new RegExp(`[\w${escaped}]`, "g");
    }
}
function mapRE(re, f) {
    return new RegExp(f(re.source), re.unicode ? "u" : "");
}
const wordCaches = Object.create(null);
function wordCache(wordChars) {
    return wordCaches[wordChars] || (wordCaches[wordChars] = new WeakMap);
}
function storeWords(doc, wordRE, result, seen, ignoreAt) {
    for(let lines = doc.iterLines(), pos = 0; !lines.next().done;){
        let { value } = lines, m;
        wordRE.lastIndex = 0;
        while(m = wordRE.exec(value)){
            if (!seen[m[0]] && pos + m.index != ignoreAt) {
                result.push({
                    type: "text",
                    label: m[0]
                });
                seen[m[0]] = true;
                if (result.length >= 2000) return;
            }
        }
        pos += value.length + 1;
    }
}
function collectWords(doc, cache, wordRE, to, ignoreAt) {
    let big = doc.length >= 1000;
    let cached = big && cache.get(doc);
    if (cached) return cached;
    let result = [], seen = Object.create(null);
    if (doc.children) {
        let pos = 0;
        for (let ch of doc.children){
            if (ch.length >= 1000) {
                for (let c of collectWords(ch, cache, wordRE, to - pos, ignoreAt - pos)){
                    if (!seen[c.label]) {
                        seen[c.label] = true;
                        result.push(c);
                    }
                }
            } else {
                storeWords(ch, wordRE, result, seen, ignoreAt - pos);
            }
            pos += ch.length + 1;
        }
    } else {
        storeWords(doc, wordRE, result, seen, ignoreAt);
    }
    if (big && result.length < 2000) cache.set(doc, result);
    return result;
}
export const completeAnyWord = (context)=>{
    let wordChars = context.state.languageDataAt("wordChars", context.pos)[0] ?? "";
    let re = wordRE(wordChars);
    let token = context.matchBefore(mapRE(re, (s)=>s + "$"));
    if (!token && !context.explicit) return null;
    let from = token ? token.from : context.pos;
    let options = collectWords(context.state.doc, wordCache(wordChars), re, 50000, from);
    return {
        from,
        options,
        validFor: mapRE(re, (s)=>"^" + s)
    };
};
