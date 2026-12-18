// Wallet's rules on the server: the same js/money-rules.js the page runs, loaded in a sandbox,
// so a change and the money plan work the same in both places.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

export function loadMoney(file = new URL('../js/money-rules.js', import.meta.url)) {
  const sb = { CM: {} };
  vm.runInNewContext(readFileSync(file, 'utf8'), sb, { filename: 'money-rules.js' });
  return sb.CM.moneyRules;
}
