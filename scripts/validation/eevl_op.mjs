// Prints EEVL solveNonlinearDC node voltages as JSON for a .cir netlist (validation helper).
// Usage: node scripts/validation/eevl_op.mjs <file.cir> [--reltol <value>]
import {readFileSync} from 'node:fs';
import {solveNonlinearDC} from '../../assets/js/circuits/nonlinear-dc.js';

const args=process.argv.slice(2);
const file=args.find(a=>!a.startsWith('--'));
const ri=args.indexOf('--reltol');
const reltol=ri>=0?Number(args[ri+1]):1e-9;
if(!file){console.error('usage: eevl_op.mjs <file.cir> [--reltol X]');process.exit(64);}
const text=readFileSync(file,'utf8');
const r=solveNonlinearDC(text,{reltol,firstLineIsTitle:true});
const out={file,converged:r.converged,reason:r.reason,iterations:r.iterations,reltol,nodeVoltages:r.nodeVoltages};
process.stdout.write(JSON.stringify(out)+'\n');
