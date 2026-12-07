// Open-loop first-order voltage gain: A(s) = A0 / (1 + s A0/(2*pi*GBW)).
// GBW is the asymptotic gain-bandwidth product in Hz; it is not exactly the
// unity-gain crossing when A0 is finite. No saturation or slew rate is modeled.
import {bode} from '../core/analysis.js';
import {logspace} from '../core/numeric.js';

export function opampBode(gain,gbw) {
  if(!Number.isFinite(gain)||gain<1||!Number.isFinite(gbw)||gbw<=0)throw new RangeError('Expected gain >= 1 and GBW > 0');
  const pole=gbw/gain;
  const frequencies=logspace(Math.log10(pole)-2,Math.log10(gbw)+2,241);
  const result=bode({num:[gain],den:[1/(2*Math.PI*pole),1]},frequencies.map(f=>2*Math.PI*f),{dB:true,deg:true});
  return {nodes:['gain'],frequencies,magnitudeDb:{gain:result.mag},phaseDeg:{gain:result.phase}};
}
