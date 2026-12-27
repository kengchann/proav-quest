// Goal checks. Goals look at the state of the lab, never at what was typed.
import { queries, snoops, evaluate, answers } from './traffic.js';

export const GOALS = {
  // answered with "submit"; the game remembers the right answer
  answer: { needs: ['value'], test: () => false },
  // a querier is running for this VLAN on at least one switch
  querier: { needs: ['vlan'], test: (lab, g) => Object.values(lab.switches).some(sw => queries(sw, g.vlan)) },
  // snooping is on for this VLAN on every switch that has it
  snooping: { needs: ['vlan'], test: (lab, g) => Object.values(lab.switches).filter(sw => sw.vlans[g.vlan]).every(sw => snoops(sw, g.vlan)) },
  // every display plays, and no other device gets video it did not ask for
  clean: { needs: [], test: lab => { const r = evaluate(lab); return r.streams.every(s => s.status === 'ok') && !r.swamped.length; } },
  // fast leave works on the port of every display, set on the VLAN or on the port
  fastleave: { needs: ['vlan'], test: (lab, g) => lab.endpoints.filter(e => e.wants).every(e => lab.switches[e.sw].ports[e.port].fastLeave || !!lab.switches[e.sw].igmp.vlans[g.vlan]?.fastLeave) },
  // this switch can reach this address, and the answer comes back
  ping: { needs: ['from', 'ip'], test: (lab, g) => answers(lab, g.from, g.ip) },
  // somebody changed a source and no stream was disturbed. With "names": one of these changed while another of them was still watching the old source
  change: { needs: [], test: (lab, g) => {
    const { at, name, left } = lab.change;
    return at !== null && lab.okSince !== null && lab.okSince <= at && (!g.names || (g.names.includes(name) && left.some(n => g.names.includes(n))));
  } },
  // every stream has been ok, without a break, for this long
  held: { needs: ['minutes'], test: (lab, g) => lab.okSince !== null && lab.now - lab.okSince >= g.minutes * 60 }
};
export const goalMet = (goal, lab) => GOALS[goal.type].test(lab, goal);

export const SCENE_TYPES = ['term', 'join', 'querier', 'flood', 'leave', 'trunk', 'load'];
