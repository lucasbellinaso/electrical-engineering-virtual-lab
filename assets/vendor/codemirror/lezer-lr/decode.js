import { Encode } from "./constants.js";
export function decodeArray(input, Type = Uint16Array) {
    if (typeof input != "string") return input;
    let array = null;
    for(let pos = 0, out = 0; pos < input.length;){
        let value = 0;
        for(;;){
            let next = input.charCodeAt(pos++), stop = false;
            if (next == Encode.BigValCode) {
                value = Encode.BigVal;
                break;
            }
            if (next >= Encode.Gap2) next--;
            if (next >= Encode.Gap1) next--;
            let digit = next - Encode.Start;
            if (digit >= Encode.Base) {
                digit -= Encode.Base;
                stop = true;
            }
            value += digit;
            if (stop) break;
            value *= Encode.Base;
        }
        if (array) array[out++] = value;
        else array = new Type(value);
    }
    return array;
}
