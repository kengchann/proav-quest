// Goal checks. Goals look at the state of the lab, never at what was typed.
import { queries } from './traffic.js';

export const GOALS = {
  // answered with "submit"; the game remembers the right answer
  answer: { needs: ['value'], test: () => false },
  // a querier is running for this VLAN on at least one switch
  querier: { needs: ['vlan'], test: (lab, g) => Object.values(lab.switches).some(sw => queries(sw, g.vlan)) },
  // every stream has been ok, without a break, for this long
  held: { needs: ['minutes'], test: (lab, g) => lab.okSince !== null && lab.now - lab.okSince >= g.minutes * 60 }
};
export const goalMet = (goal, lab) => GOALS[goal.type].test(lab, goal);

export const SCENE_TYPES = ['term', 'join', 'querier'];
