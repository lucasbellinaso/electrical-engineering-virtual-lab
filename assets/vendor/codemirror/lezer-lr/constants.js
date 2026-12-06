export var Action = /*#__PURE__*/ function(Action) {
    Action[Action["ReduceFlag"] = 65536] = "ReduceFlag";
    Action[Action["ValueMask"] = 65535] = "ValueMask";
    Action[Action["ReduceDepthShift"] = 19] = "ReduceDepthShift";
    Action[Action["RepeatFlag"] = 131072] = "RepeatFlag";
    Action[Action["GotoFlag"] = 131072] = "GotoFlag";
    Action[Action["StayFlag"] = 262144] = "StayFlag";
    return Action;
}({});
export var StateFlag = /*#__PURE__*/ function(StateFlag) {
    StateFlag[StateFlag["Skipped"] = 1] = "Skipped";
    StateFlag[StateFlag["Accepting"] = 2] = "Accepting";
    return StateFlag;
}({});
export var Specialize = /*#__PURE__*/ function(Specialize) {
    Specialize[Specialize["Specialize"] = 0] = "Specialize";
    Specialize[Specialize["Extend"] = 1] = "Extend";
    return Specialize;
}({});
export var Term = /*#__PURE__*/ function(Term) {
    Term[Term["Err"] = 0] = "Err";
    return Term;
}({});
export var Seq = /*#__PURE__*/ function(Seq) {
    Seq[Seq["End"] = 65535] = "End";
    Seq[Seq["Done"] = 0] = "Done";
    Seq[Seq["Next"] = 1] = "Next";
    Seq[Seq["Other"] = 2] = "Other";
    return Seq;
}({});
export var ParseState = /*#__PURE__*/ function(ParseState) {
    ParseState[ParseState["Flags"] = 0] = "Flags";
    ParseState[ParseState["Actions"] = 1] = "Actions";
    ParseState[ParseState["Skip"] = 2] = "Skip";
    ParseState[ParseState["TokenizerMask"] = 3] = "TokenizerMask";
    ParseState[ParseState["DefaultReduce"] = 4] = "DefaultReduce";
    ParseState[ParseState["ForcedReduce"] = 5] = "ForcedReduce";
    ParseState[ParseState["Size"] = 6] = "Size";
    return ParseState;
}({});
export var Encode = /*#__PURE__*/ function(Encode) {
    Encode[Encode["BigValCode"] = 126] = "BigValCode";
    Encode[Encode["BigVal"] = 65535] = "BigVal";
    Encode[Encode["Start"] = 32] = "Start";
    Encode[Encode["Gap1"] = 34] = "Gap1";
    Encode[Encode["Gap2"] = 92] = "Gap2";
    Encode[Encode["Base"] = 46] = "Base";
    return Encode;
}({});
export var File = /*#__PURE__*/ function(File) {
    File[File["Version"] = 14] = "Version";
    return File;
}({});
