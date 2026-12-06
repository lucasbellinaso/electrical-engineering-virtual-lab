// Shared exact DC source stamps, extracted from the existing nodal DC model.
// Inputs are already validated; indices are zero based, ground is -1.
export function stampDCCurrent(stampB,positive,negative,value){
  if(positive>=0)stampB(positive,-value);
  if(negative>=0)stampB(negative,value);
}
export function stampDCVoltage(stampG,stampB,positive,negative,branchRow,value){
  if(positive>=0){stampG(positive,branchRow,1);stampG(branchRow,positive,1);}
  if(negative>=0){stampG(negative,branchRow,-1);stampG(branchRow,negative,-1);}
  stampB(branchRow,value);
}
